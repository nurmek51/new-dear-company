import { afterEach, describe, expect, it, vi } from 'vitest';
import { salesOffers, offerCheckout, passComparison } from '@/entities/subscription/model/offers';
import { subscriptionRestriction } from '@/entities/subscription/model/restrictions';
import { getCurrent, getEntitlements } from '@/entities/subscription/api/subscriptionApi';
import type { SubscriptionPackage } from '@/entities/subscription/model/types';
import { checkoutReturnUrl } from '@/shared/lib/checkoutReturn';
import { ApiError, setUnauthorizedHandler } from '@/shared/api/http';

const monthly = { billing_cycle: 'monthly', amount: '12.00', purchase_type: 'recurring', duration_months: 1 } as const;
const pass = { billing_cycle: 'quarterly', amount: '27.00', purchase_type: 'one_time', duration_months: 3 } as const;
const pkg = (code = 'candidate_plus', offers = [monthly, pass] as unknown[], context = 'b2c') => ({
  id: 7, code, currency: 'USD', user_type: context, offers, monthly_price: 12, annually_price: 99, base_price: code === 'candidate_free' || code === 'employer_starter' ? 0 : 12,
} as SubscriptionPackage);
const response = (payload: unknown, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(payload) });
afterEach(() => { vi.unstubAllGlobals(); setUnauthorizedHandler(null); });

describe('C3 authoritative commercial offers', () => {
  it('selects by code and exact semantics, independent of catalog order', () => {
    const rows = salesOffers([pkg('other'), pkg('candidate_free', []), pkg()], 'b2c');
    expect(rows.map((r) => r.id)).toEqual(['candidate_free', 'candidate_plus_monthly', 'candidate_plus_pass']);
    expect(offerCheckout(rows[1])).toEqual({ package_id: 7, billing_cycle: 'monthly', auto_renew: true });
    expect(offerCheckout(rows[2])).toEqual({ package_id: 7, billing_cycle: 'quarterly', auto_renew: false });
    expect(() => offerCheckout(rows[0])).toThrow('free');
  });
  it('selects all three employer codes in the employer context', () => {
    const rows = salesOffers(['employer_hiring_team', 'employer_starter', 'employer_hiring_plus'].map((code) => pkg(code, code === 'employer_starter' ? [] : [monthly], 'b2b')), 'b2b');
    expect(rows.map((r) => r.id)).toEqual(['employer_starter', 'employer_hiring_plus', 'employer_hiring_team']);
    expect(salesOffers([pkg()], 'b2b')).toEqual([]);
  });
  it.each([
    undefined, [], [{ ...pass, purchase_type: 'recurring' }], [{ ...pass, duration_months: 1 }],
    [{ ...pass, amount: '' }], [{ ...pass, amount: '-27' }], [{ ...pass, amount: 'NaN' }],
    [{ ...pass, amount: 27 }], [{ ...pass, amount: '2.7e1' }], [{ ...pass, billing_cycle: 'annually' }],
  ])('does not infer a purchasable pass from incompatible offers %j', (offers) => {
    expect(salesOffers([{ ...pkg(), offers } as SubscriptionPackage], 'b2c').find((r) => r.id === 'candidate_plus_pass')).toBeUndefined();
  });
  it('fails closed for missing currency, duplicate codes, or duplicate offers', () => {
    expect(salesOffers([{ ...pkg(), currency: undefined }], 'b2c')).toEqual([]);
    expect(salesOffers([pkg(), pkg()], 'b2c')).toEqual([]);
    expect(salesOffers([pkg('candidate_plus', [pass, pass])], 'b2c')).toEqual([]);
  });
  it('derives pass comparison without a global quarterly discount', () => {
    expect(passComparison(monthly, pass)).toEqual({ comparison: 36, total: 27, equivalentMonthly: 9, savingPercent: 25 });
  });
  it('returns null for documented absence only', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ detail: 'absent' }, 404)));
    expect(await getCurrent()).toBeNull();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ detail: 'unavailable' }, 503)));
    await expect(getCurrent()).rejects.toMatchObject({ status: 503 });
  });
});

describe('checkout HTTP(S) return URLs', () => {
  it.each(['/plus', '/recruiter/pricing'] as const)('shares a configured origin for %s', (path) => {
    expect(checkoutReturnUrl(path, 'success', 'https://dear.example/')).toBe(`https://dear.example${path}?checkout=success`);
  });
  it.each([undefined, '', 'exp://127.0.0.1', 'javascript:alert(1)', 'https://example.com/other', 'https://user:pass@example.com', 'https://example.com?next=x'])('rejects invalid origin %s before checkout', (origin) => {
    expect(() => checkoutReturnUrl('/plus', 'cancel', origin)).toThrow('configure');
  });
});

describe('C4 authoritative restrictions', () => {
  it.each(['phone_verification_required', 'feature_not_included', 'usage_limit_exceeded', 'capacity_limit_exceeded', 'subscription_context_conflict'])('recognizes %s by code and preserves session', async (code) => {
    const handler = vi.fn(); setUnauthorizedHandler(handler);
    const error = new ApiError(403, 'Localized detail', { code, feature_code: 'job_application', usage_count: 15, usage_limit: 15, resets_at: null });
    expect(subscriptionRestriction(error)).toMatchObject({ code, used: 15, limit: 15, resetsAt: null });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(error.payload, 403)));
    await expect(getEntitlements('b2c')).rejects.toMatchObject({ status: 403 });
    expect(handler).not.toHaveBeenCalled();
  });
  it('does not interpret unrelated or network failures as entitlements', () => {
    expect(subscriptionRestriction(new ApiError(500, 'oops', { code: 'usage_limit_exceeded' }))).toBeNull();
    expect(subscriptionRestriction(new ApiError(403, 'oops', { code: 'unknown' }))).toBeNull();
  });
  it('sends only the requested context and keeps null/unlimited/untracked values', async () => {
    const data = { user_type: 'b2b', package_code: null, features: [{ code: 'candidate_contact', allowed: true, limit: null, used: null, resets_at: null }] };
    const fetch = vi.fn().mockResolvedValue(response(data)); vi.stubGlobal('fetch', fetch);
    expect(await getEntitlements('b2b')).toEqual(data);
    expect(fetch.mock.calls[0][0]).toContain('/entitlements/?user_type=b2b');
  });
});

describe('published free offer validation', () => {
  it.each(['', null, undefined, '12.00'])('does not invent a free amount from %s', (base_price) => {
    expect(salesOffers([{ ...pkg('candidate_free', []), base_price } as SubscriptionPackage], 'b2c')).toEqual([]);
  });
});
