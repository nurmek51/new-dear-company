import type { SalesOfferId } from '@/entities/subscription';

interface OfferCopy { title: string; subtitle?: string; features: string[]; cta?: string; badge?: string; aed?: number }
export const offerCopy: Record<SalesOfferId, OfferCopy> = {
  candidate_free: {
    title: 'Free', subtitle: 'Start your search today, no card needed', cta: 'Start for free',
    features: ['Job openings from Telegram channels and job sites', 'CV builder',
      'Track every application and get reminders to follow up', 'Up to 15 applications per month'],
  },
  candidate_plus_monthly: {
    title: 'Plus: Monthly', cta: 'Get Plus monthly', subtitle: 'For when you’re serious about landing the next role', aed: 44,
    features: ['Everything in Free, plus:', 'Unlimited applications',
      'Get referred, not just apply: contact people at top companies who can refer you',
      'Know what to ask for: salary benchmarks for HR roles by city',
      'Be among the first to apply with instant alerts for new matches'],
  },
  candidate_plus_pass: {
    title: 'Plus: 3-Month Pass', badge: 'Best value', aed: 99,
    subtitle: 'Most searches take a few months. Cover yours with one payment.', cta: 'Get the 3-Month Pass',
    features: ['Everything in Plus for 3 months', '25% less than paying monthly'],
  },
  employer_starter: {
    title: 'Starter', subtitle: 'Try it with your next hire', cta: 'Post a job for free',
    features: ['1 job live for 14 days', 'Preview top candidates from our database',
      'See if your salary is below, at or above market', 'Dashboard for your job'],
  },
  employer_hiring_plus: {
    title: 'Hiring Plus', subtitle: 'For independent recruiters', aed: 107, cta: 'Start Hiring Plus',
    features: ['Unlimited candidate contacts', 'Full search across our candidate database',
      'Exact market salary range for every role you post', '3 active jobs, more for $10/month each', 'Dashboard for every job'],
  },
  employer_hiring_team: {
    title: 'Hiring Team', badge: 'Best for teams', aed: 290, cta: 'Start Hiring Team',
    features: ['Everyone on your team can search and contact candidates', 'Unlimited candidate contacts for your whole team',
      'Up to 10 active jobs, more for $10/month each', 'Team dashboard: every job and who’s working on it',
      'Invite hiring managers to view candidates for free'],
  },
};
