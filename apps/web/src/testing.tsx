import type { Me, Role } from '@kitnidoor/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, vi } from 'vitest';
import { App } from './App.tsx';
import { I18nProvider } from './i18n/index.tsx';

/** Stands in for the browser's WebSocket. A test sends messages through the newest one. */
export class FakeSocket extends EventTarget {
  static readonly OPEN = 1;
  static all: FakeSocket[] = [];
  readyState = 0;
  constructor() {
    super();
    FakeSocket.all.push(this);
  }
  receive(state: unknown) {
    this.readyState = 1;
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(state) }));
  }
  close() {
    this.readyState = 3;
    this.dispatchEvent(new Event('close'));
  }
}
beforeEach(() => {
  FakeSocket.all = [];
  vi.stubGlobal('WebSocket', FakeSocket);
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

type Answer = { status?: number; body?: unknown };
type Answers = Record<string, Answer | ((body: unknown) => Answer)>;

/** Opens the whole app at an address. Requests get the given answers, listed as "GET /api/...". */
export function openApp(address: string, answers: Answers) {
  const calls: { name: string; body: unknown }[] = [];
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const name = `${init.method ?? 'GET'} ${url}`;
    const body: unknown = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ name, body });
    const given = answers[name];
    if (!given) return Promise.reject(new Error(`The test has no answer for ${name}`));
    const { status = 200, body: answer } = typeof given === 'function' ? given(body) : given;
    return Promise.resolve(
      status === 204 ? new Response(null, { status }) : Response.json(answer, { status }),
    );
  });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <I18nProvider>
        <MemoryRouter initialEntries={[address]}>
          <App />
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>,
  );
  return calls;
}

export const visitor: Me = { user: null, orgs: [] };
export const signedIn = (role: Role, kind: 'school' | 'other' = 'other'): Me => ({
  user: { id: 'c2a4d9e8-52a5-4c0a-8e65-0d2f3f1b7a22', name: 'Asha', email: 'asha@example.test' },
  orgs: [{ slug: 'campus', name: 'Test Campus', kind, visibility: 'private', role }],
});
export const apiError = (status: number, code: string, fields?: Record<string, string>) => ({
  status,
  body: { error: { code, message: `Server message for ${code}`, ...(fields && { fields }) } },
});
