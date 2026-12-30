import { accessPlan } from './access-plan';

test('each environment has a repeatable review-only plan, including revoked tombstones', () => {
  for (const source of ['demo', 'staging', 'production'] as const) {
    const inventory = {
      source,
      staff: ['desk', 'desk', 'gone', 'missing', 'owner'],
      publishers: ['editor', 'gone'],
      bootstrap: ['owner'],
      registered: ['desk', 'editor', 'owner', 'gone'],
      recorded: ['gone'],
    };
    const result = accessPlan(source, inventory);
    expect(result).toEqual([
      {
        uid: 'desk',
        status: 'needs-owner-review',
        revision: 0,
        proposed: ['deskRead', 'bookingDecide', 'stayCare'],
      },
      {
        uid: 'editor',
        status: 'needs-owner-review',
        revision: 0,
        proposed: ['termsRead', 'termsPublish'],
      },
      { uid: 'gone', status: 'skip-existing' },
      { uid: 'missing', status: 'unresolved' },
      { uid: 'owner', status: 'protected' },
    ]);
    expect(accessPlan(source, inventory)).toEqual(result);
    expect(() =>
      accessPlan(source === 'demo' ? 'staging' : 'demo', inventory),
    ).toThrow('Project mismatch');
  }
});
