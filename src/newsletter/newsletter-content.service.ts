import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/configuration';
import { renderNewsletter } from './newsletter-content';
import type { SendNewsletterDto } from './newsletter.dto';

export class NewsletterContentService {
  constructor(private readonly config: ConfigService<AppConfig, true>) {}

  async load(
    dto: Pick<SendNewsletterDto, 'documentId' | 'revision'>,
  ): Promise<{ subject: string; html: string; text: string }> {
    const project = this.config.get('newsletter.sanityProjectId', {
      infer: true,
    });
    const dataset = this.config.get('newsletter.sanityDataset', {
      infer: true,
    });
    const token = this.config.get('newsletter.sanityReadToken', {
      infer: true,
    });
    if (!/^[a-z0-9]+$/.test(project) || !/^[a-z0-9_-]+$/.test(dataset)) {
      throw new ServiceUnavailableException(
        'Sanity newsletter dataset is not configured',
      );
    }
    const url = new URL(
      `https://${project}.api.sanity.io/v2025-02-19/data/query/${dataset}`,
    );
    url.searchParams.set(
      'query',
      '*[_type == "newsletter" && _id == $id][0]{_id,_rev,subject,body}',
    );
    url.searchParams.set('$id', JSON.stringify(dto.documentId));
    url.searchParams.set('perspective', 'published');
    let response: Response;
    try {
      response = await fetch(url, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      throw new BadGatewayException('Sanity newsletter request failed');
    }
    if (!response.ok)
      throw new BadGatewayException('Sanity newsletter request failed');
    let data: unknown;
    try {
      data = await response.json();
    } catch {
      throw new BadGatewayException('Sanity returned an invalid response');
    }
    if (!data || typeof data !== 'object' || !('result' in data)) {
      throw new BadGatewayException('Sanity returned an invalid response');
    }
    const document = data.result;
    if (document === null)
      throw new NotFoundException('Published newsletter not found');
    if (
      !document ||
      typeof document !== 'object' ||
      !('_id' in document) ||
      !('_rev' in document) ||
      !('subject' in document) ||
      !('body' in document) ||
      document._id !== dto.documentId ||
      typeof document._rev !== 'string'
    ) {
      throw new BadGatewayException('Sanity returned an invalid newsletter');
    }
    if (document._rev !== dto.revision)
      throw new ConflictException(
        'Newsletter has changed; reload it before sending',
      );
    if (
      typeof document.subject !== 'string' ||
      !/\S/.test(document.subject) ||
      document.subject.length > 200 ||
      /[\r\n]/.test(document.subject)
    ) {
      throw new BadRequestException('Newsletter subject is invalid');
    }
    return { subject: document.subject, ...renderNewsletter(document.body) };
  }
}
