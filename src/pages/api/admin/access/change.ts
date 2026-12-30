import { endpoint } from '@/lib/api/endpoint';
import { changeAccess, assign } from '@/lib/api/access';
export default endpoint('POST', 'admin', changeAccess, assign);
