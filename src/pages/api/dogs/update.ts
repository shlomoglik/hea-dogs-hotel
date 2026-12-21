import { dogUpdateInput, updateOwnDog } from '@/lib/api/customerDogs';
import { endpoint } from '@/lib/api/endpoint';

export default endpoint(
  'PATCH',
  'signedIn',
  dogUpdateInput,
  async (context, input) => {
    const { result } = await updateOwnDog(
      context,
      input,
      context.request.headers['idempotency-key'],
    );
    return result;
  },
);
