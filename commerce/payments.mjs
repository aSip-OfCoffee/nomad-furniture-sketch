import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import { catalog, makePack, drawingDigest } from './drawings.mjs';

export const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store',...headers}});
export function config(env=process.env){
 let prices={};try{prices=JSON.parse(env.STRIPE_PRICE_MAP||'{}');}catch{throw Error('Invalid server price map');}
 const allowedOrigins=(env.KOPA_ALLOWED_ORIGINS||'').split(',').map(s=>s.trim()).filter(Boolean);
 const testMode=/^(sk|rk)_test_/.test(env.STRIPE_SECRET_KEY||'');
 return {env,prices,allowedOrigins,testMode,enabled:env.KOPA_ENABLE_CHECKOUT==='true',prototypeTests:testMode&&env.KOPA_ALLOW_PROTOTYPE_TESTS==='true'};
}
function productFor(sku){const p=catalog.find(p=>p.sku===sku);if(!p)throw Error('Unknown product');return p;}
function usable(p,c){return c.enabled&&(p.releaseApproved||c.prototypeTests)&&/^price_/.test(c.prices[p.sku]||'');}
function countries(c){return (c.env.KOPA_SHIPPING_COUNTRIES||'').split(',').map(s=>s.trim()).filter(Boolean);}
function requireReady(c,{requireEnabled=true}={}){
 if((requireEnabled&&!c.enabled)||!c.env.STRIPE_SECRET_KEY||!c.env.STRIPE_WEBHOOK_SECRET||!c.env.RESEND_API_KEY||!c.env.KOPA_ORDER_EMAIL||!c.env.KOPA_EMAIL_FROM||!c.env.KOPA_SITE_URL||!countries(c).length||!c.env.STRIPE_SHIPPING_RATE_ID)throw Error('Checkout is not configured');
 const site=new URL(c.env.KOPA_SITE_URL);if(site.protocol!=='https:'||!c.allowedOrigins.includes(site.origin))throw Error('Invalid storefront configuration');
}
async function stripe(c,route,{method='GET',form,idempotencyKey}={},fetcher=fetch){
 const headers={Authorization:`Bearer ${c.env.STRIPE_SECRET_KEY}`,'Stripe-Version':'2026-11-18.endive'};
 if(form)headers['Content-Type']='application/x-www-form-urlencoded';
 if(idempotencyKey)headers['Idempotency-Key']=idempotencyKey;
 const response=await fetcher('https://api.stripe.com/v1/'+route,{method,headers,body:form?.toString(),signal:AbortSignal.timeout(15000)});
 const body=await response.json();if(!response.ok)throw Error('Payment provider request failed');return body;
}
export async function checkout(request,c,{fetcher=fetch,ledger}={}){
 const origin=request.headers.get('origin');const cors=c.allowedOrigins.includes(origin)?{'Access-Control-Allow-Origin':origin,'Vary':'Origin'}:{};
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{...cors,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type'}});
 if(request.method!=='POST')return json({error:'Method not allowed'},405,cors);
 if(!cors['Access-Control-Allow-Origin'])return json({error:'Origin not allowed'},403);
 try{
  requireReady(c);
  if(!(request.headers.get('content-type')||'').includes('application/json'))return json({error:'JSON required'},415,cors);
  const raw=await request.text();if(raw.length>1024)return json({error:'Request too large'},413,cors);
  const body=JSON.parse(raw),p=productFor(body.sku),quantity=body.quantity??1;
  if(!Number.isInteger(quantity)||quantity<1||quantity>10)return json({error:'Quantity must be 1–10'},400,cors);
  if(!usable(p,c))return json({error:'This design has not been released for sale'},409,cors);
  const price=await stripe(c,'prices/'+encodeURIComponent(c.prices[p.sku]),{},fetcher);
  if(!price.active||price.type!=='one_time'||price.currency!==p.currency||!Number.isInteger(price.unit_amount)||price.unit_amount<=0||price.livemode!==!c.testMode)throw Error('Invalid server product price');
  const orderId=body.requestId||randomUUID();
  if(!/^[a-f0-9-]{36}$/i.test(orderId))return json({error:'Invalid checkout attempt'},400,cors);
  const operationKey='checkout/'+orderId;
  let savedOperation;
  if(ledger){
   const initial={sku:p.sku,quantity,price:price.id,digest:drawingDigest(p),createdAt:Date.now()};
   const inserted=await ledger.set(operationKey,initial,{onlyIfNew:true});
   savedOperation=(await ledger.get(operationKey));
   if(!savedOperation)throw Error('Checkout attempt was not recorded');
   const saved=savedOperation.data;
   if(saved.sku!==p.sku||saved.quantity!==quantity||saved.price!==price.id||saved.digest!==drawingDigest(p))return json({error:'Checkout attempt does not match this order'},409,cors);
   if(!inserted.modified&&Date.now()-saved.createdAt>23*3600000)return json({error:'This checkout attempt expired. Start a new order.',code:'ATTEMPT_EXPIRED'},409,cors);
   if(saved.sessionId){const existing=await stripe(c,'checkout/sessions/'+encodeURIComponent(saved.sessionId),{},fetcher);if(existing.status==='open'&&existing.url)return json({url:existing.url,testMode:c.testMode},200,cors);return json({error:existing.status==='complete'?'This order already completed checkout.':'This checkout expired. Start a new order.',code:'ATTEMPT_CLOSED'},409,cors);}
  }
  const form=new URLSearchParams({mode:'payment',integration_identifier:'hosted_web_0001_kopaxqtr',origin_context:'web','line_items[0][price]':price.id,'line_items[0][quantity]':String(quantity),success_url:c.env.KOPA_SITE_URL+'?order=received&session_id={CHECKOUT_SESSION_ID}',cancel_url:c.env.KOPA_SITE_URL+'?order=cancelled#collection','billing_address_collection':'required','shipping_options[0][shipping_rate]':c.env.STRIPE_SHIPPING_RATE_ID,'metadata[kopa_app]':'kopa-v1','metadata[kopa_sku]':p.sku,'metadata[kopa_revision]':p.revision,'metadata[kopa_drawing_digest]':drawingDigest(p),'metadata[kopa_order_id]':orderId,'metadata[kopa_prototype_test]':String(!p.releaseApproved)});
  countries(c).forEach((country,i)=>form.set(`shipping_address_collection[allowed_countries][${i}]`,country));
  if(c.env.KOPA_AUTOMATIC_TAX==='true')form.set('automatic_tax[enabled]','true');
  const session=await stripe(c,'checkout/sessions',{method:'POST',form,idempotencyKey:'kopa-checkout-'+orderId},fetcher);
  const u=new URL(session.url);if(u.protocol!=='https:'||u.hostname!=='checkout.stripe.com')throw Error('Invalid checkout URL');
  if(ledger){const prior=await ledger.get(operationKey);if(!prior)throw Error('Checkout attempt disappeared');if(prior.data.sessionId&&prior.data.sessionId!==session.id)throw Error('Checkout attempt session mismatch');const recorded=await ledger.set(operationKey,{...prior.data,sessionId:session.id},{onlyIfMatch:prior.etag});if(!recorded.modified){const latest=await ledger.get(operationKey);if(latest?.data.sessionId!==session.id)throw Error('Checkout attempt save conflict');}}
  return json({url:session.url,testMode:c.testMode},200,cors);
 }catch{return json({error:'Checkout unavailable. No payment has been taken by this request.'},503,cors);}
}

export function verifySignature(raw,header,secret,now=Date.now()){
 if(!secret||!header)return false;const fields=header.split(',').map(s=>s.trim().split('='));
 const t=fields.find(([k])=>k==='t')?.[1];if(!/^\d+$/.test(t||'')||Math.abs(now/1000-Number(t))>300)return false;
 const expected=createHmac('sha256',secret).update(t+'.'+raw).digest();
 return fields.filter(([k])=>k==='v1').some(([,v])=>/^[a-f0-9]{64}$/i.test(v||'')&&timingSafeEqual(expected,Buffer.from(v,'hex')));
}

export async function webhook(request,c,{fetcher=fetch,ledger,constructEvent,now=()=>Date.now()}={}){
 if(request.method!=='POST')return json({error:'Method not allowed'},405);
 const raw=await request.text();if(raw.length>1000000)return json({error:'Invalid signature'},400);
 let event;try{if(constructEvent)event=await constructEvent(raw,request.headers.get('stripe-signature'),c.env.STRIPE_WEBHOOK_SECRET);else{if(!verifySignature(raw,request.headers.get('stripe-signature'),c.env.STRIPE_WEBHOOK_SECRET,now()))return json({error:'Invalid signature'},400);event=JSON.parse(raw);}}catch{return json({error:'Invalid signature'},400);}
 if(!['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type))return json({received:true});
 let claimed=false,key,owner;
 try{
  requireReady(c,{requireEnabled:false});if(!ledger)throw Error('Durable delivery ledger required');
  const sessionId=event.data?.object?.id;if(!/^cs_(?:test_|live_)?[A-Za-z0-9_]+$/.test(sessionId||''))throw Error('Invalid session');
  const session=await stripe(c,'checkout/sessions/'+encodeURIComponent(sessionId)+'?expand[]=line_items.data.price',{},fetcher);
  if(session.payment_status!=='paid')return json({received:true,fulfilled:false});
  if(session.mode!=='payment'||session.livemode!==!c.testMode||event.livemode!==!c.testMode||session.metadata?.kopa_app!=='kopa-v1')throw Error('Session context mismatch');
  const p=productFor(session.metadata.kopa_sku),lines=session.line_items;
  if(!lines||lines.has_more||lines.data.length!==1)throw Error('Unexpected order lines');
  const line=lines.data[0],price=typeof line.price==='string'?line.price:line.price?.id;
  if(price!==c.prices[p.sku]||session.currency!==p.currency||session.metadata.kopa_revision!==p.revision||session.metadata.kopa_drawing_digest!==drawingDigest(p)||!Number.isInteger(line.quantity)||line.quantity<1||line.quantity>10)throw Error('Order or drawing mismatch');
  if(!p.releaseApproved&&!c.prototypeTests)throw Error('Unreleased production design');
  key='orders/'+session.id;owner=randomUUID();const startedAt=now();
  const attempt={state:'sending',owner,firstAttemptAt:startedAt,leaseUntil:startedAt+60000,sku:p.sku,revision:p.revision};
  const first=await ledger.set(key,attempt,{onlyIfNew:true});
  if(!first.modified){
   const prior=await ledger.get(key);if(!prior)throw Error('Missing ledger state');
   if(prior.data.state==='sent')return json({received:true,duplicate:true});
   if(prior.data.leaseUntil>now())throw Error('Delivery in progress');
   // Do not resend an uncertain email after the provider's 24-hour deduplication window.
   if(now()-prior.data.firstAttemptAt>23*3600000)throw Error('Uncertain delivery requires manual reconciliation');
   attempt.firstAttemptAt=prior.data.firstAttemptAt;
   const acquired=await ledger.set(key,attempt,{onlyIfMatch:prior.etag});if(!acquired.modified)throw Error('Delivery claimed elsewhere');
  }
  claimed=true;
  const prototype=c.testMode||!p.releaseApproved;
  const payload={from:c.env.KOPA_EMAIL_FROM,to:[c.env.KOPA_ORDER_EMAIL],subject:`${prototype?'TEST ONLY — ':''}kopa paid order | ${p.name} × ${line.quantity} | ${session.id}`,text:[prototype?'TEST ORDER: PROTOTYPE FILES. DO NOT MANUFACTURE.':'Paid order - production pack attached.',`Product: ${p.name}`,`SKU: ${p.sku}`,`Revision: ${p.revision}`,`Quantity: ${line.quantity}`,`Stripe Checkout Session: ${session.id}`,`Payment reference: ${session.payment_intent}`,`Drawing SHA-256: ${drawingDigest(p)}`,'','Confirm material thickness, workshop setup and released production specification before cutting.','Customer contact and delivery address are available in the Stripe order.'].join('\n'),attachments:makePack(p).filter(f=>!f.filename.endsWith('-spec.json')).map(f=>({filename:f.filename,content:Buffer.from(f.content).toString('base64')}))};
  const response=await fetcher('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${c.env.RESEND_API_KEY}`,'Content-Type':'application/json','Idempotency-Key':'kopa-production/'+session.id},body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('Production email failed');const sent=await response.json();if(!sent.id)throw Error('Missing email receipt');
  const current=await ledger.get(key);if(current?.data.owner!==owner)throw Error('Delivery lease changed');
  const saved=await ledger.set(key,{...attempt,state:'sent',sentAt:now(),emailId:sent.id},{onlyIfMatch:current.etag});if(!saved.modified)throw Error('Delivery receipt not recorded');
  return json({received:true,fulfilled:true});
 }catch{
  if(claimed){try{const current=await ledger.get(key);if(current?.data.owner===owner)await ledger.set(key,{...current.data,leaseUntil:0},{onlyIfMatch:current.etag});}catch{}}
  console.error('kopa fulfilment pending; inspect the signed event and order ledger.');
  return json({error:'Fulfilment pending; retry required'},503);
 }
}

export async function publicConfig(c,{fetcher=fetch}={}){
 const products={};
 try{requireReady(c);for(const p of catalog){if(!usable(p,c))continue;const price=await stripe(c,'prices/'+encodeURIComponent(c.prices[p.sku]),{},fetcher);if(price.active&&price.type==='one_time'&&price.currency===p.currency&&price.livemode!==c.testMode&&Number.isInteger(price.unit_amount)&&price.unit_amount>0)products[p.sku]={available:true,amount:price.unit_amount,currency:price.currency,revision:p.revision};}}catch{return json({enabled:false,products:{}});}
 return json({enabled:Object.keys(products).length>0,testMode:c.testMode,products});
}
