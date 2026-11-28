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

function render(body: string): string {
  return layout({ body });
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
