import { createSign, generateKeyPairSync } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  isSnsUrl,
  parseSnsMessage,
  stringToSign,
  verifySnsMessage,
  type SnsMessage,
} from './sns-message';

// A throwaway key pair and self-signed-looking PEM: verify() only needs the public key.
const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
});
const pem = publicKey.export({ type: 'spki', format: 'pem' }).toString();

function signed(
  overrides: Partial<SnsMessage> = {},
  version = '2',
): SnsMessage {
  const message = {
    Type: 'Notification',
    MessageId: 'id-1',
    TopicArn: 'arn:aws:sns:eu-west-2:123456789012:ses-feedback',
    Message: '{"notificationType":"Bounce"}',
    Timestamp: '2026-12-19T10:00:00.000Z',
    SignatureVersion: version,
    Signature: '',
    SigningCertURL: `https://sns.eu-west-2.amazonaws.com/SimpleNotificationService-${version}-${Math.random()}.pem`,
    ...overrides,
  } as SnsMessage;
  message.Signature = createSign(version === '1' ? 'RSA-SHA1' : 'RSA-SHA256')
    .update(stringToSign(message))
    .sign(privateKey, 'base64');
  return message;
}

describe('SNS messages', () => {
  it('accepts a message SNS signed, with either signature version', async () => {
    const fetchPem = vi.fn().mockResolvedValue(pem);
    await expect(verifySnsMessage(signed(), fetchPem)).resolves.toBe(true);
    await expect(verifySnsMessage(signed({}, '1'), fetchPem)).resolves.toBe(
      true,
    );
  });

  it('refuses a changed message, a foreign certificate host and unknown versions', async () => {
    const fetchPem = vi.fn().mockResolvedValue(pem);
    const message = signed();
    await expect(
      verifySnsMessage(
        { ...message, Message: '{"notificationType":"Complaint"}' },
        fetchPem,
      ),
    ).resolves.toBe(false);
    await expect(
      verifySnsMessage(
        { ...message, SigningCertURL: 'https://evil.example.com/cert.pem' },
        fetchPem,
      ),
    ).resolves.toBe(false);
    await expect(
      verifySnsMessage({ ...message, SignatureVersion: '3' }, fetchPem),
    ).resolves.toBe(false);
  });

  it('signs subscription confirmations over their own fields', () => {
    const text = stringToSign({
      ...signed(),
      Type: 'SubscriptionConfirmation',
      SubscribeURL:
        'https://sns.eu-west-2.amazonaws.com/?Action=ConfirmSubscription',
      Token: 't',
    });
    expect(text).toContain('SubscribeURL\nhttps://sns');
    expect(text).toContain('Token\nt\n');
  });

  it('parses text bodies and rejects anything else', () => {
    const message = signed();
    expect(parseSnsMessage(JSON.stringify(message))?.MessageId).toBe('id-1');
    expect(parseSnsMessage('not json')).toBeNull();
    expect(parseSnsMessage({ ...message, Type: 'Other' })).toBeNull();
  });

  it('trusts only https SNS hosts', () => {
    expect(isSnsUrl('https://sns.us-east-1.amazonaws.com/x.pem', '.pem')).toBe(
      true,
    );
    expect(isSnsUrl('http://sns.us-east-1.amazonaws.com/x.pem', '.pem')).toBe(
      false,
    );
    expect(
      isSnsUrl('https://sns.us-east-1.amazonaws.com.evil.io/x.pem', '.pem'),
    ).toBe(false);
  });
});
