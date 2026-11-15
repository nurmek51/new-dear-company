import { describe, expect, it } from 'vitest';
import { jobPublication } from '@/entities/job/model/publication';
import { fromJob, toWriteInput } from '@/pages/recruiter-new-job/model/jobForm';
import type { Job } from '@/entities/job/model/types';

const now = Date.parse('2026-11-14T12:00:00Z');
describe('moderation and publication', () => {
  it.each([
    [null, null, 'draft'], ['2026-11-15T12:00:00Z', null, 'scheduled'],
    ['2026-11-01T12:00:00Z', '2026-11-13T12:00:00Z', 'expired'],
    ['2026-11-01T12:00:00Z', null, 'publication requested'],
  ])('keeps requested publication separate from approval', (published_at, date_validthrough, expected) => {
    expect(jobPublication({ published_at, date_validthrough }, now)).toBe(expected);
  });
  it('never copies owner moderation fields into writes', () => {
    const job = { title: 'HR', description_text: 'Role', moderation_status: 'approved', moderation_reason: 'private' } as Job;
    const input = toWriteInput(fromJob(job), { wasPublished: false });
    expect(input).not.toHaveProperty('moderation_status');
    expect(input).not.toHaveProperty('moderation_reason');
  });
});
