import { endpoint, empty } from '@/lib/api/endpoint';
import { listOwnDogs } from '@/lib/api/customerBookings';

export default endpoint('GET', 'signedIn', empty, listOwnDogs);
