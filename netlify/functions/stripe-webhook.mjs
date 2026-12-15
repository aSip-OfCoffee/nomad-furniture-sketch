import {getStore} from '@netlify/blobs';
import {webhook,config} from '../../commerce/payments.mjs';
export default request=>{
 const store=getStore({name:'kopa-production-orders',consistency:'strong'});
 const ledger={set:(key,value,options)=>store.setJSON(key,value,options),get:key=>store.getWithMetadata(key,{type:'json'})};
 return webhook(request,config(),{ledger});
};
