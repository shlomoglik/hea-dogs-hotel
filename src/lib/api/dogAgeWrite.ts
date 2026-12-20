import { FieldValue } from 'firebase-admin/firestore';
import { createDogAgeEvidence, type DogAgeEvidence } from '../boarding/dogAge';
import { dogAgeLabel } from '../boarding/dogAgeDisplay';
import { BoardingError } from '../boarding/model';

export function declaredAge(declaration: unknown, today: string) {
  const ageEvidence = createDogAgeEvidence(declaration, today);
  if (!ageEvidence) throw new BoardingError('invalid');
  return {
    ageEvidence,
    dogAge: dogAgeLabel({ ageEvidence, dogAge: '' }, 'en', today),
  };
}

export function updatedAge(
  input: { dogAge?: string; ageDeclaration?: unknown },
  previous: { dogAge: string; ageEvidence?: DogAgeEvidence },
  today: string,
) {
  if (input.ageDeclaration) return declaredAge(input.ageDeclaration, today);
  if (!input.dogAge) throw new BoardingError('invalid');
  if (
    typeof previous.dogAge === 'string' &&
    input.dogAge === previous.dogAge.trim()
  )
    return { dogAge: previous.dogAge };
  return { dogAge: input.dogAge, ageEvidence: FieldValue.delete() };
}
