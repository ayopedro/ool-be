import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import type { ManualType } from '../generated/prisma/client';
import type {
  CreateManualLessonDto,
  UpdateManualLessonDto,
} from './manual.dto';

@Injectable()
export class ManualService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async years(type: ManualType) {
    const years = await this.prisma.manualLesson.findMany({
      where: { type },
      select: { startYear: true },
      distinct: ['startYear'],
      orderBy: { startYear: 'desc' },
    });
    return years.map(({ startYear }) => ({
      startYear,
      endYear: startYear + 1,
      label: `${startYear}/${startYear + 1}`,
    }));
  }

  list(type: ManualType, startYear?: number) {
    return this.prisma.manualLesson.findMany({
      where: { type, ...(startYear === undefined ? {} : { startYear }) },
      omit: { type: true },
      orderBy: [
        { startYear: 'desc' },
        { position: 'asc' },
        { createdAt: 'asc' },
        { id: 'asc' },
      ],
    });
  }

  create(type: ManualType, dto: CreateManualLessonDto) {
    return this.prisma.manualLesson.create({
      data: { ...dto, type },
      omit: { type: true },
    });
  }

  async update(type: ManualType, id: string, dto: UpdateManualLessonDto) {
    return this.prisma.$transaction(async (tx) => {
      const result = await tx.manualLesson.updateMany({
        where: { id, type },
        data: dto,
      });
      if (!result.count) throw new NotFoundException('Lesson not found');
      return tx.manualLesson.findUniqueOrThrow({
        where: { id },
        omit: { type: true },
      });
    });
  }

  async remove(type: ManualType, id: string) {
    const result = await this.prisma.manualLesson.deleteMany({
      where: { id, type },
    });
    if (!result.count) throw new NotFoundException('Lesson not found');
  }
}
