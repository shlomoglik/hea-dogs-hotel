import { endpoint } from '@/lib/api/endpoint';
import { listInput, listAccounts } from '@/lib/api/access';
export default endpoint(
  'GET',
  'admin',
  listInput.omit({ q: true }).transform((input) => ({ ...input, q: '' })),
  listAccounts,
);
