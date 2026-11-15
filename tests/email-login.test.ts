import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import * as authApi from '@/entities/user/api/authApi';
import type { ApiUser } from '@/entities/user/model/types';
import { requestEmailLoginOtp, verifyEmailLoginOtp } from '@/entities/user/api/authApi';
import { useAuth } from '@/entities/user/model/authStore';
import { clearTokens, loadTokens } from '@/shared/api/tokens';
import { ApiError, request } from '@/shared/api/http';

const response = (payload: unknown, status = 200, headers = new Headers()) => ({
  ok: status < 400, status, headers, text: async () => JSON.stringify(payload),
});
const credentials = { access: 'access', refresh: 'refresh', user: { pk: 'canonical', roles: ['b2c', 'b2b'] }, is_new_user: false };

beforeEach(async () => {
  await clearTokens();
  useAuth.setState({ status: 'signedOut', user: null, submitting: false, error: null });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('email login C1', () => {
  it('requests a challenge anonymously, trims without alias rewriting, and writes no tokens', async () => {
    const fetch = vi.fn().mockResolvedValue(response({ success: true, expires_in: 300, resend_after: 42 }));
    vi.stubGlobal('fetch', fetch);
    await requestEmailLoginOtp(' Person+search@Example.com ');
    expect(fetch.mock.calls[0][0]).toContain('/auth/email-otp-login/request/');
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ email: 'Person+search@Example.com' });
    expect(fetch.mock.calls[0][1].headers.Authorization).toBeUndefined();
    expect(await loadTokens()).toBeNull();
  });

  it('keeps leading zeroes and commits identity only through a successful active store flow', async () => {
    const fetch = vi.fn().mockResolvedValue(response(credentials));
    vi.stubGlobal('fetch', fetch);
    expect(await useAuth.getState().verifyEmailOtp('person@example.com', '000001', new AbortController().signal)).toBe(true);
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ email: 'person@example.com', otp: '000001' });
    expect(await loadTokens()).toEqual({ access: 'access', refresh: 'refresh' });
    expect(useAuth.getState().user?.pk).toBe('canonical');
    expect(useAuth.getState().user?.roles).toEqual(['b2c', 'b2b']);
  });

  it.each(['1', '12345', '1234567', 'abcdef', '12 345', '١٢٣٤٥٦'])('rejects non six-digit input %s before a request', async (otp) => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(async () => verifyEmailLoginOtp('person@example.com', otp)).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('an API verify wrapper alone never saves credentials', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(credentials)));
    await verifyEmailLoginOtp('person@example.com', '012345');
    expect(await loadTokens()).toBeNull();
  });

  it('ignores an abandoned verification even when transport ignores abort', async () => {
    let resolve!: (value: unknown) => void;
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => new Promise((r) => { resolve = r; })));
    const controller = new AbortController();
    const result = useAuth.getState().verifyEmailOtp('person@example.com', '000001', controller.signal);
    controller.abort();
    resolve(response(credentials));
    expect(await result).toBe(false);
    expect(await loadTokens()).toBeNull();
    expect(useAuth.getState().status).toBe('signedOut');
  });

  it('rejects a double submission and never authenticates a failed verification', async () => {
    let resolve!: (value: unknown) => void;
    const fetch = vi.fn().mockImplementation(() => new Promise((r) => { resolve = r; }));
    vi.stubGlobal('fetch', fetch);
    const first = useAuth.getState().verifyEmailOtp('person@example.com', '000001', new AbortController().signal);
    expect(await useAuth.getState().verifyEmailOtp('person@example.com', '000001', new AbortController().signal)).toBe(false);
    resolve(response({ code: 'invalid_otp', detail: 'Invalid code' }, 400));
    await expect(first).rejects.toMatchObject({ code: 'invalid_otp' });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(useAuth.getState().submitting).toBe(false);
    expect(await loadTokens()).toBeNull();
  });

  it('exposes standardized field errors and Retry-After without leaking a session', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ code: 'throttled', errors: [{ attr: 'email', detail: 'Wait' }] }, 429, new Headers({ 'Retry-After': '17' }))));
    await expect(request('/test', { anonymous: true })).rejects.toMatchObject({ code: 'throttled', retryAfter: 17, fieldErrors: [{ attr: 'email', detail: 'Wait' }] });
  });

  it('uses retry_after body seconds when the response header is absent', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ code: 'throttled', retry_after: 31 }, 429)));
    await expect(request('/test', { anonymous: true })).rejects.toMatchObject({ retryAfter: 31 });
  });

  it('does not accept a pre-aborted flow', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const controller = new AbortController(); controller.abort();
    expect(await useAuth.getState().verifyEmailOtp('person@example.com', '000001', controller.signal)).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('exposes an HTTP-date Retry-After', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-14T00:00:00Z'));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ code: 'throttled' }, 429,
      new Headers({ 'Retry-After': 'Sat, 14 Nov 2026 00:00:23 GMT' }))));
    await expect(request('/test', { anonymous: true })).rejects.toMatchObject({ retryAfter: 23 });
  });

  it('does not restore an obsolete user when an account refresh finishes after logout', async () => {
    let resolve!: (user: ApiUser) => void;
    vi.spyOn(authApi, 'fetchMe').mockImplementation(() => new Promise((r) => { resolve = r; }));
    useAuth.setState({ status: 'signedIn', user: credentials.user as ApiUser });
    const refresh = useAuth.getState().reloadUser();
    useAuth.setState({ status: 'signedOut', user: null });
    resolve(credentials.user as ApiUser);
    await refresh;
    expect(useAuth.getState().user).toBeNull();
    expect(useAuth.getState().status).toBe('signedOut');
  });

});
