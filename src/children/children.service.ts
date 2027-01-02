import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ACTIVE_USER } from '../auth/active-user';
import { PrismaService } from '../database/prisma.service';
import { celebrationStartDate } from '../members/celebrations';
import type { CelebrationQueryDto } from '../members/member.dto';
import { childWithoutYear, parseChildDateOfBirth } from './child-age';
import { parseBirthday, utcDay } from '../members/member-birthday';
import { childBirthdays } from './child-birthdays';
import {
  childSelect,
  presentChild,
  type PresentedChild,
} from './child-present';
import type { ChildAgeBand } from '../generated/prisma/enums';
import type {
  AddGuardianDto,
  CreateChildDto,
  UpdateChildDto,
} from './children.dto';

const BAND_ORDER = ['AGE_15_17', 'AGE_11_14', 'AGE_5_10', 'UNDER_5'];

/** Oldest first (grown up first of all), then by first name. */
export function byAge(a: PresentedChild, b: PresentedChild) {
  const rank = (child: PresentedChild) =>
    child.ageBand ? BAND_ORDER.indexOf(child.ageBand) : -1;
  return rank(a) - rank(b) || a.name.localeCompare(b.name);
}

/**
 * The birthday and age range to save. A full date from an older app is turned into those and
 * never stored. Any change leaves nothing to convert from an encrypted date of birth.
 */
function birthDetails(
  dto: { birthday?: string; ageBand?: ChildAgeBand; dateOfBirth?: string },
  now: Date,
) {
  if (dto.dateOfBirth !== undefined)
    return {
      ...childWithoutYear(parseChildDateOfBirth(dto.dateOfBirth, now), now),
      encryptedDateOfBirth: null,
    };
  return {
    ...(dto.birthday !== undefined ? parseBirthday(dto.birthday) : {}),
    ...(dto.ageBand !== undefined
      ? { ageBand: dto.ageBand, ageBandSetOn: utcDay(now) }
      : {}),
    ...(dto.birthday !== undefined || dto.ageBand !== undefined
      ? { encryptedDateOfBirth: null }
      : {}),
  };
}

/** Most children one member can add, to stop mistakes or abuse filling the table. */
const MAX_CHILDREN = 20;

export function cleanName(value: string | undefined, label: string) {
  if (value === undefined) return undefined;
  const name = value.trim();
  if (!name) throw new BadRequestException(`${label} is required`);
  return name;
}

/**
 * Children a parent adds to their own profile. Only the child's guardians reach these:
 * every query is scoped to the signed-in member.
 */
@Injectable()
export class ChildrenService {
  constructor(private readonly prisma: PrismaService) {}

