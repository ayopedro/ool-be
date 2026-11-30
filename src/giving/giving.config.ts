/** Stripe Checkout settings, read from the environment. */
export function stripeKey() {
  return process.env.STRIPE_SECRET_KEY?.trim() || '';
}

/** The website address, shared with email links and account invites. */
export function frontendUrl() {
  return (process.env.FRONTEND_URL?.trim() ?? '').replace(
    /\/+$/,
    '',
  );
}

/** Online giving is on once a Stripe key and the website address are configured. */
export function onlineGivingEnabled() {
  return Boolean(stripeKey() && frontendUrl().startsWith('http'));
}
