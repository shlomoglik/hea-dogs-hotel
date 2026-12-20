import type {
  DocumentData,
  DocumentSnapshot,
  Firestore,
  Transaction,
} from 'firebase-admin/firestore';
import type { IActor } from './endpoint';
import { dogAgeEvidenceSchema } from '../boarding/dogAge';
import { evidence } from '../boarding/agreement';
import { breedSelectionSchema, type BreedSelection } from '../boarding/breedSelection';
import {
  BoardingError,
  type IBooking,
  type IDog,
  type IProfile,
  type IRequest,
} from '../boarding/model';

export const workspace = (db: Firestore, uid: string) =>
  db.collection('workspace').doc(uid);
export const dogsFor = (db: Firestore, uid: string) =>
  workspace(db, uid).collection('dogs');
export const bookingsFor = (db: Firestore, uid: string) =>
  workspace(db, uid).collection('invitations');

export function ownerOf(doc: DocumentSnapshot) {
  const owner = doc.ref.parent.parent;
  if (!owner || owner.parent.path !== 'workspace')
    throw new BoardingError('invalid');
  return owner.id;
}

export function readProfile(doc: DocumentSnapshot, actor?: IActor): IProfile {
  const data = doc.data() ?? {};
  return {
    ownerName: data.ownerName ?? actor?.name ?? '',
    phone: data.phone ?? '',
    identityNumber: data.identityNumber ?? '',
    email: actor?.email ?? data.email ?? '',
    revision: data.revision ?? 0,
  };
}

function dogFields(id: string, data: DocumentData): IDog & { breedSelection?: BreedSelection } {
  const age = dogAgeEvidenceSchema.safeParse(data.ageEvidence);
  const selection = breedSelectionSchema.safeParse(data.breedSelection);
  // Retain the original field spelling for existing Firestore dogs.
  return {
    id,
    dogId: id,
    dogName: data.dogName,
    dogBread: data.dogBread ?? '',
    ...(selection.success ? { breedSelection: selection.data } : {}),
    dogGender: data.dogGender,
    dogAge: data.dogAge ?? '',
    ...(age.success ? { ageEvidence: age.data } : {}),
    dogPhysicalDescription: data.dogPhysicalDescription ?? '',
    feeding: data.feeding ?? '',
    feedingFrequency: data.feedingFrequency ?? '',
    feedingAmount: data.feedingAmount ?? '',
    treats: data.treats ?? '',
    grooming: data.grooming ?? '',
    care: data.care ?? '',
    revision: data.revision ?? 0,
  };
}

export function readDog(doc: DocumentSnapshot) {
  const data = doc.data();
  if (!data) throw new BoardingError('invalidDog', 404);
  return dogFields(doc.id, data);
}
export function readBooking(doc: DocumentSnapshot): IBooking {
  const data = doc.data();
  if (!data) throw new BoardingError('notFound', 404);
  // Do not copy private audit, staff or import metadata into account responses.
  const ownerId = ownerOf(doc);
  const status = data.status ?? 'draft';
  const proof = evidence.safeParse(data.acknowledgement);
  return {
    id: doc.id,
    ownerId,
    ownerName: data.ownerName ?? '',
    email: data.email ?? '',
    phone: data.phone ?? '',
    identityNumber:
      data.identityNumber ??
      (data.ownerId !== ownerId ? (data.ownerId ?? '') : ''),
    startDate: data.startDate,
    endDate: data.endDate,
    sHour: data.sHour ?? '',
    eHour: data.eHour ?? '',
    status,
    revision: data.revision ?? 0,
    notes: data.notes ?? '',
    dogs: (data.dogs ?? []).map((dog: DocumentData) =>
      dogFields(dog.id ?? dog.dogId, dog),
    ),
    ...(data.archived === true ? { archived: true } : {}),
    createdAt: data.createdAt ?? '',
    history: data.history ?? [],
    ...(status !== 'draft' && proof.success
      ? { acknowledgement: proof.data }
      : {}),
  };
}

export async function ownedDogs(
  tx: Transaction,
  db: Firestore,
  uid: string,
  dogIds: IRequest['dogIds'],
) {
  if (!dogIds.length) throw new BoardingError('invalidDog');
  const refs = dogIds.map((id) => dogsFor(db, uid).doc(id));
  return (await tx.getAll(...refs)).map(readDog);
}
