import { endpoint } from '@/lib/api/endpoint';
import { listInput, listAccounts } from '@/lib/api/access';
export default endpoint('POST', 'admin', listInput, listAccounts);
