import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
  bookingDiscoveryInput,
  discoverBookings,
} from '../../src/lib/api/bookingDiscovery';
import {
  handoffSuggestionInput,
  suggestHandoff,
} from '../../src/lib/api/handoffSuggestions';
import type { ICustomerContext } from '../../src/lib/api/endpoint';
import {
  draftInput,
  draftUpdateInput,
  saveExistingDraft,
  listOwnDogs,
  ownBookingStatus,
  saveNewBooking,
} from '../../src/lib/api/customerBookings';
import {
  createOwnDogs,
  dogCreateInput,
  dogUpdateTarget,
  getOwnDogEditProfile,
  updateOwnDog,
} from '../../src/lib/api/customerDogs';
import { dogProfileWriteSchema } from '../../src/lib/boarding/dogProfileWrite';
import { BoardingError, keySchema } from '../../src/lib/boarding/model';
import type { IGrant } from './grants';

const booking = z.strictObject({ id: keySchema });
const empty = z.strictObject({});
const dogDetails = dogProfileWriteSchema
  .pick({
    dogName: true,
    dogGender: true,
    dogBread: true,
    breedSelection: true,
    ageDeclaration: true,
  })
  .required({ breedSelection: true, ageDeclaration: true });
const createDog = dogDetails.extend({ idempotencyKey: z.uuid() });
const updateDog = dogDetails
  .partial()
  .extend({ ...dogUpdateTarget, idempotencyKey: z.uuid() })
  .refine(
    ({ dogBread, breedSelection }) =>
      (dogBread === undefined) === (breedSelection === undefined),
  )
  .refine(({ dogName, dogGender, dogBread, ageDeclaration }) =>
    [dogName, dogGender, dogBread, ageDeclaration].some(
      (value) => value !== undefined,
    ),
  );
const definitions = [
  {
    name: 'find_my_bookings',
    description:
      'List your non-archived bookings, newest start date first. Optionally filter inclusive start dates and status. Continue with next as after and the same filters, even if a page is empty.',
    scope: 'bookings:discover',
    schema: bookingDiscoveryInput,
  },
  {
    name: 'suggest_handoff',
    description:
      'Suggest a regular arrival or pickup time in Asia/Jerusalem within 14 days of the search start. Provide the opposite endpoint for stay checks. Appointment windows require coordination. Suggestions do not check capacity, reserve a time or submit a booking.',
    scope: 'handoffs:read',
    schema: handoffSuggestionInput,
  },
  {
    name: 'booking_status',
    description: 'Read the current status of one of your HEA bookings.',
    scope: 'bookings:read',
    schema: booking,
  },
  {
    name: 'list_my_dogs',
    description: 'List IDs and names of your own dogs.',
    scope: 'dogs:read',
    schema: empty,
  },
  {
    name: 'get_my_dog_profile',
    description:
      'Read the editable core fields and current revision for one of your dogs. Use list_my_dogs for IDs. Age evidence is read-only. To change age, supply a new age declaration to update_dog. Null indicates unavailable structured data.',
    scope: 'dogs:profile:read',
    schema: z.strictObject({ dogId: keySchema }),
  },
  {
    name: 'create_booking_draft',
    description:
      'Save a draft for your dogs using your saved contact. Reuse the same idempotencyKey for retries. Review and submit, including any required agreement, in HEA.',
    scope: 'drafts:create',
    schema: draftInput,
  },
  {
    name: 'update_booking_draft',
    description:
      'Update dates, times, dogs or notes on one of your existing HEA drafts. Supply its current revision and a retry key. Omitted fields stay as saved.',
    scope: 'drafts:update',
    schema: draftUpdateInput,
  },
  {
    name: 'create_dog',
    description:
      'Create one dog in your HEA account. Supply the breed selection and a known birth date, birth month, or reported age. Use the same UUID idempotencyKey for retries.',
    scope: 'dogs:create',
    schema: createDog,
  },
  {
    name: 'update_dog',
    description:
      'Update selected fields on one of your dogs at its known revision. Omit age and breed to keep them. To change breed, supply both its label and selection. Use the same UUID idempotencyKey for retries.',
    scope: 'dogs:update',
    schema: updateDog,
  },
] as const;
type IAction =
  (typeof definitions)[number]['name'] | 'unknown' | 'authenticate';
