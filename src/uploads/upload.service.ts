import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { v2 as cloudinary } from 'cloudinary';
import sharp from 'sharp';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 40_000_000;

export interface FileStorage {
  put(data: Buffer, contentType: string, extension: string): Promise<string>;
}

function required(name: string): string {
  const value = process.env[name];
  if (!value)
    throw new ServiceUnavailableException(`Image storage requires ${name}`);
  return value;
}

function httpsUrl(value: string, setting: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ServiceUnavailableException(`${setting} must be an HTTPS URL`);
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new ServiceUnavailableException(
      `${setting} must be an HTTPS URL without credentials or query`,
    );
  }
  return url;
}

export function createFileStorage(): FileStorage {
  const provider = process.env.IMAGE_STORAGE_PROVIDER;
  if (provider === 's3' || provider === 'r2') {
    const bucket = required('IMAGE_STORAGE_BUCKET');
    const publicBase = httpsUrl(
      required('IMAGE_STORAGE_PUBLIC_BASE_URL'),
      'IMAGE_STORAGE_PUBLIC_BASE_URL',
    );
    const endpoint =
      provider === 'r2'
        ? httpsUrl(
            required('IMAGE_STORAGE_ENDPOINT'),
            'IMAGE_STORAGE_ENDPOINT',
          ).toString()
        : undefined;
    const client = new S3Client({
      region: provider === 'r2' ? 'auto' : required('IMAGE_STORAGE_REGION'),
      ...(endpoint && { endpoint }),
      credentials: {
        accessKeyId: required('IMAGE_STORAGE_ACCESS_KEY_ID'),
        secretAccessKey: required('IMAGE_STORAGE_SECRET_ACCESS_KEY'),
      },
    });
    return {
      async put(data, contentType, extension) {
        const key = `uploads/${randomUUID()}.${extension}`;
        await client.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: key,
            Body: data,
            ContentType: contentType,
          }),
        );
        return `${publicBase.toString().replace(/\/+$/, '')}/${key}`;
      },
    };
  }
  if (provider === 'cloudinary') {
    cloudinary.config({
      cloud_name: required('CLOUDINARY_CLOUD_NAME'),
      api_key: required('CLOUDINARY_API_KEY'),
      api_secret: required('CLOUDINARY_API_SECRET'),
      secure: true,
    });
    return {
      put(data, _contentType, extension) {
        return new Promise((resolve, reject) => {
          const stream = cloudinary.uploader.upload_stream(
            {
              resource_type: 'auto',
              public_id: `uploads/${randomUUID()}`,
              format: extension,
            },
            (error, result) => {
              if (error) return reject(error);
              if (!result?.secure_url)
                return reject(new Error('Image provider returned no URL'));
              resolve(result.secure_url);
            },
          );
          stream.on('error', reject);
          stream.end(data);
        });
      },
    };
  }
  throw new ServiceUnavailableException('Image storage is not configured');
}

@Injectable()
export class UploadService {
  async image(file: { buffer: Buffer } | undefined) {
    if (
      !file?.buffer ||
      file.buffer.length === 0 ||
      file.buffer.length > MAX_IMAGE_BYTES
    ) {
      throw new BadRequestException('An image up to 5 MiB is required');
    }

    let data: Buffer;
    let format: 'jpeg' | 'png' | 'webp';
    try {
      const input = sharp(file.buffer, {
        limitInputPixels: MAX_IMAGE_PIXELS,
        failOn: 'error',
      });
      const metadata = await input.metadata();
      if (
        (metadata.format !== 'jpeg' &&
          metadata.format !== 'png' &&
          metadata.format !== 'webp') ||
        (metadata.pages ?? 1) !== 1
      ) {
        throw new Error('Unsupported image');
      }
      format = metadata.format;
      data = await input.rotate().toFormat(format).toBuffer();
    } catch {
      throw new BadRequestException('Use a valid JPEG, PNG, or WebP image');
    }

    const url = await createFileStorage().put(data, `image/${format}`, format);
    return { url };
  }
}
