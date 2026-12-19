import { decode, type IProjection, type IReject } from './decode';
import { rowSchema, sourceSchema, type IRow } from './source';

type IPosition = { position: number; layout: IRow['layout'] | 'unknown' };
export type IDecision = IPosition &
  (
    | { kind: 'exception'; reason: IReject }
    | { kind: 'excluded'; reason: NonNullable<IRow['exclude']> }
    | { kind: 'eligible'; data: IProjection }
  );
type ICounts = {
  input: number;
  eligible: number;
  excluded: number;
  exception: number;
};
const counts = (): ICounts => ({
  input: 0,
  eligible: 0,
  excluded: 0,
  exception: 0,
});

function groups<T>(items: T[], get: (value: T) => string) {
  const index = new Map<string, T[]>();
  for (const item of items) {
    const k = get(item);
    const bucket = index.get(k) ?? [];
    bucket.push(item);
    index.set(k, bucket);
  }
  return index;
}

function summary(rows: IDecision[]) {
  const total = counts();
  const layouts = {
    current: counts(),
    historical: counts(),
    unknown: counts(),
  };
  const reasons: Record<string, number> = {};
  const statuses: Record<string, number> = {};
  const people = new Set<string>();
  const dogs = new Set<string>();
  let references = 0;
  for (const item of rows) {
    for (const target of [total, layouts[item.layout]]) {
      target.input++;
      target[item.kind]++;
    }
    if (item.kind === 'eligible') {
      const { booking, privateSource } = item.data;
      people.add(booking.ownerId);
      dogs.add(booking.ownerId + '/' + item.data.dog.id);
      references += Object.values(privateSource.references).filter(
        Boolean,
      ).length;
      statuses[booking.status] = (statuses[booking.status] ?? 0) + 1;
    } else reasons[item.reason] = (reasons[item.reason] ?? 0) + 1;
  }
  if (
    [total, ...Object.values(layouts)].some(
      (r) => r.input !== r.eligible + r.excluded + r.exception,
    )
  )
    throw new Error('unreconciled');
  return {
    total,
    layouts,
    reasons,
    statuses,
    customers: people.size,
    dogs: dogs.size,
    references,
  };
}

type ICandidate = Extract<IDecision, { kind: 'eligible' }>;
const eligible = (value: IDecision): value is ICandidate =>
  value.kind === 'eligible';
function quarantine(decisions: IDecision[], item: IPosition, reason: IReject) {
  const { position, layout } = item;
  if (decisions[position - 1].kind === 'eligible')
    decisions[position - 1] = { position, layout, kind: 'exception', reason };
}

function checkDuplicates(decisions: IDecision[]) {
  const candidates = decisions.filter(eligible);
  const fields = (data: IProjection) => {
    const b = data.booking;
    return [b.ownerId, data.dog.id, b.startDate, b.endDate, b.sHour, b.eHour];
  };
  for (const matches of groups(candidates, (item) =>
    JSON.stringify(fields(item.data)),
  ).values()) {
    if (matches.length > 1)
      matches.forEach((item) =>
        quarantine(decisions, item, 'possible_duplicate'),
      );
  }
  // Explicit bindings are necessary, but conflicting identifiers still need review.
  function bijection(
    left: (p: IProjection) => string,
    right: (p: IProjection) => string,
  ) {
    const known = candidates.filter(
      (item) => left(item.data) && right(item.data),
    );
    for (const [key, value] of [
      [left, right],
      [right, left],
    ]) {
      for (const matches of groups(known, (item) => key(item.data)).values()) {
        if (new Set(matches.map((item) => value(item.data))).size > 1)
          matches.forEach((item) =>
            quarantine(decisions, item, 'conflicting_identity'),
          );
      }
    }
  }
  bijection(
    (p) => p.booking.ownerId,
    (p) => p.customer.identityNumber,
  );
  bijection(
    (p) => p.privateSource.dog,
    (p) =>
      JSON.stringify([p.booking.ownerId, p.dog.dogName.trim().toLowerCase()]),
  );
}

