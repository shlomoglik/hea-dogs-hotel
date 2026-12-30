import { keySchema } from '../src/lib/boarding/model';
import { presets } from '../src/lib/boarding/access';

type Source = 'demo' | 'staging' | 'production';
type Inventory = {
  source: Source;
  staff: string[];
  publishers: string[];
  bootstrap: string[];
  registered: string[];
  // Includes tombstones: empty capabilities with a nonzero revision are revoked.
  recorded: string[];
};

// Pure review aid. Input is an explicit, independently verified single-project
// inventory. Never read process.env, contact a service or provide an apply mode.
export function accessPlan(target: Source, inventory: Inventory) {
  if (target !== inventory.source) throw new Error('Project mismatch');
  const { staff, publishers, bootstrap, registered, recorded } = inventory;
  return [...new Set([...staff, ...publishers])].sort().map((uid) => {
    if (!keySchema.safeParse(uid).success || !registered.includes(uid))
      return { uid, status: 'unresolved' };
    if (bootstrap.includes(uid)) return { uid, status: 'protected' };
    if (recorded.includes(uid)) return { uid, status: 'skip-existing' };
    return {
      uid,
      status: 'needs-owner-review',
      revision: 0,
      proposed: [
        ...(staff.includes(uid) ? presets.staff : []),
        ...(publishers.includes(uid) ? presets.termsPublisher : []),
      ],
    };
  });
}
