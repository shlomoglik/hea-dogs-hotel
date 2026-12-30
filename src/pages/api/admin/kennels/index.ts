import { endpoint, empty } from '@/lib/api/endpoint';
import { listKennels } from '@/lib/api/kennels';
export default endpoint('GET', 'deskRead', empty, ({ db }) => listKennels(db));
