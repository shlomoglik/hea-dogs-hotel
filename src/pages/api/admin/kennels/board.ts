import { endpoint, empty } from '@/lib/api/endpoint';
import { readBoard } from '@/lib/api/placements';
export default endpoint('GET', 'staff', empty, ({ db }) => readBoard(db));
