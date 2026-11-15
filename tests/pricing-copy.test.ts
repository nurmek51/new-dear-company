import { describe, expect, it } from 'vitest';
import { offerCopy } from '@/widgets/subscription-pricing/offerCopy';
import dict from '@/shared/i18n/dict.json';

describe('approved commercial copy', () => {
  it('retains all six presentations and leaves the unspecified Monthly CTA unresolved', () => {
    expect(Object.keys(offerCopy)).toHaveLength(6);
    expect(offerCopy.candidate_plus_monthly.cta).toBeUndefined();
    expect(offerCopy.candidate_plus_pass.cta).toBe('Get the 3-Month Pass');
    expect(offerCopy.candidate_free.subtitle).toBe('Start your search today, no card needed');
  });
  it('provides every advertised benefit/name/CTA in the existing four translation languages', () => {
    const strings = Object.values(offerCopy).flatMap((copy) => [copy.title, copy.subtitle, copy.cta, copy.badge, ...copy.features]).filter((s): s is string => !!s);
    const dictionary = dict as Record<string, Record<string, string>>;
    for (const text of strings) {
      for (const lang of ['ru', 'es', 'ar', 'kk']) expect(dictionary[text.toLowerCase()]?.[lang], `${lang}: ${text}`).toBeTruthy();
    }
  });
});
