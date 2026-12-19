import { createVerify } from 'node:crypto';

/** An Amazon SNS message as it arrives over HTTPS. */
export type SnsMessage = {
  Type: 'Notification' | 'SubscriptionConfirmation' | 'UnsubscribeConfirmation';
  MessageId: string;
  TopicArn: string;
  Message: string;
  Timestamp: string;
  SignatureVersion: string;
  Signature: string;
  SigningCertURL: string;
  Subject?: string;
  SubscribeURL?: string;
  Token?: string;
};

const TYPES = [
  'Notification',
  'SubscriptionConfirmation',
  'UnsubscribeConfirmation',
];
const REQUIRED = [
  'Type',
  'MessageId',
  'TopicArn',
  'Message',
  'Timestamp',
  'SignatureVersion',
  'Signature',
  'SigningCertURL',
] as const;

/** The body as an SNS message, or null if it isn't one. */
export function parseSnsMessage(body: unknown): SnsMessage | null {
  let value: unknown = body;
  if (typeof body === 'string') {
    try {
      value = JSON.parse(body);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (!REQUIRED.every((key) => typeof record[key] === 'string')) return null;
  if (!TYPES.includes(record.Type as string)) return null;
  return record as unknown as SnsMessage;
}

/** Only Amazon's own SNS hosts, over HTTPS: anything else could be forged. */
export function isSnsUrl(value: string | undefined, pathEnd = '') {
  if (!value) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      /^sns\.[a-z0-9-]+\.amazonaws\.com(\.cn)?$/.test(url.hostname) &&
      url.pathname.endsWith(pathEnd)
    );
  } catch {
    return false;
  }
}

/** The text SNS signed: chosen fields as "Name\nvalue\n", in a fixed order. */
export function stringToSign(message: SnsMessage) {
  const keys =
    message.Type === 'Notification'
      ? ['Message', 'MessageId', 'Subject', 'Timestamp', 'TopicArn', 'Type']
      : [
          'Message',
          'MessageId',
          'SubscribeURL',
          'Timestamp',
          'Token',
          'TopicArn',
          'Type',
        ];
  const fields = message as unknown as Record<string, string | undefined>;
  return keys
    .filter((key) => fields[key] !== undefined)
    .map((key) => `${key}\n${fields[key]}\n`)
    .join('');
}

const certificates = new Map<string, Promise<string>>();

async function download(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!response.ok)
    throw new Error(`SNS certificate returned HTTP ${response.status}`);
  const pem = await response.text();
  if (!pem.includes('BEGIN CERTIFICATE'))
    throw new Error('Not an SNS certificate');
  return pem;
}

/** SNS's signing certificate, fetched once per URL. */
function certificate(url: string, fetchPem: (url: string) => Promise<string>) {
  let pem = certificates.get(url);
  if (!pem) {
    pem = fetchPem(url).catch((error: unknown) => {
      certificates.delete(url);
      throw error;
    });
    certificates.set(url, pem);
  }
  return pem;
}

/** Whether Amazon SNS really sent this message, checked against its signing certificate. */
export async function verifySnsMessage(
  message: SnsMessage,
  fetchPem: (url: string) => Promise<string> = download,
) {
  if (!isSnsUrl(message.SigningCertURL, '.pem')) return false;
  const algorithm =
    message.SignatureVersion === '1'
      ? 'RSA-SHA1'
      : message.SignatureVersion === '2'
        ? 'RSA-SHA256'
        : null;
  if (!algorithm) return false;
  try {
    const pem = await certificate(message.SigningCertURL, fetchPem);
    return createVerify(algorithm)
      .update(stringToSign(message), 'utf8')
      .verify(pem, message.Signature, 'base64');
  } catch {
    return false;
  }
}
