import { empty, endpoint } from '@/lib/api/endpoint';
import { getTermsEditor } from '@/lib/api/terms';

export default endpoint('GET', 'admin', empty, getTermsEditor);
