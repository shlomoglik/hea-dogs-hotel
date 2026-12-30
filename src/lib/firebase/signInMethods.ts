import {
  EmailAuthProvider,
  GoogleAuthProvider,
  linkWithCredential,
  reauthenticateWithCredential,
  sendSignInLinkToEmail,
  type User,
} from 'firebase/auth';
import { signInMethodsEnabled, stagingSignInOrigin } from './featureFlags';
import { clientAuth } from './index';

const linkIntentKey = 'hea.email-link-account';
const sameEmail = (left: string, right: string) =>
  left.trim().toLowerCase() === right.trim().toLowerCase();

export function authCode(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error
    ? error.code
    : undefined;
}

export function assertSignInOrigin() {
  if (
    !signInMethodsEnabled ||
    (stagingSignInOrigin && window.location.origin !== stagingSignInOrigin)
  )
    throw new Error('Sign-in methods unavailable for this origin');
}

export async function sendEmailLink(email: string, resumeLocalHandoff = false) {
  assertSignInOrigin();
  await sendSignInLinkToEmail(clientAuth(), email, {
    url:
      window.location.origin +
      '/auth/email' +
      (resumeLocalHandoff ? '?heaMcpResume=1' : ''),
    handleCodeInApp: true,
  });
}

export async function sendAccountEmailLink(user: User) {
  assertSignInOrigin();
  if (!user.email || !user.emailVerified || clientAuth().currentUser !== user)
    throw new Error('Verified account required');
  const intent = crypto.randomUUID();
  localStorage.setItem(linkIntentKey, user.uid + ':' + intent);
  try {
    await sendSignInLinkToEmail(clientAuth(), user.email, {
      url: window.location.origin + '/auth/email?heaLinkIntent=' + intent,
      handleCodeInApp: true,
    });
  } catch (error) {
    if (localStorage.getItem(linkIntentKey) === user.uid + ':' + intent)
      localStorage.removeItem(linkIntentKey);
    throw error;
  }
}

export async function completeAccountEmailLink(
  user: User | null,
  email: string,
  href: string,
  intent: string,
) {
  assertSignInOrigin();
  if (
    !user?.email ||
    !user.emailVerified ||
    !sameEmail(email, user.email) ||
    clientAuth().currentUser !== user ||
    localStorage.getItem(linkIntentKey) !== user.uid + ':' + intent
  )
    throw new Error('Verified account required');

  const credential = EmailAuthProvider.credentialWithLink(user.email, href);
  if (user.providerData.some(({ providerId }) => providerId === 'password')) {
    await reauthenticateWithCredential(user, credential);
  } else {
    await linkWithCredential(user, credential);
  }
  if (localStorage.getItem(linkIntentKey) === user.uid + ':' + intent)
    localStorage.removeItem(linkIntentKey);
}

function isEmailForAccount(user: User, email: string) {
  return !!user.email && sameEmail(user.email, email);
}

// A collision can return the credential from the Firebase popup. Keep it in
// memory only. Firebase must validate it again when linking to the signed-in
// account. A verified mailbox proof for exactly this address is also required.
let pendingGoogle:
  | {
      email: string;
      credential: NonNullable<
        ReturnType<typeof GoogleAuthProvider.credentialFromError>
      >;
    }
  | undefined;

export function rememberGoogleCollision(error: unknown) {
  pendingGoogle = undefined;
  if (authCode(error) !== 'auth/account-exists-with-different-credential')
    return;
  try {
    const credential = GoogleAuthProvider.credentialFromError(
      error as Parameters<typeof GoogleAuthProvider.credentialFromError>[0],
    );
    const token = credential?.idToken;
    if (!credential || !token) return;
    // The emulator may return strict JSON, while Google returns an ID token.
    const claims = JSON.parse(
      token.startsWith('{')
        ? token
        : atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')),
    );
    if (claims.email_verified === true && typeof claims.email === 'string') {
      pendingGoogle = { email: claims.email, credential };
    }
  } catch {
    // The original login is still available when no safe proof is present.
  }
}

export function canRecoverGoogle(user: User) {
  return (
    !!pendingGoogle &&
    user.emailVerified &&
    isEmailForAccount(user, pendingGoogle.email)
  );
}

export async function linkRecoveredGoogle(user: User) {
  assertSignInOrigin();
  const recovery = pendingGoogle;
  if (!recovery || !canRecoverGoogle(user) || clientAuth().currentUser !== user)
    throw new Error('Verified account required');
  pendingGoogle = undefined;
  await linkWithCredential(user, recovery.credential);
}
