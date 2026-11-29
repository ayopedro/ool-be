import Handlebars from 'handlebars';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const templatesPath = join(__dirname, 'templates');
const layout = Handlebars.compile(
  readFileSync(join(templatesPath, 'layout.hbs'), 'utf8'),
);
const authentication = Handlebars.compile(
  readFileSync(join(templatesPath, 'authentication.hbs'), 'utf8'),
);
const newsletterConfirmation = Handlebars.compile(
  readFileSync(join(templatesPath, 'newsletter-confirmation.hbs'), 'utf8'),
);
const newsletterCampaign = Handlebars.compile(
  readFileSync(join(templatesPath, 'newsletter-campaign.hbs'), 'utf8'),
);

export const EMAIL_LOGO_CID = 'rccg-logo';

export interface InlineImage {
  cid: string;
  filename: string;
  contentType: string;
  content: Buffer;
}

const logo: InlineImage = {
  cid: EMAIL_LOGO_CID,
  filename: 'rccg-logo.png',
  contentType: 'image/png',
  content: readFileSync(join(templatesPath, 'assets', 'rccg-logo.png')),
};

/**
 * Images the HTML embeds with `cid:` references. Providers attach them inline,
 * so they show without the recipient allowing remote images.
 */
export function inlineImagesFor(html: string | undefined): InlineImage[] {
  return html?.includes(`cid:${EMAIL_LOGO_CID}`) ? [logo] : [];
}

function render(body: string): string {
  return layout({ body, logoCid: EMAIL_LOGO_CID });
}

export function authenticationEmailHtml(
  isVerification: boolean,
  code: string,
): string {
  return render(authentication({ isVerification, code }));
}

export function newsletterConfirmationEmailHtml(link: string): string {
  return render(newsletterConfirmation({ link }));
}

export function newsletterCampaignEmailHtml(
  content: string,
  unsubscribeLink: string,
): string {
  return render(newsletterCampaign({ content, unsubscribeLink }));
}
