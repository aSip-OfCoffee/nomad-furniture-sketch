import {getStore} from '@netlify/blobs';
import Stripe from 'stripe';
import {webhook,config} from '../../commerce/payments.mjs';
export default request=>{
 const store=getStore({name:'kopa-production-orders',consistency:'strong'});
 const ledger={set:(key,value,options)=>store.setJSON(key,value,options),get:key=>store.getWithMetadata(key,{type:'json'})};
 const client=new Stripe(process.env.STRIPE_SECRET_KEY,{apiVersion:'2026-11-18.endive'});
 return webhook(request,config(),{ledger,constructEvent:(raw,signature,secret)=>client.webhooks.constructEvent(raw,signature,secret)});
};
