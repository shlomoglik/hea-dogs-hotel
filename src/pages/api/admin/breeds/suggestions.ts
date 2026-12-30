import { z } from 'zod';
import { endpoint } from '@/lib/api/endpoint';
import {
  breedSuggestions,
  suggestionName,
  suggestionRow,
} from '@/lib/api/breedSuggestions';

const pageSize = 50;

export default endpoint(
  'GET',
  'manageBreeds',
  z.strictObject({ after: suggestionName.optional() }),
  async ({ db }, { after }) => {
    const sorted = breedSuggestions(db).orderBy('name');
    const page = await (after ? sorted.startAfter(after) : sorted)
      .limit(pageSize + 1)
      .get();
    const items = page.docs
      .slice(0, pageSize)
      .map((doc) => suggestionRow.parse(doc.data()));
    return {
      items,
      next: page.size > pageSize ? items[items.length - 1].name : null,
    };
  },
);
