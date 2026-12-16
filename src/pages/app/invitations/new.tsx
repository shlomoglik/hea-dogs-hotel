import InvitationForm from '@/lib/components/InvitationForm';
import { Heading } from '@/lib/components/common/Boarding';
export default function NewInvitationRoute() {
  return (
    <div className='narrow'>
      <Heading title='newBooking' />
      <InvitationForm />
    </div>
  );
}
