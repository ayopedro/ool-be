import {
  BadRequestException,
  ConflictException,
  ValidationPipe,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { SCOPES_KEY } from '../common/decorators/scopes.decorator';
import { ADMIN_ONLY_KEY } from '../common/decorators/admin-scopes.decorator';
import { MemberController } from './member.controller';
import { UpdateMemberDatesDto, UpdateMemberDto } from './member.dto';
import { MemberService } from './member.service';
import { openBirthDate, sealBirthDate } from '../personal-data/birth-date';

const birth = new Date('1990-01-02T00:00:00Z');
const wedding = new Date('2010-03-04T00:00:00Z');

function setup(
  dates: { dateOfBirth: Date | null; weddingDate: Date | null } = {
    dateOfBirth: birth,
    weddingDate: wedding,
  },
) {
  const member = {
    id: 'member',
    firstName: 'Ada',
    lastName: 'Smith',
    phone: null,
    gender: 'UNSPECIFIED',
    ...sealBirthDate(dates.dateOfBirth),
    weddingDate: dates.weddingDate,
    celebrationsVisible: false,
    emailVisible: true,
    phoneVisible: true,
    user: {
      email: 'ada@example.test',
      isActive: true,
      emailVerified: true,
      isSuspended: false,
      lastLogin: null,
    },
  };
  const updateMany = vi.fn().mockImplementation(
    ({
      where,
      data,
    }: {
      where: {
        AND?: (Record<string, unknown> & { OR?: Record<string, unknown>[] })[];
      };
      data: Record<string, unknown>;
    }) => {
      const same = (actual: unknown, expected: unknown) =>
        actual instanceof Date || expected instanceof Date
          ? (actual as Date | null)?.getTime() ===
            (expected as Date | null)?.getTime()
          : actual === expected;
      const matches = (where.AND ?? []).every((check) =>
        (check.OR ?? [check]).some((condition) =>
          Object.entries(condition).every(([field, expected]) =>
            same(member[field as keyof typeof member], expected),
          ),
        ),
      );
      if (!matches) return { count: 0 };
      Object.assign(member, data);
      return { count: 1 };
    },
  );
  const prisma = {
    member: {
      findUnique: vi.fn().mockResolvedValue(member),
      findUniqueOrThrow: vi.fn().mockResolvedValue(member),
      updateMany,
    },
  } as unknown as PrismaService;
  return { service: new MemberService(prisma), updateMany };
}

describe('member special dates', () => {
  it('atomically permits unset or unchanged dates when updating a profile', async () => {
    const { service, updateMany } = setup();
    await service.updateOwn('user', {
      dateOfBirth: '1990-01-02',
      weddingDate: '2010-03-04',
    });
    // The same date of birth again is dropped; the wedding date is checked in the database.
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'member',
          AND: [{ OR: [{ weddingDate: null }, { weddingDate: wedding }] }],
        },
      }),
    );
    const { data } = updateMany.mock.calls[0][0] as {
      data: Record<string, unknown>;
    };
    expect(data).not.toHaveProperty('encryptedDateOfBirth');
  });

  it('only sets an empty date of birth, and stores it encrypted', async () => {
    const { service, updateMany } = setup({
      dateOfBirth: null,
      weddingDate: null,
    });
    await service.updateOwn('user', { dateOfBirth: '1990-01-02' });
    const { where, data } = updateMany.mock.calls[0][0] as {
      where: unknown;
      data: Record<string, unknown>;
    };
    expect(where).toEqual({
      id: 'member',
      AND: [{ encryptedDateOfBirth: null, dateOfBirth: null }],
    });
    expect(data).toMatchObject({
      birthMonth: 1,
      birthDay: 2,
      dateOfBirth: null,
    });
    expect(String(data.encryptedDateOfBirth)).not.toContain('1990');
    expect(openBirthDate(data.encryptedDateOfBirth as string)).toEqual(birth);
  });

  it('keeps their gender when a member tries to clear it', async () => {
    const { service, updateMany } = setup();
    await service.updateOwn('user', {
      gender: 'UNSPECIFIED',
      phone: null,
    } as never);
    const { data } = updateMany.mock.calls[0][0] as {
      data: Record<string, unknown>;
    };
    expect(data).not.toHaveProperty('gender');
    expect(data).toHaveProperty('phone', null);
  });

  it('lets a member give their gender once', async () => {
    const { service, updateMany } = setup();
    await service.updateOwn('user', { gender: 'MALE' } as never);
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ gender: 'MALE' }),
      }),
    );
    // Saving the same gender again (as the profile form does) is fine.
    await service.updateOwn('user', { gender: 'MALE' } as never);
  });

  it('refuses to let a member change their gender once given', async () => {
    const { service } = setup();
    await service.updateOwn('user', { gender: 'MALE' } as never);
    await expect(
      service.updateOwn('user', { gender: 'FEMALE' } as never),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it.each([
    { dateOfBirth: '1991-01-02' },
    { weddingDate: '2011-03-04' },
    { dateOfBirth: null },
    { weddingDate: null },
  ])(
    'reports a conflict when an existing date is changed or cleared: %j',
    async (dto) => {
      const { service } = setup();
      await expect(service.updateOwn('user', dto)).rejects.toBeInstanceOf(
        ConflictException,
      );
    },
  );

  it('lets members set previously empty dates and then locks them', async () => {
    const { service } = setup({ dateOfBirth: null, weddingDate: null });
    await service.updateOwn('user', {
      dateOfBirth: '1990-01-02',
      weddingDate: '2010-03-04',
    });
    await expect(
      service.updateOwn('user', { dateOfBirth: null }),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.updateOwn('user', { weddingDate: '2011-03-04' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('allows the admin update path to correct dates', async () => {
    const { service, updateMany } = setup();
    await service.updateDates('member', {
      dateOfBirth: '1991-01-02',
      weddingDate: null,
    });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'member' },
      data: expect.objectContaining({
        birthMonth: 1,
        birthDay: 2,
        dateOfBirth: null,
        weddingDate: null,
      }),
    });
    const { data } = updateMany.mock.calls[0][0] as {
      data: { encryptedDateOfBirth: string };
    };
    expect(openBirthDate(data.encryptedDateOfBirth)).toEqual(
      new Date('1991-01-02T00:00:00Z'),
    );
  });

  it('requires the dedicated scope for reading and correcting dates', () => {
    expect(
      Reflect.getMetadata(SCOPES_KEY, MemberController.prototype.adminDates),
    ).toEqual(['member:dates:edit']);
    expect(
      Reflect.getMetadata(
        SCOPES_KEY,
        MemberController.prototype.updateAdminDates,
      ),
    ).toEqual(['member:dates:edit']);
    expect(
      Reflect.getMetadata(
        ADMIN_ONLY_KEY,
        MemberController.prototype.updateAdminDates,
      ),
    ).toBe(true);
  });

  it('rejects date fields on the ordinary member-edit endpoint', async () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
    });
    await expect(
      pipe.transform(
        { dateOfBirth: '1990-01-02' },
        { type: 'body', metatype: UpdateMemberDto },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      pipe.transform(
        { dateOfBirth: '1990-01-02' },
        { type: 'body', metatype: UpdateMemberDatesDto },
      ),
    ).resolves.toMatchObject({ dateOfBirth: '1990-01-02' });
  });
});
