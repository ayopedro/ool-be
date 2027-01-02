import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import { MemberService } from './member.service';
import { coupleName } from './celebrations';
import { UpdateOwnMemberDto } from './member.dto';
import { greetingName, memberName } from './member-name';

const david = {
  firstName: 'David',
  lastName: 'Matthews',
  title: 'Deacon',
  addressByTitle: true,
};

describe('member titles', () => {
  it('shows the title only when the member chose to be addressed by it', () => {
    expect(memberName(david)).toBe('Deacon David Matthews');
    expect(memberName({ ...david, addressByTitle: false })).toBe(
      'David Matthews',
    );
    expect(memberName({ ...david, title: null })).toBe('David Matthews');
  });

  it('greets them in emails with their title and first name when they chose it', () => {
    expect(greetingName(david)).toBe('Deacon David');
    expect(greetingName({ ...david, addressByTitle: false })).toBe('David');
    expect(greetingName({ ...david, title: null })).toBe('David');
  });

  it('names a couple in full when either uses a title', () => {
    const bisi = { firstName: 'Sarah', lastName: 'Matthews' };
    expect(coupleName(david, bisi)).toBe(
      'Deacon David Matthews & Sarah Matthews',
    );
    expect(coupleName({ ...david, addressByTitle: false }, bisi)).toBe(
      'David & Sarah Matthews',
    );
  });

  it('accepts only a title from the list, or none', async () => {
    const pipe = new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    });
    const parse = (title: unknown) =>
      pipe.transform(
        { title },
        { type: 'body', metatype: UpdateOwnMemberDto },
      ) as Promise<UpdateOwnMemberDto>;
    await expect(parse('Deaconess')).resolves.toMatchObject({
      title: 'Deaconess',
    });
    await expect(parse(null)).resolves.toMatchObject({ title: null });
    await expect(parse('Very Rev’d')).rejects.toBeDefined();
    await expect(parse('')).rejects.toBeDefined();
  });

  describe('being addressed by a title', () => {
    function setup(title: string | null) {
      const updateMany = vi.fn().mockResolvedValue({ count: 1 });
      const prisma = {
        member: {
          findUnique: vi.fn().mockResolvedValue({ id: 'm1', title }),
          findUniqueOrThrow: vi.fn().mockResolvedValue({
            id: 'm1',
            firstName: 'David',
            lastName: 'Matthews',
            title,
            addressByTitle: false,
            user: { email: 'd@example.test' },
          }),
          updateMany,
        },
      } as unknown as PrismaService;
      return { service: new MemberService(prisma), updateMany };
    }

    it('needs a title, saved already or sent with it', async () => {
      await expect(
        setup(null).service.updateOwn('u1', { addressByTitle: true }),
      ).rejects.toBeInstanceOf(BadRequestException);
      const sent = setup(null);
      await sent.service
        .updateOwn('u1', { title: 'Elder', addressByTitle: true })
        .catch(() => undefined);
      expect(sent.updateMany.mock.calls[0][0].data).toMatchObject({
        title: 'Elder',
        addressByTitle: true,
      });
      const saved = setup('Dr');
      await saved.service
        .updateOwn('u1', { addressByTitle: true })
        .catch(() => undefined);
      expect(saved.updateMany).toHaveBeenCalled();
    });

    it('turns off when the title is removed', async () => {
      const { service, updateMany } = setup('Dr');
      await service.updateOwn('u1', { title: null }).catch(() => undefined);
      expect(updateMany.mock.calls[0][0].data).toMatchObject({
        title: null,
        addressByTitle: false,
      });
    });
  });
});
