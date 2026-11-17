import { afterEach, expect, it, vi } from 'vitest';
import { searchJobs } from '@/entities/job/api/jobsApi';
import { publishedJobCount } from '@/entities/ats-report/api/atsReportApi';
import { EMPTY_FILTERS, toListParams } from '@/pages/recruiter-candidates/model/params';
import { salaryLabel } from '@/features/job-feed/model/format';
afterEach(() => vi.unstubAllGlobals());
it('maps the internal date threshold only at the jobs API boundary', async () => {
 const fetch = vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => '[]' }); vi.stubGlobal('fetch', fetch);
 await searchJobs({ q: 'HR', date_posted: '2026-11-17T00:00:00.000Z' });
 const url = new URL(fetch.mock.calls[0][0]); expect(url.searchParams.get('date_posted__gte')).toBe('2026-11-17T00:00:00.000Z'); expect(url.searchParams.has('date_posted')).toBe(false);
});
it('keeps zero experience and rejects a reversed range', () => {
 expect(toListParams('', { ...EMPTY_FILTERS, yearsMin: '0', yearsMax: '7' }, 1)).toMatchObject({ years_of_experience_gte: 0, years_of_experience_lte: 7 });
 expect(() => toListParams('', { ...EMPTY_FILTERS, yearsMin: '7', yearsMax: '2' }, 1)).toThrow();
});
it('preserves salary precision and period', () => {
 expect(salaryLabel({ currency: 'USD', min_value: 1499, max_value: 1501, unit_text: 'MONTH' })).toBe('$1.499k–$1.501k / month');
});
it('counts explicit publication across pages rather than owner count', async () => {
 vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => JSON.stringify({ count: 3, results: [{ is_published: true }], next: null, previous: '?page=1' }) }));
 expect(await publishedJobCount({ count: 3, results: [{ is_published: false }, { is_published: false }], next: '?page=2', previous: null } as never)).toBe(1);
 expect(await publishedJobCount({ count: 1, results: [{}], next: null, previous: null } as never)).toBeNull();
});
