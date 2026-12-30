import { z } from 'zod';

export const mcpHandoffPath = '/app/settings/connect';
export const mcpHandoffId = z.string().regex(/^[A-Za-z0-9_-]{32}$/);
export const mcpHandoffAction = z.strictObject({
  id: mcpHandoffId,
  action: z.enum(['claim', 'decline']),
});

const storageKey = 'hea.local-mcp-handoff';

export function rememberMcpHandoff(id: string) {
  if (mcpHandoffId.safeParse(id).success) {
    try {
      sessionStorage.setItem(storageKey, id);
    } catch {
      // The customer can reopen the original link after signing in.
    }
  }
}

export function rememberedMcpHandoff() {
  try {
    const result = mcpHandoffId.safeParse(sessionStorage.getItem(storageKey));
    return result.success ? result.data : '';
  } catch {
    return '';
  }
}

export function forgetMcpHandoff() {
  try {
    sessionStorage.removeItem(storageKey);
  } catch {
    // An unavailable store has nothing to clear.
  }
}
