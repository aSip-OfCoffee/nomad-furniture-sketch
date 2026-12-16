import {checkout,config} from '../../commerce/payments.mjs';
import {getStore} from '@netlify/blobs';
export default request=>{
 const store=getStore({name:'kopa-checkout-attempts',consistency:'strong'});
 const ledger={set:(key,value,options)=>store.setJSON(key,value,options),get:key=>store.getWithMetadata(key,{type:'json'})};
 return checkout(request,config(),{ledger});
};
