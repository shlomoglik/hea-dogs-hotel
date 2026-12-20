import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { BoardingError, errorCodes, type IErrorCode } from './model';

export function failure(error: unknown): IErrorCode {
  return error instanceof BoardingError ? error.code : 'unavailable';
}

export async function api<T>(
  user: User,
  path: string,
  method: 'GET' | 'POST' | 'PATCH' = 'GET',
  body?: unknown,
  idempotencyKey?: string,
): Promise<T> {
  const token = await user.getIdToken();
  const response = await fetch('/api/' + path, {
    method,
    cache: 'no-store',
    credentials: 'omit',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok)
    throw new BoardingError(
      errorCodes.includes(data.error) ? data.error : 'unavailable',
      response.status,
    );
  return data;
}

type IResource<T> = { data?: T; error?: IErrorCode; path: string };
export function useResource<T>(
  user: User,
  path: string,
  fetcher: (user: User, path: string) => Promise<T> = api<T>,
) {
  const [state, setState] = useState<IResource<T>>({ path });
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    const seq = ++generation.current;
    try {
      const data = await fetcher(user, path);
      if (generation.current === seq) setState({ path, data });
    } catch (e) {
      if (generation.current === seq) setState({ path, error: failure(e) });
    }
  }, [path, user, fetcher]);
  useEffect(() => {
    // Defer the initial request so React Strict Mode can dispose a superseded subscription.
    let active = true;
    queueMicrotask(() => {
      if (active) void refresh();
    });
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      window.removeEventListener('focus', refresh);
    };
  }, [refresh]);
  return { ...(state.path === path ? state : { path }), refresh };
}

type IPage<T> = { items: T[]; next: Record<string, string> | null };
async function pages<T>(user: User, path: string): Promise<T[]> {
  const records: T[] = [];
  let url = path;
  while (url) {
    const page: IPage<T> = await api<IPage<T>>(user, url);
    records.push(...page.items);
    url = page.next ? path + '?' + new URLSearchParams(page.next) : '';
  }
  return records;
}
export function usePages<T>(user: User, path: string) {
  return useResource<T[]>(user, path, pages<T>);
}
