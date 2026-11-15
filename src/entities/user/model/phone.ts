export const PHONE_ERROR = 'enter a phone number with country code (2–14 digits).';

/** Empty is allowed for optional fields; null means an invalid number. */
export function normalizePhone(value: string): string | null {
  const compact = value.trim().replace(/[\s().-]/g, '');
  if (!value.trim()) return '';
  if (!/^\+?[1-9]\d{1,13}$/.test(compact)) return null;
  return compact.startsWith('+') ? compact : `+${compact}`;
}
