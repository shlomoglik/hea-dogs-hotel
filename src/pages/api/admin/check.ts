import { endpoint, empty } from '@/lib/api/endpoint';
export default endpoint('GET', 'admin', empty, async () => ({ isAdmin: true }));
