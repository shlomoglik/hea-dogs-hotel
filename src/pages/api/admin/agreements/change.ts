import { endpoint } from '@/lib/api/endpoint';
import { updateTerms } from '@/lib/api/terms';
import { changeTerms } from '@/lib/boarding/terms';

export default endpoint('POST', 'admin', changeTerms, updateTerms);
