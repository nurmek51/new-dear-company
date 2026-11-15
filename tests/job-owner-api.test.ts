import { afterEach, describe, expect, it, vi } from 'vitest';
import { getJob, getOwnedJob, createJob, updateJob } from '@/entities/job/api/jobsApi';
import { fromJob, toWriteInput, validateJobForm, emptyJobForm } from '@/pages/recruiter-new-job/model/jobForm';
import { jobPublication } from '@/entities/job/model/publication';

const raw = {
  id: 'job-1', title: 'HR', description_text: 'Role', is_active: false, is_published: false,
  published_at: null, date_validthrough: null, moderation_status: null,
  employment_type: { value: 'part_time', label: 'Part time' },
  work_format: { value: 'hybrid', label: 'Hybrid' },
  grade: { value: 'senior', label: 'Senior' }, english_level: { value: 'C1', label: 'Advanced' },
  vacancy_languages: { value: 'EN', label: 'English' },
};
const response = (value: unknown, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(value) });
afterEach(() => vi.unstubAllGlobals());

describe('real backend job response contract', () => {
  it('uses private owner detail for a hidden draft and retains enum values when editing', async () => {
    const fetch = vi.fn().mockResolvedValue(response(raw)); vi.stubGlobal('fetch', fetch);
    const owned = await getOwnedJob('job-1');
    expect(fetch.mock.calls[0][0]).toContain('/api/v1/jobs/owned/job-1/');
    expect(fromJob(owned!)).toMatchObject({ employment_type: 'part_time', work_format: 'hybrid', grade: 'senior', english_level: 'C1', publish: false });
    expect(jobPublication(owned!)).toBe('draft');
    expect(toWriteInput(fromJob(owned!), { wasPublished: false })).toMatchObject({ is_active: false, published_at: null });
  });

  it('keeps public detail separate and normalizes create/update responses too', async () => {
    const fetch = vi.fn().mockResolvedValue(response(raw)); vi.stubGlobal('fetch', fetch);
    expect((await getJob('job-1'))?.employment_type).toBe('part_time');
    expect(fetch.mock.calls[0][0]).not.toContain('/owned/');
    const input = toWriteInput(fromJob((await getOwnedJob('job-1'))!), { wasPublished: false });
    expect((await createJob(input)).work_format).toBe('hybrid');
    expect((await updateJob('job-1', input)).grade).toBe('senior');
  });

  it('treats owner permission errors as errors, without falling back to public detail', async () => {
    const fetch = vi.fn().mockResolvedValue(response({ detail: 'Forbidden' }, 403)); vi.stubGlobal('fetch', fetch);
    await expect(getOwnedJob('job-1')).rejects.toMatchObject({ status: 403 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('uses current server publication and moderation instead of guessing from null dates', () => {
    expect(jobPublication({ ...raw, is_active: true, is_published: true })).toBe('live');
    expect(jobPublication({ ...raw, is_published: true, moderation_status: 'review' })).toBe('review');
    expect(jobPublication({ ...raw, is_published: true, moderation_status: 'rejected' })).toBe('rejected');
  });

  it('rejects calendar dates that JavaScript otherwise normalizes into another month', () => {
    const form = { ...emptyJobForm(), title: 'HR', description_text: 'Role', date_validthrough: '2099-02-31' };
    expect(validateJobForm(form).date_validthrough).toBe('use YYYY-MM-DD');
  });
});
