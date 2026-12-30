import { z } from 'zod';
import { keySchema } from './model';

export const localMcpClient = 'hea-loopback-test';
export const mcpScopes = [
  'bookings:read',
  'bookings:discover',
  'handoffs:read',
  'dogs:read',
  'dogs:profile:read',
  'drafts:create',
  'drafts:update',
  'dogs:create',
  'dogs:update',
] as const;

export const mcpScopeSelection = z
  .array(z.enum(mcpScopes))
  .min(1)
  .max(mcpScopes.length)
  .refine((values) => new Set(values).size === values.length);

export const mcpConnectionChange = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('allow'),
    id: keySchema,
    scopes: mcpScopeSelection,
    consent: z.literal(true),
  }),
  z.strictObject({ action: z.literal('revoke'), id: keySchema }),
]);

export type McpScope = (typeof mcpScopes)[number];
export type McpConnection = {
  id: string;
  client: typeof localMcpClient;
  scopes: McpScope[];
  expires: number;
  state: 'pending' | 'active' | 'revoked' | 'expired';
};