export function plan(input: unknown) {
  const parsed = sourceSchema.safeParse(input);
  // Never bubble validation diagnostics containing source values to the CLI.
  if (!parsed.success) throw new Error('invalid_workbook_contract');
  const book = parsed.data;
  const people = groups(book.people, (p) => p.key);
  const uids = groups(book.people, (p) => p.uid);
  const emails = groups(book.people, (p) => p.email.toLowerCase());
  const dogs = groups(book.dogs, (d) => d.key);
  const dogIds = groups(book.dogs, (d) => JSON.stringify([d.person, d.id]));
  const inputRows = book.rows.map((row) => rowSchema.safeParse(row));
  // Even an invalid row can conflict with another row's stable source key.
  const sourceIds = groups(
    book.rows.flatMap((raw) => {
      const id = (raw as { sourceId?: unknown } | null)?.sourceId;
      return typeof id === 'string' ? [id] : [];
    }),
    (id) => id,
  );
  const decisions: IDecision[] = inputRows.map((result, i): IDecision => {
    const position = i + 1;
    const raw = book.rows[i] as { layout?: unknown } | null;
    const layout =
      raw?.layout === 'current' || raw?.layout === 'historical'
        ? raw.layout
        : 'unknown';
    const fail = (reason: IReject): IDecision => ({
      position,
      layout,
      kind: 'exception',
      reason,
    });
    if (!result.success) return fail('bad_row');
    const row = result.data;
    if (sourceIds.get(row.sourceId)?.length !== 1) return fail('duplicate_id');
    if (row.exclude) {
      if (row.exclude === 'empty' && row.cells.some((value) => value.length))
        return fail('bad_row');
      return { position, layout, kind: 'excluded', reason: row.exclude };
    }
    const owners = people.get(row.person ?? '');
    const pets = dogs.get(row.dog ?? '');
    if (!owners || !pets) return fail('missing_binding');
    const owner = owners[0],
      pet = pets[0];
    if (
      owners.length !== 1 ||
      pets.length !== 1 ||
      owner.key !== pet.person ||
      uids.get(owner.uid)?.length !== 1 ||
      emails.get(owner.email.toLowerCase())?.length !== 1 ||
      dogIds.get(JSON.stringify([pet.person, pet.id]))?.length !== 1
    )
      return fail('ambiguous_binding');
    const data = decode(book, row, owner, pet);
    return typeof data === 'string'
      ? fail(data)
      : { position, layout, kind: 'eligible', data };
  });
  checkDuplicates(decisions);
  // A quarantined row cannot supply a profile for an otherwise eligible row.
  // Dependencies may span both a person and several dogs, so repeat to stability.
  let changed: boolean;
  do {
    changed = false;
    const remaining = new Map(
      decisions.filter(eligible).map(({ data }) => [data.row.sourceId, data]),
    );
    for (const item of decisions.filter(eligible)) {
      const { person, dog } = item.data.privateSource;
      const ownerSource = people.get(person)![0].profileRow;
      const petSource = dogs.get(dog)![0].profileRow;
      if (
        remaining.get(ownerSource)?.row.person !== person ||
        remaining.get(petSource)?.row.dog !== dog
      ) {
        quarantine(decisions, item, 'profile_row_unavailable');
        changed = true;
      }
    }
  } while (changed);

  const rows = decisions.filter(eligible).map(({ data }) => data);
  const customers = rows.filter(
    (p) => people.get(p.privateSource.person)![0].profileRow === p.row.sourceId,
  );
  const pets = rows.filter(
    (p) => dogs.get(p.privateSource.dog)![0].profileRow === p.row.sourceId,
  );
  const report = summary(decisions);
  if (
    customers.length !== report.customers ||
    pets.length !== report.dogs ||
    rows.length !== report.total.eligible
  )
    throw new Error('unreconciled_profiles');
  return { decisions, report, rows, customers, pets };
}

export type IPlan = ReturnType<typeof plan>;
