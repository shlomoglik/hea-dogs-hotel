import { endpoint, empty } from '@/lib/api/endpoint';
import { readBoard } from '@/lib/api/placements';
export default endpoint('GET', 'deskRead', empty, ({ db }) => readBoard(db));
