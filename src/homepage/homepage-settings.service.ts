import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import type { HomepageSettingsDto } from './homepage-settings.dto';

const ID = 'homepage';
const select = { heroImageUrl: true, heroImageAlt: true } as const;

@Injectable()
export class HomepageSettingsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async read() {
    const saved = await this.prisma.homepageSettings.findUnique({
      where: { id: ID },
      select,
    });
    return saved ?? { heroImageUrl: null, heroImageAlt: null };
  }

  save(dto: HomepageSettingsDto) {
    // Clearing the photo clears its description too.
    const data = {
      heroImageUrl: dto.heroImageUrl,
      heroImageAlt: dto.heroImageUrl === null ? null : dto.heroImageAlt,
    };
    return this.prisma.homepageSettings.upsert({
      where: { id: ID },
      create: { id: ID, ...data },
      update: data,
      select,
    });
  }
}
