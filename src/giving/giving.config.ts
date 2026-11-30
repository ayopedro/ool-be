/** Stripe Checkout settings, read from the environment. */
import { frontendUrl } from '../common/frontend-url';

export { frontendUrl };

export function stripeKey() {
  return process.env.STRIPE_SECRET_KEY?.trim() || '';
}

/** Online giving is on once a Stripe key and the website address are configured. */
export function onlineGivingEnabled() {
  return Boolean(stripeKey() && frontendUrl().startsWith('http'));
}
