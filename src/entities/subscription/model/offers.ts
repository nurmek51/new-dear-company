import { priceNumber } from './types';
import type { SubscriptionOffer, SubscriptionPackage } from './types';

export type SalesOfferId = 'candidate_free' | 'candidate_plus_monthly' | 'candidate_plus_pass'
  | 'employer_starter' | 'employer_hiring_plus' | 'employer_hiring_team';

export interface SalesOffer {
  id: SalesOfferId;
  package: SubscriptionPackage;
  offer: SubscriptionOffer | null;
}

/** Exact code/cycle/semantics only. Legacy calculated prices never become offers. */
export function salesOffers(packages: SubscriptionPackage[], context: 'b2c' | 'b2b'): SalesOffer[] {
  const result: SalesOffer[] = [];
  const codes = context === 'b2c' ? ['candidate_free', 'candidate_plus']
    : ['employer_starter', 'employer_hiring_plus', 'employer_hiring_team'];
  for (const code of codes) {
    const matches = packages.filter((p) => p.code === code && p.user_type === context && p.currency === 'USD');
    if (matches.length !== 1) continue;
    const p = matches[0];
    if (!Array.isArray(p.offers)) continue;
    if (code === 'candidate_free' || code === 'employer_starter') {
      if (p.offers.length === 0 && priceNumber(p.base_price) === 0) result.push({ id: code, package: p, offer: null });
      continue;
    }
    const add = (id: SalesOfferId, cycle: 'monthly' | 'quarterly', purchase: 'recurring' | 'one_time', months: 1 | 3) => {
      const offers = p.offers!.filter((o) => o.billing_cycle === cycle && o.purchase_type === purchase
        && o.duration_months === months && typeof o.amount === 'string' && /^\d+(\.\d{1,2})?$/.test(o.amount) && Number(o.amount) > 0);
      if (offers.length === 1) result.push({ id, package: p, offer: offers[0] });
    };
    if (code === 'candidate_plus') {
      add('candidate_plus_monthly', 'monthly', 'recurring', 1);
      add('candidate_plus_pass', 'quarterly', 'one_time', 3);
    } else add(code as SalesOfferId, 'monthly', 'recurring', 1);
  }
  return result;
}

export function passComparison(monthly: SubscriptionOffer, pass: SubscriptionOffer) {
  const comparison = Number(monthly.amount) * pass.duration_months;
  const total = Number(pass.amount);
  return { comparison, total, equivalentMonthly: total / pass.duration_months,
    savingPercent: comparison > 0 ? Math.round((1 - total / comparison) * 100) : 0 };
}

export function offerCheckout(row: SalesOffer) {
  if (!row.offer) throw new Error('free offers do not use checkout');
  return { package_id: row.package.id, billing_cycle: row.offer.billing_cycle,
    auto_renew: row.offer.purchase_type === 'recurring' };
}
