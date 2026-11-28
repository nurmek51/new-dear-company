import { ApiError } from '@/shared/api';

const messages = {
  phone_verification_required: 'verify your phone number before using this feature.',
  feature_not_included: 'this feature is not included in your plan. review available plans.',
  usage_limit_exceeded: 'you have reached the usage limit. review your plan or wait for the next reset.',
  capacity_limit_exceeded: 'your plan capacity has been reached. review your active jobs or seats.',
  subscription_context_conflict: 'a pending checkout or active plan is blocking this purchase. finish or cancel the checkout, or manage your current plan.',
} as const;

export interface SubscriptionRestriction {
  code: keyof typeof messages;
  message: string;
  featureCode: string | null;
  used: number | null;
  limit: number | null;
  resetsAt: string | null;
}

export function subscriptionRestriction(error: unknown): SubscriptionRestriction | null {
  if (!(error instanceof ApiError) || ![403, 409].includes(error.status) || !error.code || !(error.code in messages)) return null;
  const code = error.code as keyof typeof messages;
  const p = error.payload as Record<string, unknown>;
  return { code, message: messages[code], featureCode: typeof p.feature_code === 'string' ? p.feature_code : null,
    used: typeof p.usage_count === 'number' ? p.usage_count : null,
    limit: typeof p.usage_limit === 'number' ? p.usage_limit : null,
    resetsAt: typeof p.resets_at === 'string' ? p.resets_at : null };
}
