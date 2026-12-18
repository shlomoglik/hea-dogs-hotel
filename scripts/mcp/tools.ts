import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { ICustomerContext } from '../../src/lib/api/endpoint';
import {
  draftInput,
  listOwnDogs,
  ownBookingStatus,
  saveNewBooking,
} from '../../src/lib/api/customerBookings';
import { BoardingError, keySchema } from '../../src/lib/boarding/model';
import type { IGrant } from './grants';

const booking = z.strictObject({ id: keySchema });
const empty = z.strictObject({});
const definitions = [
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
    name: 'create_booking_draft',
    description:
      'Save a draft for your dogs using your saved contact. Reuse the same idempotencyKey for retries. Review and submit, including any required agreement, in HEA.',
    scope: 'drafts:create',
    schema: draftInput,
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
    tools: allowed.map(({ name, description, schema }) => ({
      name,
      description,
      inputSchema: z.toJSONSchema(schema, {
        io: 'input',
      }) as Tool['inputSchema'],
      annotations: {
        readOnlyHint: name !== 'create_booking_draft',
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
