import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, View } from 'react-native';
import { isFreePackage, offerCheckout, passComparison, salesOffers, subscriptionApi, subscriptionRestriction, invalidateEntitlements, cancelPendingPayment, resumePayment,
  type Payment, type SalesOffer, type SubscriptionPackage, type UserSubscription } from '@/entities/subscription';
import { isRecruiter, useAuth } from '@/entities/user';
import { ApiError, COMMERCIAL_OFFERS_ENABLED, WEB_ORIGIN, currencyLabel, humanize } from '@/shared/api';
import { checkoutReturnUrl } from '@/shared/lib/checkoutReturn';
import { useBreakpoint } from '@/shared/lib/responsive';
import { useT } from '@/shared/lib/useT';
import { accent, danger, useTheme } from '@/shared/theme';
import { Btn, Txt } from '@/shared/ui';
import { ScreenScrollView } from '@/shared/ui/ScreenScrollView';
import { offerCopy } from './offerCopy';

// Candidate Plus pricing is approved and exposed only when the server catalog enables it.
// Keep the rollout gate for employer offers until their plans are approved.
const commercialEnabled = (context: 'b2c' | 'b2b') => context === 'b2c' || COMMERCIAL_OFFERS_ENABLED;
const money = (amount: string | number, currency = 'USD') => `${currencyLabel(currency)}${Number(amount).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
const date = (value: string | null) => value ? new Date(value).toLocaleDateString() : '—';

/** Shared catalog and account UI; availability comes only from C3 server offers. */
export function SubscriptionPricing({ context }: { context: 'b2c' | 'b2b' }) {
  const tr = useT();
  const t = useTheme();
  const bp = useBreakpoint();
  const router = useRouter();
  const params = useLocalSearchParams<{ checkout?: string; offer?: string }>();
  const user = useAuth((s) => s.user);
  const signedIn = useAuth((s) => s.status === 'signedIn');
  const reloadUser = useAuth((s) => s.reloadUser);
  const [packages, setPackages] = useState<SubscriptionPackage[] | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [current, setCurrent] = useState<UserSubscription | null | undefined>();
  const [accountError, setAccountError] = useState<string | null>(null);
  const [payments, setPayments] = useState<Payment[] | null>(null);
  const [paymentsError, setPaymentsError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelConfirm, setCancelConfirm] = useState(false);
  const [paymentPage, setPaymentPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [paymentLoading, setPaymentLoading] = useState(false);
  const operation = useRef(false);
  const catalogVersion = useRef(0);
  const accountVersion = useRef(0);
  const paymentVersion = useRef(0);
  const path = context === 'b2c' ? '/plus' : '/recruiter/pricing';
  const message = useCallback((e: unknown) => {
    const restriction = subscriptionRestriction(e);
    if (restriction) return tr(restriction.message);
    return e instanceof ApiError ? e.isNetworkError ? tr('could not reach the server. check your connection and retry.') : e.message
      : e instanceof Error ? tr(e.message) : tr('could not load plans. check your connection and retry.');
  }, [tr]);

  const loadCatalog = useCallback(async () => {
    const version = ++catalogVersion.current;
    setCatalogError(null);
    setPackages(null);
    try {
      const rows = await subscriptionApi.listPackages(context);
      if (version === catalogVersion.current) setPackages(rows);
    } catch (e) {
      if (version === catalogVersion.current) { setCatalogError(message(e)); setPackages([]); }
    }
  }, [context, message]);

  const loadPayments = useCallback(async (page = 1) => {
    const version = ++paymentVersion.current;
    setPaymentsError(null);
    setPaymentLoading(true);
    try {
      const result = await subscriptionApi.listPayments(page);
      if (version !== paymentVersion.current) return;
      setPayments((previous) => page === 1 ? result.results : [...(previous ?? []), ...result.results]);
      setPaymentPage(page);
      setHasMore(!!result.next);
    } catch (e) {
      if (version === paymentVersion.current) setPaymentsError(message(e));
    } finally {
      if (version === paymentVersion.current) setPaymentLoading(false);
    }
  }, [message]);

  const loadAccount = useCallback(async () => {
    const version = ++accountVersion.current;
    setCurrent(undefined);
    setAccountError(null);
    setCancelConfirm(false);
    if (!signedIn) { setCurrent(null); setPayments(null); return; }
    await Promise.allSettled([
      subscriptionApi.getCurrent().then((value) => {
        if (version === accountVersion.current) setCurrent(value);
      }).catch((e) => {
        if (version === accountVersion.current) setAccountError(message(e));
      }),
      loadPayments(),
      reloadUser().then(() => invalidateEntitlements()),
    ]);
  }, [signedIn, user?.pk, loadPayments, message, reloadUser]);

  useEffect(() => {
    void loadCatalog();
    return () => { catalogVersion.current++; };
  }, [loadCatalog]);
  useEffect(() => {
    setPayments(null);
    setPaymentsError(null);
    setHasMore(false);
    void loadAccount();
    return () => { accountVersion.current++; paymentVersion.current++; };
  }, [loadAccount, params.checkout]);

  const rows = salesOffers(packages ?? [], context);
  const monthly = rows.find((r) => r.id === 'candidate_plus_monthly')?.offer;
  const paidCurrent = !!current?.is_active && !isFreePackage(current.package);
  const canPrepayPass = !!current?.is_active && current.package.code === 'candidate_plus'
    && !current.auto_renew && !!current.end_date && Date.parse(current.end_date) > Date.now();
  const pending = params.checkout === 'success';
  const pendingPurchase = payments?.find((payment) => payment.status === 'pending' && payment.payment_type === 'subscription');
  const checkoutLocked = signedIn && (payments === null || paymentLoading || !!pendingPurchase);

  const start = async (row: SalesOffer) => {
    if (!row.offer) {
      router.push((context === 'b2c' ? signedIn ? '/jobs' : '/sign-in?auth=register'
        : !signedIn ? '/sign-in?mode=recruiter&auth=register' : isRecruiter(user) ? '/recruiter/new-job' : '/recruiter/onboarding') as never);
      return;
    }
    const extendingPass = row.id === 'candidate_plus_pass' && canPrepayPass;
    if (!commercialEnabled(context) || !offerCopy[row.id].cta || (paidCurrent && !extendingPass) || checkoutLocked || pending || operation.current) return;
    if (!signedIn) {
      router.push(`/sign-in?${context === 'b2b' ? 'mode=recruiter&' : ''}offer=${row.id}` as never);
      return;
    }
    if (current === undefined || accountError || (current?.is_active && current.package.id === row.package.id && !extendingPass)) return;
    operation.current = true;
    setBusy(true);
    setError(null);
    try {
      const origin = Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : WEB_ORIGIN;
      const session = await subscriptionApi.createCheckout({ ...offerCheckout(row),
        success_url: checkoutReturnUrl(path, 'success', origin), cancel_url: checkoutReturnUrl(path, 'cancel', origin) });
      if (Platform.OS === 'web' && typeof window !== 'undefined') window.location.assign(session.payment_url);
      else await Linking.openURL(session.payment_url);
    } catch (e) { setError(message(e)); }
    finally { operation.current = false; setBusy(false); }
  };

  const resumePending = async () => {
    if (!pendingPurchase || operation.current) return;
    operation.current = true;
    setBusy(true);
    setError(null);
    try {
      const session = await resumePayment(pendingPurchase.id);
      if (Platform.OS === 'web' && typeof window !== 'undefined') window.location.assign(session.payment_url);
      else await Linking.openURL(session.payment_url);
    } catch (e) { setError(message(e)); await loadPayments(); }
    finally { operation.current = false; setBusy(false); }
  };

  const cancelPending = async () => {
    if (!pendingPurchase || operation.current) return;
    operation.current = true;
    setBusy(true);
    setError(null);
    try {
      await cancelPendingPayment(pendingPurchase.id);
      setNotice(tr('Pending checkout cancelled. You can now choose another plan.'));
      await loadPayments();
    } catch (e) { setError(message(e)); await loadPayments(); }
    finally { operation.current = false; setBusy(false); }
  };

  const cancel = async () => {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setError(null);
    try { await subscriptionApi.cancel(); setNotice(tr('auto-renewal cancelled.')); setCancelConfirm(false); await loadAccount(); }
    catch (e) { setError(message(e)); }
    finally { operation.current = false; setBusy(false); }
  };

  const panel = { backgroundColor: t.card, borderRadius: 20, padding: bp.isMobile ? 18 : 24, gap: 12 };
  return (
    <ScreenScrollView contentContainerStyle={{ paddingBottom: 48 }}>
      <View style={{ width: '100%', maxWidth: 1160, alignSelf: 'center', paddingHorizontal: bp.gutter, paddingTop: 36, gap: 20 }}>
        <Txt size={bp.isMobile ? 29 : 46} weight="700" accessibilityRole="header">{tr(context === 'b2c' ? 'Find your next role' : 'Plans for your next hire')}</Txt>
        <Txt size={14} color={t.mut}>{tr('Prices are charged in USD. AED amounts are approximate.')}</Txt>
        {pending && <View style={panel}>
          <Txt size={14} weight="600" accessibilityLiveRegion="polite">{tr('Checkout returned. Payment confirmation may still be pending. Your access follows the confirmed subscription below.')}</Txt>
          <Btn label={tr('Refresh payment status')} onPress={() => void loadAccount()} />
          <Btn label={tr('Dismiss')} variant="muted" onPress={() => router.replace(path as never)} />
        </View>}
        {params.checkout === 'cancel' && <Txt size={13}>{tr('Checkout cancelled. Refresh your payment history to check payment status.')}</Txt>}
        {pendingPurchase && <View style={{ ...panel, borderWidth: 2, borderColor: accent }}>
          <Txt size={17} weight="700">{tr('Finish or cancel your current payment')}</Txt>
          <Txt size={13} color={t.mut}>{tr('A payment is still in progress. To protect you from duplicate charges, choose one option below before starting another purchase.')}</Txt>
          <Txt size={14} weight="600">{pendingPurchase.package_name || tr('Subscription')} · {money(pendingPurchase.amount, pendingPurchase.currency)} · {tr(humanize(pendingPurchase.billing_cycle ?? ''))}</Txt>
          <Btn label={tr('Return to secure checkout')} disabled={busy} onPress={() => void resumePending()} />
          <Btn label={tr('Cancel this payment')} disabled={busy} variant="muted" onPress={() => void cancelPending()} />
        </View>}
        {packages === null && <ActivityIndicator accessibilityLabel={tr('loading plans…')} />}
        {catalogError && <View style={panel}><Txt color={danger}>{catalogError}</Txt><Btn label={tr('try again')} onPress={() => void loadCatalog()} /></View>}
        {packages !== null && !catalogError && rows.length === 0 && <Txt color={t.mut}>{tr('No published offers are available right now.')}</Txt>}
        {paidCurrent && !canPrepayPass && <Txt size={13} color={t.mut}>{tr('You have an active paid plan. Manage your current subscription below before choosing another offer.')}</Txt>}
        <View style={{ flexDirection: bp.isMobile ? 'column' : 'row', flexWrap: 'wrap', gap: 16 }}>
          {rows.map((row) => {
            const copy = offerCopy[row.id];
            const pass = row.id === 'candidate_plus_pass';
            const comparison = pass && monthly && row.offer ? passComparison(monthly, row.offer) : null;
            const isCurrent = !!current?.is_active && current.package.id === row.package.id
              && (!row.offer || current.billing_cycle === row.offer.billing_cycle)
              && !(row.id === 'candidate_plus_pass' && canPrepayPass);
            const prepayPass = row.id === 'candidate_plus_pass' && canPrepayPass;
            const disabled = !!row.offer && (!commercialEnabled(context) || !copy.cta || isCurrent || (paidCurrent && !prepayPass) || checkoutLocked || pending || busy || (signedIn && (current === undefined || !!accountError)));
            // AED comparisons apply only to the agreed USD totals, never to a changed server price.
            const agreed = { candidate_plus_monthly: 12, candidate_plus_pass: 27, employer_hiring_plus: 29, employer_hiring_team: 79 };
            const aed = row.offer && Number(row.offer.amount) === agreed[row.id as keyof typeof agreed] ? copy.aed : null;
            return <View key={row.id} style={{ ...panel, flex: bp.isMobile ? undefined : 1, minWidth: bp.isMobile ? undefined : 260,
              borderWidth: 2, borderColor: params.offer === row.id || isCurrent ? accent : t.chip }}>
              {copy.badge && <Txt size={12} weight="700">⭐ {tr(copy.badge)}</Txt>}
              <Txt size={20} weight="700">{tr(copy.title)}</Txt>
              {comparison && <Txt size={17} color={t.mut} style={{ textDecorationLine: 'line-through' }}>{money(comparison.comparison)}</Txt>}
              <Txt size={30} weight="700">{money(row.offer?.amount ?? 0)}
                <Txt size={13} color={t.mut}>{!row.offer ? context === 'b2c' ? ` ${tr('forever')}` : '' : pass ? '' : ` / ${tr('month')}`}</Txt>
              </Txt>
              {row.id === 'employer_hiring_team' && <Txt size={13}>{tr('for up to 5 people')}</Txt>}
              {aed && <Txt size={13} color={t.mut}>~{aed} AED</Txt>}
              {comparison && <Txt size={15} weight="700">{money(comparison.equivalentMonthly)} / {tr('month')} · {tr('Save 25%').replace('25', String(comparison.savingPercent))}</Txt>}
              {copy.subtitle && <Txt size={14} color={t.mut} style={{ fontStyle: 'italic' }}>{tr(copy.subtitle)}</Txt>}
              {commercialEnabled(context) ? copy.features.filter((feature) => !feature.startsWith('25%') || comparison).map((feature) => <Txt key={feature} size={14} lh={1.5}
                weight={feature.startsWith('Get referred') ? '700' : '400'}>{feature.startsWith('25%') && comparison ? tr('25% less than paying monthly').replace('25', String(comparison.savingPercent)) : tr(feature)}</Txt>)
                : row.package.package_features.filter((f) => f.is_included).map((f) => <Txt key={f.feature.code} size={14}>✓ {tr(f.feature.name)}</Txt>)}
              {!commercialEnabled(context) && <Txt size={12} color={t.mut}>{tr('Some offers are not available yet.')}</Txt>}
              {row.id === 'candidate_plus_monthly' && <Txt size={13}>{tr('Cancel anytime.')}</Txt>}
              {pass && <Txt size={13}>{tr('One payment. No automatic renewal.')}</Txt>}
              <View style={{ marginTop: 'auto' }}>
                <Btn label={busy ? tr('opening checkout…') : isCurrent && row.offer ? tr('your current plan') : row.offer && (!commercialEnabled(context) || !copy.cta) ? tr('Not available yet') : tr(copy.cta!)}
                  disabled={disabled} onPress={() => void start(row)} />
              </View>
            </View>;
          })}
        </View>
        {notice && <Txt color={t.green} accessibilityLiveRegion="polite">{notice}</Txt>}
        {error && <Txt color={danger} accessibilityLiveRegion="polite">{error}</Txt>}
        {signedIn && <View style={panel}>
          <Txt size={18} weight="700">{tr('your subscription')}</Txt>
          {current === undefined && !accountError && <ActivityIndicator />}
          {accountError && <><Txt color={danger}>{accountError}</Txt><Btn label={tr('try again')} onPress={() => void loadAccount()} /></>}
          {current === null && <Txt>{tr('No active subscription.')}</Txt>}
          {current && <>
            <Txt weight="700">{current.package.name} · {tr(humanize(current.billing_cycle))}</Txt>
            <Txt>{tr('status')}: {tr(humanize(current.status))}</Txt>
            <Txt>{tr('access until')}: {date(current.end_date)}</Txt>
            {current.available_credits !== null && <Txt>{tr('credits')}: {current.available_credits}</Txt>}
            {current.is_active && current.auto_renew && <>
              {cancelConfirm && <Txt>{tr('turn off auto-renew?')} {tr('you keep')} {current.package.name} {tr('until')} {date(current.end_date)}.</Txt>}
              <Btn label={tr(cancelConfirm ? 'yes, stop renewing' : 'cancel auto-renewal?')} disabled={busy}
                variant="muted" onPress={() => cancelConfirm ? void cancel() : setCancelConfirm(true)} />
              {cancelConfirm && <Btn label={tr('keep my plan')} disabled={busy} variant="muted" onPress={() => setCancelConfirm(false)} />}
            </>}
          </>}
        </View>}
        {signedIn && <View style={panel}>
          <Txt size={18} weight="700">{tr('payment history')}</Txt>
          {paymentLoading && <ActivityIndicator />}
          {paymentsError && <><Txt color={danger}>{paymentsError}</Txt><Btn label={tr('try again')} disabled={paymentLoading} onPress={() => void loadPayments()} /></>}
          {!paymentsError && payments?.length === 0 && <Txt color={t.mut}>{tr('no payments yet')}</Txt>}
          {payments?.map((p) => <View key={p.id} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            <Txt>{date(p.created_at)}</Txt><Txt weight="700">{money(p.amount, p.currency)}</Txt>
            <Txt>{tr(humanize(p.status))} · {tr(humanize(p.billing_cycle ?? p.payment_type ?? ''))}</Txt>
          </View>)}
          {hasMore && <Btn label={tr('load more')} disabled={paymentLoading} onPress={() => void loadPayments(paymentPage + 1)} />}
        </View>}
      </View>
    </ScreenScrollView>
  );
}
