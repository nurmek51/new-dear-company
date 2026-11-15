import type { Job } from './types';

/** Submission/moderation is distinct from the requested publication dates. */
export function jobPublication(job: Partial<Pick<Job, 'published_at' | 'date_validthrough' | 'moderation_status' | 'is_active' | 'is_published'>>, now = Date.now()) {
  if (job.moderation_status && job.moderation_status !== 'approved') return job.moderation_status;
  if (job.is_active === false) return job.published_at ? 'inactive' : 'draft';
  if (job.date_validthrough && Date.parse(job.date_validthrough) <= now) return 'expired';
  if (job.published_at && Date.parse(job.published_at) > now) return 'scheduled';
  if (job.is_published === true) return 'live';
  if (!job.published_at) return 'draft';
  return 'publication requested';
}
