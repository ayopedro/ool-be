import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { pageResult, pageWindow } from '../common/pagination';
import { childSelect, presentChild } from './child-present';
import { families, matchFamilies } from './families';
import { ChildrenService } from './children.service';
import type { AdminChildQueryDto, ChildBirthdayQueryDto } from './children.dto';

/** Families and children, for admins with children:read. Only parents change or remove children. */
@Injectable()
export class ChildrenAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly children: ChildrenService,
  ) {}

  /** Families, with their children, a page at a time. */
  async families(query: AdminChildQueryDto, now = new Date()) {
    const list = matchFamilies(await families(this.prisma, now), query.search);
    const { skip, take } = pageWindow(query);
    return pageResult(list.slice(skip, skip + take), list.length, query);
  }

  /** Children whose birthday falls within the next `days` days, soonest first. */
  async birthdays(query: ChildBirthdayQueryDto, now = new Date()) {
    const children = await this.prisma.child.findMany({ select: childSelect });
    return children
      .map((child) => presentChild(child, now))
      .flatMap((child) =>
        child.nextBirthday && child.nextBirthday.daysAway <= query.days
          ? [{ ...child, nextBirthday: child.nextBirthday }]
          : [],
      )
      .sort(
        (a, b) =>
          a.nextBirthday.daysAway - b.nextBirthday.daysAway ||
          a.name.localeCompare(b.name),
      );
  }
}
