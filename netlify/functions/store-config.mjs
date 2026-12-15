import {publicConfig,config,json} from '../../commerce/payments.mjs';
export default request=>request.method==='GET'?publicConfig(config()):json({error:'Method not allowed'},405);
