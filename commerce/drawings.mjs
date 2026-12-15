import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const catalog = JSON.parse(readFileSync(new URL('./catalog.json', import.meta.url), 'utf8'));
const rectangle = (w,h) => [[0,0],[w,0],[w,h],[0,h]];
const n = v => Math.round(v*1000)/1000;
const esc = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function partsFor(p) {
  const t=p.thickness;
  if(p.kind==='box') {
    if(Math.min(p.width,p.height,p.depth)<=2*t) throw Error('Box too small for material');
    return [
      {id:'TOP',w:p.width,h:p.depth,points:rectangle(p.width,p.depth)},
      {id:'BOTTOM',w:p.width,h:p.depth,points:rectangle(p.width,p.depth)},
      {id:'LEFT',w:p.depth,h:p.height-2*t,points:rectangle(p.depth,p.height-2*t)},
      {id:'RIGHT',w:p.depth,h:p.height-2*t,points:rectangle(p.depth,p.height-2*t)},
      {id:'BACK',w:p.width-2*t,h:p.height-2*t,points:rectangle(p.width-2*t,p.height-2*t)}
    ];
  }
  const w=p.legWidth,h=p.height-t,half=h/2,slot=t+p.slotClearance,l=(w-slot)/2,r=(w+slot)/2;
  return [
    {id:'TOP',w:p.diameter,h:p.diameter,circle:{x:p.diameter/2,y:p.diameter/2,r:p.diameter/2}},
    {id:'LEG-A',w,h,points:[[0,0],[l,0],[l,half+p.slotClearance/2],[r,half+p.slotClearance/2],[r,0],[w,0],[w,h],[0,h]]},
    {id:'LEG-B',w,h,points:[[0,0],[w,0],[w,h],[r,h],[r,half-p.slotClearance/2],[l,half-p.slotClearance/2],[l,h],[0,h]]},
    ...Array.from({length:4},(_,i)=>({id:`CLEAT-${i+1}`,w:80,h:30,points:rectangle(80,30)}))
  ];
}

export function nestParts(parts, sheet={w:1220,h:2440,margin:20,gap:16}) {
  let x=sheet.margin,y=sheet.margin,row=0;
  return parts.map(part=>{
    if(part.w>sheet.w-2*sheet.margin)throw Error('Part exceeds sheet width');
    if(x+part.w>sheet.w-sheet.margin){x=sheet.margin;y+=row+sheet.gap;row=0;}
    if(y+part.h>sheet.h-sheet.margin)throw Error('Parts exceed one sheet');
    const placed={...part,x:n(x),y:n(y)};x+=part.w+sheet.gap;row=Math.max(row,part.h);return placed;
  });
}

export function drawingDigest(p){return createHash('sha256').update(JSON.stringify({spec:p,parts:partsFor(p)})).digest('hex');}

