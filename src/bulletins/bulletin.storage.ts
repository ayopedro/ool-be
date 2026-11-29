import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

function required(name: string): string {
  const value = process.env[name];
  if (!value)
    throw new ServiceUnavailableException(`Bulletin storage requires ${name}`);
  return value;
}

function storage() {
  const provider = required('BULLETIN_STORAGE_PROVIDER');
  if (provider !== 's3' && provider !== 'r2') {
    throw new ServiceUnavailableException(
      'Bulletin storage provider must be s3 or r2',
    );
  }
  let endpoint: string | undefined;
  if (provider === 'r2') {
    try {
      const url = new URL(required('BULLETIN_STORAGE_ENDPOINT'));
      if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
      ) {
        throw new Error('Invalid endpoint');
      }
      endpoint = url.toString();
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      throw new ServiceUnavailableException(
        'BULLETIN_STORAGE_ENDPOINT must be an HTTPS URL without credentials or query',
      );
    }
  }
  return {
    bucket: required('BULLETIN_STORAGE_BUCKET'),
    client: new S3Client({
      region: provider === 'r2' ? 'auto' : required('BULLETIN_STORAGE_REGION'),
      ...(endpoint && { endpoint }),
      credentials: {
        accessKeyId: required('BULLETIN_STORAGE_ACCESS_KEY_ID'),
        secretAccessKey: required('BULLETIN_STORAGE_SECRET_ACCESS_KEY'),
      },
    }),
  };
}

@Injectable()
export class BulletinStorage {
  async put(key: string, pdf: Buffer): Promise<void> {
    const { client, bucket } = storage();
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: pdf,
        ContentType: 'application/pdf',
      }),
    );
  }

  async get(key: string): Promise<Uint8Array> {
    const { client, bucket } = storage();
    const result = await client.send(
      new GetObjectCommand({ Bucket: bucket, Key: key }),
    );
    if (!result.Body)
      throw new ServiceUnavailableException('Bulletin file is unavailable');
    return result.Body.transformToByteArray();
  }
}
