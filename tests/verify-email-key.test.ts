import { describe, expect, it } from 'vitest';
import { extractKey, keyFromParams } from '@/pages/verify-email/lib/verificationKey';

describe('keyFromParams', () => {
  it('reads the token the confirmation e-mail actually sends', () => {
    expect(keyFromParams({ token: 'Mq:1abc:xyz' })).toBe('Mq:1abc:xyz');
  });

  it('still reads the key spelling the API uses', () => {
    expect(keyFromParams({ key: 'Mq:1abc:xyz' })).toBe('Mq:1abc:xyz');
  });

  it('takes the first value of a repeated parameter and ignores blanks', () => {
    expect(keyFromParams({ token: ['first', 'second'] })).toBe('first');
    expect(keyFromParams({ token: '   ', key: 'real' })).toBe('real');
    expect(keyFromParams({})).toBeUndefined();
  });
});

describe('extractKey', () => {
  it('pulls the key out of the whole emailed link', () => {
    expect(extractKey('https://www.dearcompany.ai/verify-email?token=Mq%3A1abc%3Axyz')).toBe('Mq:1abc:xyz');
  });

  it('handles extra parameters and a trailing fragment', () => {
    expect(extractKey('https://host/verify-email?utm=mail&key=abc123#top')).toBe('abc123');
  });

  it('handles a path-style link', () => {
    expect(extractKey('https://host/verify-email/abc123')).toBe('abc123');
  });

  it('passes a bare key through untouched', () => {
    expect(extractKey('  Mq:1abc:xyz  ')).toBe('Mq:1abc:xyz');
    expect(extractKey('')).toBe('');
  });
});
