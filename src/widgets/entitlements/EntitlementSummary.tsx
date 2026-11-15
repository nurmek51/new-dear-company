import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { subscriptionApi, useEntitlementRevision, type Entitlements } from '@/entities/subscription';
import { useAuth } from '@/entities/user';
import { ENTITLEMENTS_ENABLED, humanize } from '@/shared/api';
import { useT } from '@/shared/lib/useT';
import { useTheme } from '@/shared/theme';
import { Btn, Txt } from '@/shared/ui';

const enabled = ENTITLEMENTS_ENABLED;

/** Optional until C4 is deployed. An unavailable response never implies free/unlimited. */
export function EntitlementSummary({ context, featureCode }: { context: 'b2c' | 'b2b'; featureCode?: string }) {
  const tr = useT();
  const t = useTheme();
  const user = useAuth((s) => s.user);
  const revision = useEntitlementRevision((s) => s.revision);
  const [data, setData] = useState<Entitlements | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const refresh = useCallback(() => setRetry((n) => n + 1), []);
  useEffect(() => {
    let active = true;
    setData(null);
    setError(false);
    if (!enabled || !user) return;
    void subscriptionApi.getEntitlements(context).then((result) => {
      if (result.user_type !== context || !Array.isArray(result.features)) throw new Error('invalid entitlement context');
      if (active) setData(result);
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [context, user?.pk, user?.phone_verified, user?.subscription, revision, retry]);
  if (!enabled || !user) return null;
  const features = data?.features.filter((f) => !featureCode || f.code === featureCode) ?? [];
  return <View style={{ backgroundColor: t.card, padding: 16, borderRadius: 12, gap: 8 }}>
    <Txt size={13} weight="700">{tr(context === 'b2c' ? 'Candidate eligibility' : 'Employer eligibility')}</Txt>
    {!data && !error && <ActivityIndicator />}
    {error && <Txt size={12} color={t.mut}>{tr('We could not load your plan limits. Try again.')}</Txt>}
    {data?.phone_verification_required && !data.phone_verified && <Txt size={12}>{tr('verify your phone number before using this feature.')}</Txt>}
    {features.map((f) => <View key={f.code} style={{ gap: 3 }}>
      <Txt size={12}>{tr(humanize(f.code))}: {tr(!f.allowed ? 'Not included' : f.limit === null ? 'Unlimited' : 'Limited')}</Txt>
      {f.allowed && f.limit !== null && <Txt size={12}>{tr('Used')}: {f.used === null ? tr('Not tracked') : f.used} / {f.limit}</Txt>}
      {f.resets_at && <Txt size={12}>{tr('Resets')}: {new Date(f.resets_at).toLocaleString()}</Txt>}
    </View>)}
    {data && featureCode && !features.length && <Txt size={12}>{tr('We could not load your plan limits. Try again.')}</Txt>}
    <Btn label={tr('refresh')} variant="muted" size={12} onPress={refresh} />
  </View>;
}
