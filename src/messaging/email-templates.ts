import Handlebars from 'handlebars';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { emailChurch } from './email-church';

const templatesPath = join(__dirname, 'templates');
// Shared pieces every email uses, so buttons, headings and small print look the same everywhere.
for (const name of ['button', 'heading', 'small-print', 'mailing-note'])
  Handlebars.registerPartial(
    name,
    readFileSync(join(templatesPath, 'partials', `${name}.hbs`), 'utf8'),
  );
const layout = Handlebars.compile(
  readFileSync(join(templatesPath, 'layout.hbs'), 'utf8'),
);
const authentication = Handlebars.compile(
  readFileSync(join(templatesPath, 'authentication.hbs'), 'utf8'),
);
const newsletterConfirmation = Handlebars.compile(
  readFileSync(join(templatesPath, 'newsletter-confirmation.hbs'), 'utf8'),
);
const invite = Handlebars.compile(
  readFileSync(join(templatesPath, 'invite.hbs'), 'utf8'),
);
const newsletterCampaign = Handlebars.compile(
  readFileSync(join(templatesPath, 'newsletter-campaign.hbs'), 'utf8'),
);
const weeklySummary = Handlebars.compile(
  readFileSync(join(templatesPath, 'weekly-summary.hbs'), 'utf8'),
);
const eventReminder = Handlebars.compile(
  readFileSync(join(templatesPath, 'event-reminder.hbs'), 'utf8'),
);
const signupReminder = Handlebars.compile(
  readFileSync(join(templatesPath, 'signup-reminder.hbs'), 'utf8'),
);
const newcomerThanks = Handlebars.compile(
  readFileSync(join(templatesPath, 'newcomer-thanks.hbs'), 'utf8'),
);

export const EMAIL_LOGO_CID = 'rccg-logo';
export const EMAIL_OASIS_LOGO_CID = 'oasis-logo';

export interface InlineImage {
  cid: string;
  filename: string;
  contentType: string;
  content: Buffer;
}

function image(cid: string, filename: string): InlineImage {
  return {
    cid,
    filename,
    contentType: 'image/png',
    content: readFileSync(join(templatesPath, 'assets', filename)),
  };
}

/** The RCCG emblem in the footer, and the white Oasis of Life logo in the header. */
const images = [
  image(EMAIL_LOGO_CID, 'rccg-logo.png'),
  image(EMAIL_OASIS_LOGO_CID, 'oasis-logo-white.png'),
];

/**
 * Images the HTML embeds with `cid:` references. Providers attach them inline,
 * so they show without the recipient allowing remote images.
 */
export function inlineImagesFor(html: string | undefined): InlineImage[] {
  return images.filter((item) => html?.includes(`cid:${item.cid}`));
}

/** A file sent with an email: an inline image (with its `cid`) or an attachment. */
export type MailFile = {
  filename: string;
  content: Buffer;
  contentType: string;
  cid?: string;
};

/** Everything to send with a message: the images its HTML embeds, then its attachments. */
export function mailFiles(message: {
  html?: string;
  attachments?: { filename: string; content: Buffer; contentType: string }[];
}): MailFile[] {
  return [
    ...inlineImagesFor(message.html).map(
      ({ filename, content, contentType, cid }) => ({
        filename,
        content,
        contentType,
        cid,
      }),
    ),
    ...(message.attachments ?? []).map(
      ({ filename, content, contentType }) => ({
        filename,
        content,
        contentType,
      }),
    ),
  ];
}

/** The public website, for links in the footer (left out when it isn't configured). */
function siteUrl() {
  const value = process.env.FRONTEND_URL?.trim().replace(/\/+$/, '');
  return value && /^https?:\/\//.test(value) ? value : undefined;
}

function render(body: string, preheader?: string): string {
  return layout({
    body,
    logoCid: EMAIL_LOGO_CID,
    oasisLogoCid: EMAIL_OASIS_LOGO_CID,
    preheader,
    siteUrl: siteUrl(),
    church: emailChurch(),
  });
}

export function authenticationEmailHtml(
  isVerification: boolean,
  code: string,
): string {
  return render(
    authentication({ isVerification, code }),
    isVerification
      ? 'Your Oasis of Life verification code'
      : 'Your Oasis of Life password reset code',
  );
}

export function newsletterConfirmationEmailHtml(link: string): string {
  return render(
    newsletterConfirmation({ link }),
    'One click to confirm your Oasis of Life newsletter',
  );
}

export function newsletterCampaignEmailHtml(
  content: string,
  unsubscribeLink: string,
): string {
  return render(newsletterCampaign({ content, unsubscribeLink }));
}

/** Invitation to finish an account the church created for someone new. */
export function inviteEmailHtml(firstName: string, link: string): string {
  return render(
    invite({ firstName, link }),
    'Choose a password to finish your Oasis of Life profile',
  );
}

export type WeeklySummaryView = {
  firstName: string;
  events: {
    title: string;
    when: string;
    location: string | null;
    host: string | null;
    url: string | null;
  }[];
  serving: { title: string; when: string }[];
  announcements: { title: string; excerpt: string; url: string | null }[];
  hasCalendar: boolean;
  settingsUrl: string | null;
  unsubscribeUrl: string;
};

/** The weekly summary a member chose: their week's events and duties, and new announcements. */
export function weeklySummaryEmailHtml(view: WeeklySummaryView): string {
  const hasContent = Boolean(
    view.events.length || view.serving.length || view.announcements.length,
  );
  return render(
    weeklySummary({ ...view, hasContent }),
    hasContent
      ? 'What’s on at Oasis of Life this week'
      : 'Nothing new this week',
  );
}

export type EventReminderView = {
  title: string;
  when: string;
  location: string | null;
  host: string | null;
  description: string | null;
  url: string | null;
  settingsUrl: string | null;
  unsubscribeUrl: string;
};

/** A reminder for an event, sent the day (or evening) before. */
export function eventReminderEmailHtml(view: EventReminderView): string {
  return render(eventReminder(view), `${view.title}: ${view.when}`);
}

/** A nudge to someone who started signing up but didn't finish. */
export function signupReminderEmailHtml(view: {
  firstName: string | null;
  link: string;
  removeOn: string | null;
}): string {
  return render(
    signupReminder(view),
    'Finish creating your Oasis Connect account',
  );
}

/** The Sunday-evening thank-you to someone who visited for the first time. */
export function newcomerThanksEmailHtml(view: {
  firstName: string;
  newUrl: string | null;
  privacyUrl: string | null;
}): string {
  return render(newcomerThanks(view), 'It was lovely to have you with us');
}
