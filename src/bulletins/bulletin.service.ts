import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { PDFDocument } from 'pdf-lib';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import { ObjectStorage, STORAGE_FOLDERS } from '../storage/object-storage';

export const MAX_BULLETIN_BYTES = 10 * 1024 * 1024;

/** "bulletin-2026-12-06-second-service.pdf": the date, and the title if any. */
export function bulletinFileName(sundayDate: Date, title: string | null) {
  const slug = (title ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
  const date = sundayDate.toISOString().slice(0, 10);
  return `bulletin-${date}${slug ? `-${slug}` : ''}.pdf`;
}
const metadata = {
  id: true,
  sundayDate: true,
  title: true,
  createdAt: true,
} as const;

function formatBulletin(bulletin: {
  id: string;
  sundayDate: Date;
  title: string | null;
  createdAt: Date;
}) {
  return {
    id: bulletin.id,
    sundayDate: bulletin.sundayDate.toISOString().slice(0, 10),
    title: bulletin.title,
    createdAt: bulletin.createdAt,
  };
}

function bulletinTitle(value: unknown): string | null {
  if (value === undefined) return null;
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 200) {
    throw new BadRequestException(
      'title must be nonblank and at most 200 characters',
    );
  }
  return value.trim();
}

function sundayDate(value: unknown): Date {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new BadRequestException(
      'sundayDate must be a Sunday in YYYY-MM-DD format',
    );
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value ||
    date.getUTCFullYear() < 1 ||
    date.getUTCDay() !== 0
  ) {
    throw new BadRequestException(
      'sundayDate must be a Sunday in YYYY-MM-DD format',
    );
  }
  return date;
}

async function validatePdf(
  file: { buffer: Buffer } | undefined,
): Promise<Buffer> {
  const data = file?.buffer;
  if (!data?.length) {
    throw new BadRequestException('A PDF up to 10 MiB is required');
  }
  if (data.length > MAX_BULLETIN_BYTES) {
    throw new PayloadTooLargeException('A PDF up to 10 MiB is required');
  }
  if (
    !data.subarray(0, 5).equals(Buffer.from('%PDF-')) ||
    !/%%EOF\s*$/.test(data.subarray(-1024).toString('latin1'))
  ) {
    throw new BadRequestException('Use a valid PDF file');
  }
  try {
    const pdf = await PDFDocument.load(data, { throwOnInvalidObject: true });
    if (pdf.getPageCount() < 1) throw new Error('PDF has no pages');
  } catch {
    throw new BadRequestException(
      'Use a valid, unencrypted PDF with at least one page',
    );
  }
  return data;
}

@Injectable()
export class BulletinService {
  private readonly logger = new Logger(BulletinService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ObjectStorage,
  ) {}

  async list() {
    const rows = await this.prisma.bulletin.findMany({
      select: metadata,
      // Newest Sunday first; a Sunday's bulletins in the order they were added.
      orderBy: [{ sundayDate: 'desc' }, { createdAt: 'asc' }],
    });
    return rows.map(formatBulletin);
  }

  async pdf(id: string) {
    const bulletin = await this.prisma.bulletin.findUnique({
      where: { id },
      select: { objectKey: true, sundayDate: true, title: true },
    });
    if (!bulletin) throw new NotFoundException('Bulletin not found');
    return { ...bulletin, pdf: await this.storage.get(bulletin.objectKey) };
  }

  async create(
    value: unknown,
    file: { buffer: Buffer } | undefined,
    title: unknown,
  ) {
    const date = sundayDate(value);
    const trimmedTitle = bulletinTitle(title);
    const pdf = await validatePdf(file);
    const objectKey = `${STORAGE_FOLDERS.bulletins}/${randomUUID()}.pdf`;
    await this.storage.put(objectKey, pdf, 'application/pdf');
    const result = await this.prisma.bulletin.create({
      data: { sundayDate: date, title: trimmedTitle, objectKey },
      select: metadata,
    });
    return formatBulletin(result);
  }

  /** Removes a bulletin; its PDF goes too. */
  async remove(id: string) {
    const bulletin = await this.prisma.bulletin.findUnique({
      where: { id },
      select: { ...metadata, objectKey: true },
    });
    if (!bulletin) throw new NotFoundException('Bulletin not found');
    const { count } = await this.prisma.bulletin.deleteMany({ where: { id } });
    if (!count) throw new NotFoundException('Bulletin not found');
    try {
      await this.storage.delete(bulletin.objectKey);
    } catch (error) {
      // The bulletin is gone either way; a stray file only takes up space.
      this.logger.warn(
        `Could not delete ${bulletin.objectKey}: ${String(error)}`,
      );
    }
    return formatBulletin(bulletin);
  }

  async replace(id: string, file: { buffer: Buffer } | undefined) {
    const pdf = await validatePdf(file);
    if (
      !(await this.prisma.bulletin.findUnique({
        where: { id },
        select: { id: true },
      }))
    ) {
      throw new NotFoundException('Bulletin not found');
    }
    const objectKey = `${STORAGE_FOLDERS.bulletins}/${randomUUID()}.pdf`;
    await this.storage.put(objectKey, pdf, 'application/pdf');
    const result = await this.prisma.bulletin.updateMany({
      where: { id },
      data: { objectKey },
    });
    if (!result.count) throw new NotFoundException('Bulletin not found');
    return formatBulletin(
      await this.prisma.bulletin.findUniqueOrThrow({
        where: { id },
        select: metadata,
      }),
    );
  }
}
