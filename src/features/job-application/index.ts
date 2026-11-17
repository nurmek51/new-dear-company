import { useRef, useState } from 'react';
import { Linking } from 'react-native';
import { applicationTarget } from '@/entities/job';
import { useT } from '@/shared/lib/useT';

/** Opening a source never creates an ATS record or asserts delivery. */
export function useJobApplication() {
  const tr = useT();
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const apply = async (job: { source: string; job_url: string | null }, internal: () => void) => {
    if (locked.current) return;
    setError(null);
    const target = applicationTarget(job);
    if (target.kind === 'internal') { internal(); return; }
    if (target.kind === 'unavailable') { setError(tr('the source link is unavailable. please try again later.')); return; }
    locked.current = true; setBusy(true);
    try { await Linking.openURL(target.url); }
    catch { setError(tr('could not open the source. please try again.')); }
    finally { locked.current = false; setBusy(false); }
  };
  return { apply, busy, error };
}
