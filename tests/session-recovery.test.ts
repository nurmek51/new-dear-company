import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { request, setUnauthorizedHandler } from '@/shared/api/http';
import { clearTokens, loadTokens, saveTokens } from '@/shared/api/tokens';
const response = (status: number, body: unknown) => ({ status, ok: status < 400, text: async () => JSON.stringify(body), json: async () => body });
beforeEach(async () => { await saveTokens({ access: 'old', refresh: 'rotating' }); });
afterEach(() => { vi.unstubAllGlobals(); setUnauthorizedHandler(null); });
it.each([429, 500, 503, 403])('preserves credentials on refresh %s and permits recovery', async (status) => {
  const handler = vi.fn(); setUnauthorizedHandler(handler);
  const fetch = vi.fn().mockResolvedValueOnce(response(401, {})).mockResolvedValueOnce(response(status, {}));
  vi.stubGlobal('fetch', fetch);
  await expect(request('/protected')).rejects.toMatchObject({ status: 0 });
  expect((await loadTokens())?.refresh).toBe('rotating'); expect(handler).not.toHaveBeenCalled();
  fetch.mockResolvedValueOnce(response(401, {})).mockResolvedValueOnce(response(200, { access: 'new', refresh: 'next' })).mockResolvedValueOnce(response(200, { ok: true }));
  expect(await request('/protected')).toEqual({ ok: true });
});
it.each([{}, { access: 'new' }, { access: '', refresh: 'next' }])('does not overwrite credentials on malformed success %j', async (body) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response(401, {})).mockResolvedValueOnce(response(200, body)));
  await expect(request('/protected')).rejects.toMatchObject({ status: 0 });
  expect(await loadTokens()).toEqual({ access: 'old', refresh: 'rotating' });
});
it('does not resurrect credentials after logout while refresh is in flight', async () => {
  let resolve!: (value: unknown) => void;
  const fetch = vi.fn().mockResolvedValueOnce(response(401, {})).mockImplementationOnce(() => new Promise((r) => { resolve = r; }));
  vi.stubGlobal('fetch', fetch);
  const pending = request('/protected');
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  await clearTokens(); resolve(response(200, { access: 'late', refresh: 'late' }));
  await expect(pending).rejects.toMatchObject({ status: 0 }); expect(await loadTokens()).toBeNull();
});
it('preserves credentials on an offline refresh', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response(401, {})).mockRejectedValueOnce(new TypeError('offline')));
  await expect(request('/protected')).rejects.toMatchObject({ status: 0 });
  expect((await loadTokens())?.refresh).toBe('rotating');
});
it('coalesces parallel expired-access requests into a single rotation', async () => {
 let rotated = false;
 const fetch = vi.fn().mockImplementation(async (url: string) => {
  if (url.endsWith('/token/refresh/')) { rotated = true; return response(200, { access: 'new', refresh: 'next' }); }
  return rotated ? response(200, { ok: true }) : response(401, {});
 });
 vi.stubGlobal('fetch', fetch);
 await Promise.all([request('/one'), request('/two'), request('/three')]);
 expect(fetch.mock.calls.filter(([url]) => String(url).endsWith('/token/refresh/'))).toHaveLength(1);
});
it('times out refresh without discarding the session', async () => {
 vi.useFakeTimers();
 try {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response(401, {})).mockImplementationOnce((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
   init.signal?.addEventListener('abort', () => reject(new Error('timeout')));
  })));
  const pending = expect(request('/protected')).rejects.toMatchObject({ status: 0 });
  await vi.advanceTimersByTimeAsync(30001); await pending;
  expect((await loadTokens())?.refresh).toBe('rotating');
 } finally { vi.useRealTimers(); }
});
