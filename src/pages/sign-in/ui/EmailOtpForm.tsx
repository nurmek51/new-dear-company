import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { authApi, useAuth } from '@/entities/user';
import { ApiError } from '@/shared/api';
import { useT } from '@/shared/lib/useT';
import { useTheme } from '@/shared/theme';
import { Txt } from '@/shared/ui';
import { AuthCta, AuthField, ErrorLine, OutlineBtn } from './AuthBits';

/** A new destination or unmount abandons the challenge and any in-flight verification. */
export function EmailOtpForm({ email, onEmailChange, onSignedIn }: {
  email: string; onEmailChange: (email: string) => void; onSignedIn: () => void;
}) {
  const tr = useT();
  const t = useTheme();
  const [destination, setDestination] = useState<string | null>(null);
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendAt, setResendAt] = useState(0);
  const [throttledUntil, setThrottledUntil] = useState(0);
  const [expiresAt, setExpiresAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const operation = useRef<AbortController | null>(null);
  const locked = useRef(false);
  const verify = useAuth((s) => s.verifyEmailOtp);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => { clearInterval(timer); operation.current?.abort(); };
  }, []);

  const abandon = () => {
    operation.current?.abort();
    locked.current = false;
    setBusy(false);
    setDestination(null);
    setOtp('');
    setError(null);
    // Retain a server cooldown when editing the destination; editing is no bypass.
  };

  const run = async (checking: boolean) => {
    if (Date.now() < throttledUntil || locked.current || (!checking && Date.now() < resendAt)) return;
    const controller = new AbortController();
    operation.current = controller;
    locked.current = true;
    setBusy(true);
    setError(null);
    try {
      if (checking) {
        const ok = await verify(destination!, otp, controller.signal);
        if (ok && !controller.signal.aborted) onSignedIn();
      } else {
        const result = await authApi.requestEmailLoginOtp(email, controller.signal);
        if (controller.signal.aborted) return;
        if (!result.success || !Number.isFinite(result.expires_in) || !Number.isFinite(result.resend_after)) {
          throw new Error('invalid challenge response');
        }
        const received = Date.now();
        setNow(received);
        setDestination(email.trim());
        setOtp('');
        setExpiresAt(received + Math.max(0, result.expires_in) * 1000);
        setResendAt(received + Math.max(0, result.resend_after) * 1000);
      }
    } catch (e) {
      if (controller.signal.aborted) return;
      if (e instanceof ApiError && e.status === 429 && e.retryAfter !== null) {
        setResendAt(Date.now() + e.retryAfter * 1000);
        setThrottledUntil(Date.now() + e.retryAfter * 1000);
      }
      setError(e instanceof ApiError && e.code === 'invalid_otp' ? tr('the code is invalid or expired. request a new code.')
        : e instanceof ApiError && e.status === 429 ? tr('too many attempts. please wait before trying again.')
        : e instanceof ApiError && e.status === 400 ? e.message
        : tr('could not complete sign-in. please try again.'));
    } finally {
      if (operation.current === controller) { locked.current = false; setBusy(false); }
    }
  };

  const remaining = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const expired = destination !== null && now >= expiresAt;
  return (
    <View style={{ gap: 10 }}>
      {destination ? (
        <>
          <Txt size={13} color={t.mut} accessibilityLiveRegion="polite">
            {tr('if an eligible account exists, a code will be sent to its email.')} {destination}
          </Txt>
          <AuthField value={otp} onChangeText={(value) => setOtp(value.replace(/\s/g, ''))}
            placeholder={tr('six-digit code')} inputMode="numeric" autoComplete="one-time-code" maxLength={16}
            onSubmitEditing={() => { if (/^\d{6}$/.test(otp) && !expired) void run(true); }} />
          {expired && <Txt size={12} color={t.mut}>{tr('the code has expired. request a new code.')}</Txt>}
          <ErrorLine text={error} />
          <AuthCta label={busy ? tr('signing in…') : tr('verify and sign in')} enabled={/^\d{6}$/.test(otp) && !expired && now >= throttledUntil}
            busy={busy} onPress={() => void run(true)} />
          <OutlineBtn label={remaining ? `${tr('resend code in')} ${remaining} ${tr('seconds')}` : tr('resend code')}
            disabled={busy || remaining > 0} onPress={() => void run(false)} />
          <OutlineBtn label={tr('edit email')} onPress={abandon} />
          <OutlineBtn label={tr('← back to sign in')} onPress={abandon} />
        </>
      ) : (
        <>
          <AuthField value={email} onChangeText={(value) => { abandon(); onEmailChange(value); }}
            placeholder={tr('email')} inputMode="email" autoComplete="email"
            onSubmitEditing={() => { if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) void run(false); }} />
          <ErrorLine text={error} />
          <AuthCta label={busy ? tr('sending…') : tr('send sign-in code')}
            enabled={/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) && remaining === 0}
            busy={busy} onPress={() => void run(false)} />
          {remaining > 0 && <Txt size={12} color={t.mut}>{tr('resend code in')} {remaining} {tr('seconds')}</Txt>}
        </>
      )}
    </View>
  );
}
