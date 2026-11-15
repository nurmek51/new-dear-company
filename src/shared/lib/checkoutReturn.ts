/** Stripe requires HTTP(S), including when checkout starts on native. */
export function checkoutReturnUrl(path: '/plus' | '/recruiter/pricing', result: 'success' | 'cancel', origin?: string): string {
  try {
    if (!origin) throw new Error();
    const url = new URL(origin);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error();
    return `${url.origin}${path}?checkout=${result}`;
  } catch {
    throw new Error('configure a valid http(s) web origin before checkout.');
  }
}
