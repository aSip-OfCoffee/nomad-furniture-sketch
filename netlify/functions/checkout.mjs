import {checkout,config} from '../../commerce/payments.mjs';
export default request=>checkout(request,config());
