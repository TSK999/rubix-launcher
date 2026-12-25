import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ session: null as any, emit: null as any, fail: false }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  auth: {
    onAuthStateChange: (fn: any) => { h.emit = fn; return { data: { subscription: { unsubscribe() {} } } }; },
    getSession: () => h.fail ? Promise.reject(Error('offline')) : Promise.resolve({ data: { session: h.session } }),
  },
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }) }),
} }));
import { RequireRubixAuth } from '@/components/RequireRubixAuth';

const LIBRARY = 'rubix-launcher-games';
const saved = JSON.stringify([{ id: 'g1', title: 'Saved game' }]);
async function mount() {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const el = document.createElement('div'); document.body.append(el);
  const root = createRoot(el);
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: ['/'] },
    createElement(Routes, null,
      createElement(Route, { path: '/login', element: createElement('p', null, 'LOGIN') }),
      createElement(Route, { path: '/', element: createElement(RequireRubixAuth, null, createElement('p', null, 'LIBRARY')) })))));
  return { el, done: () => { act(() => root.unmount()); el.remove(); } };
}
beforeEach(() => { h.session = null; h.fail = false; localStorage.setItem(LIBRARY, saved); });

it('requires login when no session is stored, and keeps the local library', async () => {
  const view = await mount();
  expect(view.el.textContent).toBe('LOGIN');
  expect(localStorage.getItem(LIBRARY)).toBe(saved);
  view.done();
});
it('requires login when the session cannot be read, and keeps the local library', async () => {
  h.fail = true;
  const view = await mount();
  expect(view.el.textContent).toBe('LOGIN');
  expect(localStorage.getItem(LIBRARY)).toBe(saved);
  view.done();
});
it('restores a stored session, then returns to login when it is revoked or refresh fails', async () => {
  h.session = { user: { id: '11111111-1111-4111-8111-111111111111' } };
  const view = await mount();
  expect(view.el.textContent).toBe('LIBRARY');
  await act(async () => { h.emit('SIGNED_OUT', null); await Promise.resolve(); });
  expect(view.el.textContent).toBe('LOGIN');
  expect(localStorage.getItem(LIBRARY)).toBe(saved);
  view.done();
});
