import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

/**
 * Top-level folders in the storage bucket. Everything the app uploads lives
 * in one bucket, organised by what it is.
 */
export const STORAGE_FOLDERS = {
  bulletins: 'bulletins',
  helpBank: 'help-bank',
  images: 'images',
  /** Photos members add to wall posts. */
  postImages: 'images/posts',
} as const;

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new ServiceUnavailableException(`Storage requires ${name}`);
  return value;
}

function httpsUrl(name: string): URL {
  let url: URL;
  try {
    url = new URL(required(name));
  } catch (error) {
    if (error instanceof ServiceUnavailableException) throw error;
    throw new ServiceUnavailableException(`${name} must be an HTTPS URL`);
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new ServiceUnavailableException(
      `${name} must be an HTTPS URL without credentials or query`,
    );
  }
  return url;
}

/** The key of an object from its public URL, or null if it isn't one of ours. */
export function storageKeyFromUrl(url: string): string | null {
  try {
    const base = httpsUrl('STORAGE_PUBLIC_BASE_URL')
      .toString()
      .replace(/\/+$/, '');
    return url.startsWith(`${base}/`) ? url.slice(base.length + 1) : null;
  } catch {
    return null;
  }
}

/**
 * The app's single S3 or R2 bucket. Settings are read on use, so the API
 * starts without storage and only upload features fail until it is set up.
 */
@Injectable()
export class ObjectStorage {
  private connection?: { client: S3Client; bucket: string; signature: string };

  private connect() {
    const provider = required('STORAGE_PROVIDER');
    if (provider !== 's3' && provider !== 'r2')
      throw new ServiceUnavailableException(
        'STORAGE_PROVIDER must be s3 or r2',
      );
    const bucket = required('STORAGE_BUCKET');
    const endpoint =
      provider === 'r2' ? httpsUrl('STORAGE_ENDPOINT').toString() : undefined;
    const region = provider === 'r2' ? 'auto' : required('STORAGE_REGION');
    const accessKeyId = required('STORAGE_ACCESS_KEY_ID');
    const secretAccessKey = required('STORAGE_SECRET_ACCESS_KEY');
    const signature = [provider, bucket, endpoint, region, accessKeyId].join(
      '|',
    );
    if (this.connection?.signature !== signature) {
      this.connection = {
        bucket,
        signature,
        client: new S3Client({
          region,
          ...(endpoint && { endpoint }),
          credentials: { accessKeyId, secretAccessKey },
        }),
      };
    }
    return this.connection;
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    const { client, bucket } = this.connect();
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  async get(key: string): Promise<Uint8Array> {
    const { client, bucket } = this.connect();
    const result = await client.send(
      new GetObjectCommand({ Bucket: bucket, Key: key }),
    );
    if (!result.Body)
      throw new ServiceUnavailableException('Stored file is unavailable');
    return result.Body.transformToByteArray();
  }

  async delete(key: string): Promise<void> {
    const { client, bucket } = this.connect();
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  }

  /** The key of an object from its public URL, or null if it isn't one of ours. */
  keyFromUrl(url: string): string | null {
    return storageKeyFromUrl(url);
  }

  /** Public URL for an object, from STORAGE_PUBLIC_BASE_URL (the bucket's public domain). */
  publicUrl(key: string): string {
    const base = httpsUrl('STORAGE_PUBLIC_BASE_URL')
      .toString()
      .replace(/\/+$/, '');
    return `${base}/${key}`;
  }
}
