/**
 * The confirmation e-mail links to `{FRONTEND_URL}/verify-email?token=<key>`
 * (apps/accounts/templatetags/frontend_tags.py), while the API calls the same
 * value `key`. Accept either spelling, and accept the whole link when someone
 * pastes it instead of opening it — the e-mail carries no separate code.
 */
const PARAM_NAMES = ['token', 'key', 'code'];

type Param = string | string[] | undefined;

function firstValue(value: Param): string | undefined {
  const single = Array.isArray(value) ? value[0] : value;
  return typeof single === 'string' && single.trim() ? single.trim() : undefined;
}

/** The verification key carried by the route's query parameters, if any. */
export function keyFromParams(params: Record<string, Param>): string | undefined {
  for (const name of PARAM_NAMES) {
    const value = firstValue(params[name]);
    if (value) return value;
  }
  return undefined;
}

/** The key out of whatever was typed: the key itself, or the emailed link. */
export function extractKey(input: string): string {
  const value = input.trim();
  if (!value) return '';

  const queryStart = value.indexOf('?');
  if (queryStart >= 0) {
    const query = value.slice(queryStart + 1).split('#')[0];
    for (const pair of query.split('&')) {
      const separator = pair.indexOf('=');
      if (separator < 0) continue;
      const name = decodeURIComponent(pair.slice(0, separator));
      if (!PARAM_NAMES.includes(name)) continue;
      const raw = decodeURIComponent(pair.slice(separator + 1).replace(/\+/g, ' ')).trim();
      if (raw) return raw;
    }
    // A link without a recognised parameter tells us nothing; keep the input
    // so the server can reject it with its own message.
    return value;
  }

  // A path-style link, e.g. https://host/verify-email/<key>. Keys never
  // contain a slash, so the last segment is the key.
  if (value.includes('/')) {
    const segments = value.split(/[?#]/)[0].split('/').filter(Boolean);
    const last = segments[segments.length - 1];
    if (last && last !== 'verify-email') return decodeURIComponent(last);
  }

  return value;
}
