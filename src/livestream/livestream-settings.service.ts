import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { LivestreamSettingsDto } from './livestream-settings.dto';

@Injectable()
export class LivestreamSettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async read() {
    const saved = await this.prisma.livestreamSettings.findUnique({
      where: { id: 'livestream' },
      select: { url: true, enabled: true },
    });
    return saved ?? { url: '', enabled: false };
  }

  save(dto: LivestreamSettingsDto) {
    return this.prisma.livestreamSettings.upsert({
      where: { id: 'livestream' },
      create: { id: 'livestream', url: dto.url, enabled: dto.enabled },
      update: { url: dto.url, enabled: dto.enabled },
      select: { url: true, enabled: true },
    });
  }
}
