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
    birthMonth: dates.dateOfBirth ? dates.dateOfBirth.getUTCMonth() + 1 : null,
    birthDay: dates.dateOfBirth?.getUTCDate() ?? null,
    ageBand: dates.dateOfBirth ? 'AGE_35_44' : null,
    ageBandSetOn: dates.dateOfBirth ? new Date('2027-01-01T00:00:00Z') : null,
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
  it('checks the wedding date in the database and lets members change their birthday', async () => {
    const { service, updateMany } = setup();
    await service.updateOwn('user', {
      birthday: '05-06',
      ageBand: 'AGE_45_54',
      weddingDate: '2010-03-04',
    });
    const { where, data } = updateMany.mock.calls[0][0] as {
      where: unknown;
      data: Record<string, unknown>;
    };
    // Only the wedding date is set once; the birthday and age range are the member's to change.
    expect(where).toEqual({
      id: 'member',
      AND: [{ OR: [{ weddingDate: null }, { weddingDate: wedding }] }],
    });
    expect(data).toMatchObject({
      birthMonth: 5,
      birthDay: 6,
      ageBand: 'AGE_45_54',
      encryptedDateOfBirth: null,
    });
    expect(data.ageBandSetOn).toBeInstanceOf(Date);
  });

  it('keeps only the birthday and age range from a full date an older app sends', async () => {
    const { service, updateMany } = setup({
      dateOfBirth: null,
      weddingDate: null,
    });
    await service.updateOwn('user', { dateOfBirth: '1990-01-02' });
    const { data } = updateMany.mock.calls[0][0] as {
      data: Record<string, unknown>;
    };
    expect(data).toMatchObject({
      birthMonth: 1,
      birthDay: 2,
      encryptedDateOfBirth: null,
    });
    expect(data.ageBand).toMatch(/^AGE_/);
    expect(JSON.stringify(data)).not.toContain('1990');
  });

  it.each(['02-30', '13-01', '1-2'])(
    'refuses an impossible birthday: %s',
    async (birthday) => {
      const { service } = setup();
      await expect(
        service.updateOwn('user', { birthday }),
      ).rejects.toBeInstanceOf(BadRequestException);
    },
  );

  it('accepts 29 February', async () => {
    const { service, updateMany } = setup();
    await service.updateOwn('user', { birthday: '02-29' });
    expect(updateMany.mock.calls[0][0].data).toMatchObject({
      birthMonth: 2,
      birthDay: 29,
    });
  });

  it.each([{ birthday: null }, { dateOfBirth: null }, { ageBand: null }])(
    'refuses to remove a birthday or age range (%o)',
    async (dto) => {
      const { service, updateMany } = setup();
      await expect(service.updateOwn('user', dto)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(updateMany).not.toHaveBeenCalled();
    },
  );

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

  it.each([{ weddingDate: '2011-03-04' }, { weddingDate: null }])(
    'reports a conflict when an existing date is changed or cleared: %j',
    async (dto) => {
      const { service } = setup();
      await expect(service.updateOwn('user', dto)).rejects.toBeInstanceOf(
        ConflictException,
      );
    },
  );

  it('lets members set an empty wedding date and then locks it', async () => {
    const { service } = setup({ dateOfBirth: null, weddingDate: null });
    await service.updateOwn('user', { weddingDate: '2010-03-04' });
    await expect(
      service.updateOwn('user', { weddingDate: '2011-03-04' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('allows the admin update path to correct the wedding date', async () => {
    const { service, updateMany } = setup();
    await service.updateDates('member', { weddingDate: null });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'member' },
      data: { weddingDate: null },
    });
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

  it('rejects date fields on the ordinary member-edit endpoint, and dates of birth on the admin one', async () => {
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
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
