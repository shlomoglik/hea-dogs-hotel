import { renderHook, waitFor } from '@testing-library/react';
import { api } from '../boarding/client';
import { watchBookingSignal } from '../firebase/bookingWatch';
import { useBookingUpdates } from './useBookingUpdates';

const mockUser = { uid: 'demo-listener' };
const mockAuth = { currentUser: mockUser as typeof mockUser | null };
const mockSession = { user: mockUser, role: 'staff', notify: jest.fn() };
jest.mock('../context/userContext', () => ({
  useUserContext: () => mockSession,
}));
jest.mock('../firebase', () => ({ clientAuth: () => mockAuth }));
jest.mock('../boarding/client', () => ({ api: jest.fn() }));
jest.mock('../firebase/bookingWatch', () => ({
  watchBookingSignal: jest.fn(),
}));

const watch = jest.mocked(watchBookingSignal);
const stop = jest.fn();
const reload = jest.fn(async () => {});
beforeEach(() => {
  jest.clearAllMocks();
  mockSession.role = 'staff';
  mockAuth.currentUser = mockUser;
  watch.mockReturnValue(stop);
});

test('account changes suppress queued callbacks and unmount detaches the listener and reconnect handler', async () => {
  const { unmount } = renderHook(() => useBookingUpdates('owner', reload));
  await waitFor(() => expect(watch).toHaveBeenCalledTimes(1));
  const [path, signal, failed] = watch.mock.calls[0];
  expect(path).toBe('customerBookingSignals/demo-listener');
  signal();
  expect(reload).toHaveBeenCalledTimes(1);
  mockAuth.currentUser = null;
  signal();
  failed();
  unmount();
  expect(stop).toHaveBeenCalledTimes(1);
  mockAuth.currentUser = mockUser;
  window.dispatchEvent(new Event('online'));
  signal();
  await Promise.resolve();
  expect(watch).toHaveBeenCalledTimes(1);
  expect(reload).toHaveBeenCalledTimes(1);
  expect(mockSession.notify).not.toHaveBeenCalled();
});

test('a late reviewer authorization cannot install a watch after sign-out', async () => {
  let resolve!: () => void;
  const authorization = new Promise<void>((done) => {
    resolve = done;
  });
  jest.mocked(api).mockReturnValueOnce(authorization);
  const { unmount } = renderHook(() => useBookingUpdates('review', reload));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      mockUser,
      'admin/invitations/watch',
      'POST',
      {},
    ),
  );
  unmount();
  resolve();
  await authorization;
  expect(watch).not.toHaveBeenCalled();
});

test('losing the staff role detaches the queue and prevents reattachment', async () => {
  const { rerender } = renderHook(() => useBookingUpdates('review', reload));
  await waitFor(() => expect(watch).toHaveBeenCalledTimes(1));
  const [path, signal] = watch.mock.calls[0];
  expect(path).toBe('staffBookingSignals/review');
  mockSession.role = 'customer';
  rerender();
  signal();
  window.dispatchEvent(new Event('online'));
  await Promise.resolve();
  expect(stop).toHaveBeenCalledTimes(1);
  expect(api).toHaveBeenCalledTimes(1);
  expect(watch).toHaveBeenCalledTimes(1);
  expect(reload).not.toHaveBeenCalled();
});
