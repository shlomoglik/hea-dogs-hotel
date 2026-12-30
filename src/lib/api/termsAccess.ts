import { BoardingError } from '../boarding/model';
import type { Access } from '../boarding/access';

export function termsAccess({ capabilities }: Pick<Access, 'capabilities'>) {
  if (!capabilities.includes('termsRead'))
    throw new BoardingError('forbidden', 403);
  return {
    canEdit: capabilities.includes('termsEdit'),
    canPublish: capabilities.includes('termsPublish'),
    canSetPolicy: capabilities.includes('termsPolicy'),
  };
}
