import type { EmailSuppressionReason } from '../generated/prisma/client';

export type SuppressionUpdate = {
  emails: string[];
  reason: EmailSuppressionReason;
  detail: string | null;
};

type Recipient = { emailAddress?: unknown };

/** "Name <a@b.c>" or "A@B.c" → "a@b.c". */
export function normaliseEmail(value: string) {
  const match = /<([^>]+)>/.exec(value);
  return (match ? match[1] : value).trim().toLowerCase();
}

function addresses(list: unknown) {
  if (!Array.isArray(list)) return [];
  return (list as Recipient[])
    .map((recipient) => recipient?.emailAddress)
    .filter(
      (email): email is string =>
        typeof email === 'string' && email.includes('@'),
    )
    .map(normaliseEmail);
}

/**
 * What an SES bounce or complaint notification means for the suppression list, or null when
 * nothing changes (deliveries, and soft bounces such as a full mailbox, which may clear up).
 * Takes SES's notification format and its event publishing format.
 */
export function suppressionFrom(text: string): SuppressionUpdate | null {
  let value: Record<string, unknown>;
  try {
    value = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
  const type = value.notificationType ?? value.eventType;
  if (type === 'Bounce') {
    const bounce = (value.bounce ?? {}) as Record<string, unknown>;
    if (bounce.bounceType !== 'Permanent') return null;
    const emails = addresses(bounce.bouncedRecipients);
    return emails.length
      ? {
          emails,
          reason: 'BOUNCE',
          detail:
            typeof bounce.bounceSubType === 'string'
              ? bounce.bounceSubType
              : null,
        }
      : null;
  }
  if (type === 'Complaint') {
    const complaint = (value.complaint ?? {}) as Record<string, unknown>;
    const emails = addresses(complaint.complainedRecipients);
    return emails.length
      ? {
          emails,
          reason: 'COMPLAINT',
          detail:
            typeof complaint.complaintFeedbackType === 'string'
              ? complaint.complaintFeedbackType
              : null,
        }
      : null;
  }
  return null;
}
