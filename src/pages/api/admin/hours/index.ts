import { endpoint, empty } from '@/lib/api/endpoint';
import { readHours } from '@/lib/api/hours';

export default endpoint('GET', 'admin', empty, async ({ db }) => readHours(db));