export type IAudit = {
  at: string;
  actor: string | null;
  client: string | null;
  action: IAction;
  target: string | null;
  revision: number | null;
  outcome: string;
};
function output(data: object, isError = false) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data) }],
    isError,
  };
}
const url = (id: string) =>
  'http://127.0.0.1:3300/app/invitations/' + encodeURIComponent(id);
export function createTools(
  ctx: ICustomerContext,
  grant: IGrant,
  audit: (entry: IAudit) => void,
) {
  const server = new Server(
    { name: 'hea-emulator', version: '0.1.0' },
    { capabilities: { tools: {} } },
  );
  const allowed = definitions.filter((item) =>
    grant.scopes.includes(item.scope),
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: allowed.map(({ name, description, schema, scope }) => ({
      name,
      description,
      inputSchema: z.toJSONSchema(schema, {
        io: 'input',
      }) as Tool['inputSchema'],
      annotations: {
        readOnlyHint: scope.endsWith(':read') || scope === 'bookings:discover',
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    })),
  }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const tool = definitions.find((item) => item.name === params.name);
    const record = (
      outcome: string,
      target: string | null = null,
      revision: number | null = null,
    ) =>
      audit({
        at: new Date().toISOString(),
        actor: ctx.actor.uid,
        client: grant.clientId,
        action: tool?.name ?? 'unknown',
        target,
        revision,
        outcome,
      });
    try {
      if (!tool || !allowed.includes(tool))
        throw new BoardingError('forbidden', 403);
      const input = params.arguments ?? {};
      switch (tool.name) {
        case 'find_my_bookings': {
          const { bookings, next } = await discoverBookings(
            ctx,
            bookingDiscoveryInput.parse(input),
          );
          record('read');
          return output({
            bookings: bookings.map((row) => ({ ...row, url: url(row.id) })),
            next,
          });
        }
        case 'suggest_handoff': {
          const result = await suggestHandoff(
            ctx.db,
            handoffSuggestionInput.parse(input),
          );
          record('read');
          return output(result);
        }
        case 'list_my_dogs': {
          empty.parse(input);
          const dogs = (await listOwnDogs(ctx)).map(({ id, dogName }) => ({
            id,
            dogName,
          }));
          record('read', 'own_dogs');
          return output({ dogs });
        }
        case 'booking_status': {
          const result = await ownBookingStatus(ctx, booking.parse(input).id);
          record('read', result.id, result.revision);
          return output({ ...result, url: url(result.id) });
        }
        case 'get_my_dog_profile': {
          const { dogId } = tool.schema.parse(input);
          const profile = await getOwnDogEditProfile(ctx, dogId);
          record('read', profile.id, profile.revision);
          return output({
            ...profile,
            url:
              'http://127.0.0.1:3300/app/dogs/' +
              encodeURIComponent(profile.id),
          });
        }
        case 'create_dog': {
          const { idempotencyKey, ...dog } = createDog.parse(input);
          const { replay, result } = await createOwnDogs(
            ctx,
            [dogCreateInput.parse(dog)],
            idempotencyKey,
          );
          record(replay ? 'replayed' : 'created');
          return output({ id: result.ids[0], revision: 1 });
        }
        case 'update_dog': {
          const { idempotencyKey, ...change } = updateDog.parse(input);
          const { replay, result } = await updateOwnDog(
            ctx,
            change,
            idempotencyKey,
          );
          record(replay ? 'replayed' : 'updated');
          return output({ id: result.id, revision: change.revision + 1 });
        }
        case 'update_booking_draft': {
          const result = await saveExistingDraft(ctx, {
            kind: 'draft-patch',
            clientId: grant.clientId,
            input: draftUpdateInput.parse(input),
          });
          record(
            result.replay ? 'replayed' : 'updated',
            result.id,
            result.revision,
          );
          return output({
            id: result.id,
            revision: result.revision,
            url: url(result.id),
          });
        }
        case 'create_booking_draft': {
          const result = await saveNewBooking(ctx, {
            kind: 'draft',
            clientId: grant.clientId,
            input: draftInput.parse(input),
          });
          record(
            result.replay ? 'replayed' : 'created',
            result.id,
            result.revision,
          );
          return output({
            id: result.id,
            url: url(result.id),
          });
        }
      }
    } catch (error) {
      const code =
        error instanceof BoardingError
          ? error.code
          : error instanceof z.ZodError
            ? 'invalid'
            : 'unavailable';
      record(code);
      return output({ error: code }, true);
    }
  });
  return server;
}
