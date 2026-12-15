import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../database/prisma.service';
import { pageResult, pageWindow } from '../common/pagination';
import { childSelect, presentChild } from './child-present';
import { ChildrenService } from './children.service';
import type {
  AdminChildQueryDto,
  ChildBirthdayQueryDto,
  UpdateChildDto,
} from './children.dto';

/** Children as admins with children:read or children:edit see and correct them. */
@Injectable()
export class ChildrenAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildrenService,
  ) {}

  async list(query: AdminChildQueryDto, now = new Date()) {
    const search = query.search?.trim();
    const contains = (value: string) => ({
      contains: value,
      mode: 'insensitive' as const,
    });
    const where: Prisma.ChildWhereInput = search
      ? {
          OR: [
            { firstName: contains(search) },
            { lastName: contains(search) },
            {
              guardians: {
                some: {
                  member: {
                    OR: [
                      { firstName: contains(search) },
                      { lastName: contains(search) },
                    ],
                  },
                },
              },
            },
          ],
        }
      : {};
    const [children, total] = await this.prisma.$transaction([
      this.prisma.child.findMany({
        where,
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }, { id: 'asc' }],
        ...pageWindow(query),
        select: childSelect,
      }),
      this.prisma.child.count({ where }),
    ]);
    return pageResult(
      children.map((child) => presentChild(child, now)),
      total,
      query,
    );
  }

  /** Children whose birthday falls within the next `days` days, soonest first. */
  async birthdays(query: ChildBirthdayQueryDto, now = new Date()) {
    const children = await this.prisma.child.findMany({ select: childSelect });
    return children
      .map((child) => presentChild(child, now))
      .filter((child) => child.nextBirthday.daysAway <= query.days)
      .sort(
        (a, b) =>
          a.nextBirthday.daysAway - b.nextBirthday.daysAway ||
          a.name.localeCompare(b.name),
      );
  }

  /** Admins can stop sharing a child's birthday, but only a guardian can choose to share it. */
  async update(childId: string, dto: UpdateChildDto) {
    if (dto.birthdayShared === true)
      throw new BadRequestException(
        "Only a child's guardians can share their birthday",
      );
    await this.exists(childId);
    return this.children.save(childId, dto);
  }

  async remove(childId: string) {
    const child = await this.exists(childId);
    await this.prisma.child.delete({ where: { id: childId } });
    return { name: `${child.firstName} ${child.lastName}` };
  }

  private async exists(childId: string) {
    const child = await this.prisma.child.findUnique({
      where: { id: childId },
      select: { firstName: true, lastName: true },
    });
    if (!child) throw new NotFoundException('Child not found');
    return child;
  }
}
