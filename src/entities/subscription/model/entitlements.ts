import { create } from 'zustand';

/** Invalidation only: Backend remains the sole quota counter. */
export const useEntitlementRevision = create<{ revision: number }>(() => ({ revision: 0 }));
export function invalidateEntitlements() {
  useEntitlementRevision.setState((s) => ({ revision: s.revision + 1 }));
}