  async memberId(userId: string) {
    const member = await this.prisma.member.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!member) throw new NotFoundException('Member profile not found');
    return member.id;
  }

  /** The child, if this member is one of their guardians. */
  async guarded(memberId: string, childId: string) {
    const child = await this.prisma.child.findFirst({
      where: { id: childId, guardians: { some: { memberId } } },
      select: childSelect,
    });
    if (!child) throw new NotFoundException('Child not found');
    return child;
  }

  async list(userId: string, now = new Date()) {
    const memberId = await this.memberId(userId);
    const children = await this.prisma.child.findMany({
      where: { guardians: { some: { memberId } } },
      select: childSelect,
    });
    return children.map((child) => presentChild(child, now)).sort(byAge);
  }

  /** Upcoming birthdays guardians chose to share with the church, soonest first. */
  async celebrations(
    userId: string,
    query: CelebrationQueryDto,
    now = new Date(),
  ) {
    const member = await this.prisma.member.findUnique({
      where: { userId },
      select: { id: true },
    });
    return childBirthdays(
      this.prisma,
      member?.id ?? null,
      celebrationStartDate(query.from, now),
      query.days,
      { sharedOnly: true },
    );
  }

  async create(userId: string, dto: CreateChildDto, now = new Date()) {
    const memberId = await this.memberId(userId);
    // Their spouse can be the other parent from the start.
    const spouse = dto.withSpouse
      ? await this.prisma.member.findFirst({
          where: {
            spouseId: memberId,
            user: { deletedAt: null, ...ACTIVE_USER },
          },
          select: { id: true },
        })
      : null;
    const count = await this.prisma.childGuardian.count({
      where: { memberId },
    });
    if (count >= MAX_CHILDREN)
      throw new BadRequestException(
        `You can add up to ${MAX_CHILDREN} children`,
      );
    const child = await this.prisma.child.create({
      data: {
        firstName: cleanName(dto.firstName, 'First name') as string,
        lastName: cleanName(dto.lastName, 'Last name') as string,
        ...birthDetails(dto, now),
        gender: dto.gender,
        birthdayShared: dto.birthdayShared ?? false,
        guardians: {
          create: [{ memberId }, ...(spouse ? [{ memberId: spouse.id }] : [])],
        },
      },
      select: childSelect,
    });
    return presentChild(child, now);
  }

  async update(userId: string, childId: string, dto: UpdateChildDto) {
    const memberId = await this.memberId(userId);
    await this.guarded(memberId, childId);
    return this.save(childId, dto);
  }

  /** Changes a child's details. Callers check who may do it. */
  async save(childId: string, dto: UpdateChildDto, now = new Date()) {
    const linked = await this.prisma.child.findUnique({
      where: { id: childId },
      select: { member: { select: { firstName: true } } },
    });
    if (linked?.member)
      throw new ConflictException(
        `${linked.member.firstName} has their own account now, so they keep their details up to date themselves`,
      );
    const child = await this.prisma.child.update({
      where: { id: childId },
      data: {
        firstName: cleanName(dto.firstName, 'First name'),
        lastName: cleanName(dto.lastName, 'Last name'),
        ...birthDetails(dto, now),
        gender: dto.gender,
        birthdayShared: dto.birthdayShared,
      },
      select: childSelect,
    });
    return presentChild(child, now);
  }

  /**
   * Takes the child off this member's profile. When no one else looks after them, the child's
   * record is deleted too.
   */
  async remove(userId: string, childId: string) {
    const memberId = await this.memberId(userId);
    const child = await this.guarded(memberId, childId);
    await this.prisma.$transaction(async (tx) => {
      await tx.childGuardian.delete({
        where: { childId_memberId: { childId, memberId } },
      });
      if (child.guardians.length <= 1)
        await tx.child.delete({ where: { id: childId } });
    });
    return { name: `${child.firstName} ${child.lastName}` };
  }

  /**
   * The parents of the signed-in member, when a parent added them as a child and then gave them
   * their own account. Empty for everyone else.
   */
  async parents(userId: string) {
    const memberId = await this.memberId(userId);
    const record = await this.prisma.child.findUnique({
      where: { memberId },
      select: {
        guardians: {
          orderBy: { createdAt: 'asc' },
          where: { member: { user: { deletedAt: null } } },
          select: {
            member: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                photoUrl: true,
              },
            },
          },
        },
      },
    });
    return (record?.guardians ?? []).map(({ member }) => ({
      memberId: member.id,
      firstName: member.firstName,
      lastName: member.lastName,
      name: `${member.firstName} ${member.lastName}`,
      photoUrl: member.photoUrl,
    }));
  }

  /** Adds another member, such as the other parent, as a guardian. */
  async addGuardian(userId: string, childId: string, dto: AddGuardianDto) {
    const memberId = await this.memberId(userId);
    const child = await this.guarded(memberId, childId);
    if (child.guardians.some(({ member }) => member.id === dto.memberId))
      throw new ConflictException('They already look after this child');
    const other = await this.prisma.member.findFirst({
      where: { id: dto.memberId, user: { deletedAt: null, ...ACTIVE_USER } },
      select: { id: true },
    });
    if (!other) throw new NotFoundException('Member not found');
    await this.prisma.childGuardian.create({
      data: { childId, memberId: other.id },
    });
    return presentChild(await this.guarded(memberId, childId));
  }
}
