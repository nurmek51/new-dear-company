export interface ApplicationJob { source: string; job_url: string | null }
export function applicationTarget(job: ApplicationJob): { kind: 'internal' } | { kind: 'external'; url: string } | { kind: 'unavailable' } {
  if (!job.source || job.source === 'internal') return { kind: 'internal' };
  try {
    const url = new URL(job.job_url ?? '');
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return { kind: 'unavailable' };
    return { kind: 'external', url: url.href };
  } catch { return { kind: 'unavailable' }; }
}
