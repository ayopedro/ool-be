import domains = require('disposable-domains');
import { domainToASCII } from 'node:url';

const disposableDomains = new Set(domains);

export function isDisposableEmail(email: string): boolean {
  const normalized = email.trim();
  const at = normalized.lastIndexOf('@');
  if (at < 0) return false;
  const domain = domainToASCII(normalized.slice(at + 1))
    .toLowerCase()
    .replace(/\.$/, '');
  if (!domain) return false;
  const labels = domain.split('.');
  for (let i = 0; i < labels.length - 1; i++) {
    if (disposableDomains.has(labels.slice(i).join('.'))) return true;
  }
  return false;
}
