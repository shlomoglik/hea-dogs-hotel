import { createOwnDogs, dogCreateInput } from '@/lib/api/customerDogs';
import { endpoint } from '@/lib/api/endpoint';

export default endpoint(
  'POST',
  'signedIn',
  dogCreateInput.array().min(1),
  async (context, input) => {
    const { result } = await createOwnDogs(
      context,
      input,
      context.request.headers['idempotency-key'],
    );
    return result;
  },
);
