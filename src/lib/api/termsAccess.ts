import { BoardingError } from '../boarding/model';
import { demoProject, serverTarget } from '../firebase/target';
import type { IActor } from './endpoint';

// No legacy or Staging grant can enable this local rehearsal. The allowlist
// narrows the existing admin role. It cannot promote a customer or staff member.
export function termsAccess(
  actor: Pick<IActor, 'role' | 'uid'>,
  project = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  env: Record<string, string | undefined> = process.env,
) {
  if (
    actor.role !== 'admin' ||
    project !== demoProject ||
    env.GCLOUD_PROJECT !== demoProject ||
    serverTarget(project, env).mode !== 'emulator'
  )
    throw new BoardingError('forbidden', 403);

  return {
    canPublish: !!env.HEA_DEMO_TERMS_PUBLISHER_UIDS?.split(',').some(
      (uid) => uid.trim() === actor.uid,
    ),
  };
}
