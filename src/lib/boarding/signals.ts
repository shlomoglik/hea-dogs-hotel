// Only document paths cross this boundary. The authenticated API supplies the data.
export const customerSignal = (uid: string) => 'customerBookingSignals/' + uid;
export const reviewSignal = 'staffBookingSignals/review';
