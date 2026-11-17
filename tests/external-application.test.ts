import { describe, expect, it } from 'vitest';
import { applicationTarget } from '@/entities/job/model/applicationTarget';

describe('approved external application policy', () => {
  it('keeps internal application on the ATS path even when a reference URL exists', () => {
    expect(applicationTarget({ source: 'internal', job_url: 'https://company.example/careers' })).toEqual({ kind: 'internal' });
  });
  it.each(['telegram', 'linkedin', 'website'])('sends %s applications to a validated source', (source) => {
    expect(applicationTarget({ source, job_url: 'https://company.example/job/1?ref=board' })).toEqual({ kind: 'external', url: 'https://company.example/job/1?ref=board' });
  });
  it.each([null, '', 'not-a-url', '/job/1', 'javascript:alert(1)', 'data:text/html,test', 'file:///tmp/test', 'ftp://company.example/job', 'https://user:password@company.example/job'])('does not fall back to internal submission for invalid external URL %s', (job_url) => {
    expect(applicationTarget({ source: 'telegram', job_url })).toEqual({ kind: 'unavailable' });
  });
});
