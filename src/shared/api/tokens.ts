import AsyncStorage from '@react-native-async-storage/async-storage';
import { TOKEN_STORAGE_KEY } from './config';

/**
 * JWT pair storage (spec §0.1). Web can rely on the httpOnly cookies the API
 * sets, but we also keep the JSON pair so the same Bearer path works on native
 * and when cookies are blocked cross-site.
 */
export interface TokenPair {
  access: string;
  refresh: string;
}

const listeners = new Set<(pair: TokenPair | null) => void>();
let revision = 0;
export const tokenRevision = () => revision;
export function subscribeTokens(listener: (pair: TokenPair | null) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
if (typeof window !== 'undefined') window.addEventListener('storage', (event) => {
  if (event.key !== TOKEN_STORAGE_KEY && event.key !== null) return;
  cached = undefined;
  revision++;
  void loadTokens().then((pair) => listeners.forEach((listener) => listener(pair)));
});

let cached: TokenPair | null | undefined;

export async function loadTokens(fresh = false): Promise<TokenPair | null> {
  if (!fresh && cached !== undefined) return cached;
  const before = revision;
  try {
    const raw = await AsyncStorage.getItem(TOKEN_STORAGE_KEY);
    if (before !== revision) return cached ?? null;
    cached = raw ? (JSON.parse(raw) as TokenPair) : null;
  } catch {
    if (before !== revision) return cached ?? null;
    cached = null;
  }
  return cached;
}

export async function saveTokens(pair: TokenPair): Promise<void> {
  revision++;
  cached = pair;
  await AsyncStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(pair));
}

export async function clearTokens(): Promise<void> {
  revision++;
  cached = null;
  await AsyncStorage.removeItem(TOKEN_STORAGE_KEY);
}

export function peekTokens(): TokenPair | null {
  return cached ?? null;
}
