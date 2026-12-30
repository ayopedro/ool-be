/**
 * A delivery failure whose message the provider code wrote itself, such as "Amazon SES rejected
 * the email (MessageRejected)": safe to log, with no credential or message content in it.
 */
export class DeliveryError extends Error {
  override name = 'DeliveryError';
}

/** What to log about a failed send: a DeliveryError's message, or only the type of anything else. */
export function deliveryReason(error: unknown) {
  if (error instanceof DeliveryError) return error.message;
  return error instanceof Error ? error.name : 'unknown error';
}
