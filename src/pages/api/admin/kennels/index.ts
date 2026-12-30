import { endpoint, empty } from '@/lib/api/endpoint';
import { listKennels } from '@/lib/api/kennels';
export default endpoint('GET', 'staff', empty, ({ db }) => listKennels(db));
