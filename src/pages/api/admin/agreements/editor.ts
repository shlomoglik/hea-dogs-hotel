import { empty, endpoint } from '@/lib/api/endpoint';
import { getTermsEditor } from '@/lib/api/terms';

export default endpoint('GET', 'termsRead', empty, getTermsEditor);