export function notesFor(p){
 const common=[`kopa ${p.name} | ${p.sku} | revision ${p.revision}`,
 p.releaseApproved?'RELEASED DESIGN - USE THE SPECIFIED REVISION AND MATERIAL.':'PROTOTYPE ONLY - NOT RELEASED FOR CUSTOMER PRODUCTION.',
 'Units: mm. DXF/SVG are nominal finished-part outlines, NOT machine toolpaths or G-code.',
 `Material assumption: ${p.thickness} mm birch plywood. Measure the actual batch before cutting.`,
 'Layout: 1220 x 2440 sheet; 20 mm edge margin; 16 mm nominal gaps. Check clamps and hold-down.',
 'CNC operator: use the appropriate outside/inside cutter compensation; do not scale or apply compensation twice.',
 'No pilot holes, screw lengths, tabs, feed rates or machining depths are encoded. Select these with the workshop.',
 'Square/sand sharp edges after cutting. Make and inspect a prototype; test joints, stability and intended loads.',
 'No load rating is assigned. Do not use any box as a stage, step, seat or load-bearing structure.',
 'Dimension/label/stock geometry is on separate DXF layers; machine CUT profiles only.' ];
 if(p.kind==='box')common.push(
 `Overall W x H x D: ${p.width} x ${p.height} x ${p.depth}. Internal nominal: ${p.width-2*p.thickness} x ${p.height-2*p.thickness} x ${p.depth-p.thickness}.`,
 'Assembly: top and bottom span full width/depth; sides sit BETWEEN them, flush with outside side edges.',
 'Back fits BETWEEN sides/top/bottom, flush with the rear edges. Open front. All joints are plain butt joints.',
 'Clamp square. Workshop must specify and predrill face-to-edge screws for the actual plywood and loads.',
 'Top/bottom pilot centreline: half the measured material thickness in from outer side edges.',
 'Back-panel fixing centreline: half the measured material thickness in from the rear edge.',
 'Grain direction, finishing, stacking and inter-box connections must be agreed before production.' );
 else common.push(
 `Overall: diameter ${p.diameter}, height ${p.height}. Cross legs ${p.legWidth} x ${p.height-p.thickness}.`,
 `Slots: ${n(p.thickness+p.slotClearance)} wide; ${n((p.height-p.thickness)/2+p.slotClearance/2)} deep; centred.`,
 'LEG-A slot opens at the BOTTOM; LEG-B slot opens at the TOP. Interlock at the centre.',
 'Slot-end corners are drawn square. After CNC routing, square the internal corners by hand; do not force the joint.',
 'Cut a slot coupon first. Clearance 0.2 mm is a starting assumption, not a validated production tolerance.',
 'Four 80 x 30 x 18 cleats: one beside each of the four leg arms, flush with the leg tops and clear of the centre joint.',
 'Secure cleats to leg faces, then secure the centred tabletop from below. Workshop selects screws/pilots.',
 'Check screw penetration against 18 mm tabletop thickness; no fastener may emerge through the top.',
 'No glue is assumed. The tabletop must be mechanically fixed before any use. Do not sit/stand on this table.' );
 return common.join('\n')+'\n';
}

export function makePack(p) {
 const parts=nestParts(partsFor(p));let dxf='';const pair=(a,b)=>{dxf+=`${a}\n${b}\n`;};
 pair(0,'SECTION');pair(2,'HEADER');pair(9,'$ACADVER');pair(1,'AC1015');pair(9,'$INSUNITS');pair(70,4);pair(9,'$MEASUREMENT');pair(70,1);pair(0,'ENDSEC');
 pair(0,'SECTION');pair(2,'TABLES');pair(0,'TABLE');pair(2,'LAYER');pair(70,3);
 for(const [name,color] of [['CUT',1],['LABEL',7],['STOCK',8]]){pair(0,'LAYER');pair(2,name);pair(70,0);pair(62,color);pair(6,'CONTINUOUS');}
 pair(0,'ENDTAB');pair(0,'ENDSEC');pair(0,'SECTION');pair(2,'ENTITIES');
 const poly=(points,layer)=>{pair(0,'POLYLINE');pair(8,layer);pair(66,1);pair(10,0);pair(20,0);pair(30,0);pair(70,1);for(const [x,y]of points){pair(0,'VERTEX');pair(8,layer);pair(10,n(x));pair(20,n(y));pair(30,0);}pair(0,'SEQEND');pair(8,layer);};
 poly(rectangle(1220,2440),'STOCK');
 let shapes='';
 for(const a of parts){
  if(a.circle){pair(0,'CIRCLE');pair(8,'CUT');pair(10,n(a.x+a.circle.x));pair(20,n(a.y+a.circle.y));pair(30,0);pair(40,a.circle.r);shapes+=`<circle cx="${a.x+a.circle.x}" cy="${a.y+a.circle.y}" r="${a.circle.r}"/>`;}
  else{poly(a.points.map(([x,y])=>[x+a.x,y+a.y]),'CUT');shapes+=`<polygon points="${a.points.map(([x,y])=>`${n(x+a.x)},${n(y+a.y)}`).join(' ')}"/>`;}
  pair(0,'TEXT');pair(8,'LABEL');pair(10,a.x+8);pair(20,a.y+a.h/2);pair(30,0);pair(40,Math.min(8,a.h/5));pair(1,a.id);
 }
 pair(0,'ENDSEC');pair(0,'EOF');
 const labels=parts.map(a=>`<text x="${a.x+8}" y="${a.y+a.h/2}" font-size="${Math.min(9,a.h/5)}">${esc(a.id)}</text><text x="${a.x+8}" y="${a.y+a.h/2+9}" font-size="${Math.min(7,a.h/6)}">${a.w} × ${a.h} × ${p.thickness}</text>`).join('');
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1220mm" height="2440mm" viewBox="0 0 1220 2440"><title>${esc(p.name)} - ${p.revision} cutting layout</title><rect width="1220" height="2440" fill="white"/><g fill="#f2eadc" stroke="#242b24" stroke-width="0.5">${shapes}</g><g font-family="Arial,sans-serif" fill="#242b24">${labels}<text x="20" y="2350" font-size="24">kopa / ${esc(p.name)} / ${p.revision}</text><text x="20" y="2380" font-size="14">${p.releaseApproved?'RELEASED':'PROTOTYPE ONLY'} · 1:1 mm · ${p.thickness} mm plywood · nominal profiles, not toolpaths</text><text x="20" y="2405" font-size="12">1220 × 2440 stock · CUT profiles only · read assembly notes before machining</text></g></svg>`;
 const csv='part,quantity,width_mm,height_mm,thickness_mm,revision\n'+parts.map(a=>`${a.id},1,${a.w},${a.h},${p.thickness},${p.revision}`).join('\n')+'\n';
 const prefix=`${p.sku}-${p.revision}`;
 return [{filename:`${prefix}.dxf`,content:dxf},{filename:`${prefix}.svg`,content:svg},{filename:`${prefix}-cut-list.csv`,content:csv},{filename:`${prefix}-assembly.txt`,content:notesFor(p)},{filename:`${prefix}-spec.json`,content:JSON.stringify({product:p,digest:drawingDigest(p),parts:partsFor(p)},null,2)}];
}

export function previewSVG(p) {
 const body=p.kind==='box'?`<path d="M160 180L310 110 480 185 330 260Z" fill="#eddbb7"/><path d="M160 180L330 260 330 465 160 382Z" fill="#c6a674"/><path d="M330 260L480 185 480 389 330 465Z" fill="#dbc299"/><path d="M344 270L465 211 465 378 344 438Z" fill="#998363"/><path d="M344 270L465 211 465 225 357 278 357 426 344 438Z" fill="#e9d8b8"/>`:`<path d="M175 238L195 230 225 455 204 464Z" fill="#c6a674"/><path d="M412 230L432 240 423 459 403 466Z" fill="#c6a674"/><path d="M295 247L318 246 329 489 307 493Z" fill="#dfc49a"/><path d="M182 350L416 332 419 357 190 377Z" fill="#d5b78b"/><path d="M137 191C137 117 473 117 473 191L473 208C473 282 137 282 137 208Z" fill="#b99a6e"/><ellipse cx="305" cy="191" rx="168" ry="66" fill="#e5cfa8"/>`;
 return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 640"><rect width="640" height="640" fill="#f3f1e9"/><ellipse cx="320" cy="500" rx="190" ry="21" fill="#252f2110"/>${body}<text x="32" y="568" font-family="Arial,sans-serif" font-size="23" fill="#242b24">kopa / ${esc(p.name)}</text><text x="32" y="598" font-family="Arial,sans-serif" font-size="13" fill="#647451">P01 · CONCEPT ILLUSTRATION · PROTOTYPE REQUIRED</text></svg>`;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const out=process.argv[2]||'manufacturing/prototypes';mkdirSync(out,{recursive:true});
 for(const p of catalog){for(const f of makePack(p))writeFileSync(path.join(out,f.filename),f.content);writeFileSync(path.join(out,`${p.sku}-preview.svg`),previewSVG(p));}
 console.log(`Generated ${catalog.length} prototype drawing packs in ${out}`);
}
