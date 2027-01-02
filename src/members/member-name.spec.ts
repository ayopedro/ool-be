import { ValidationPipe } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { coupleName } from './celebrations';
import { UpdateOwnMemberDto } from './member.dto';
import { memberName } from './member-name';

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

  it('names a couple in full when either uses a title', () => {
    const bisi = { firstName: 'Sarah', lastName: 'Matthews' };
    expect(coupleName(david, bisi)).toBe(
      'Deacon David Matthews & Sarah Matthews',
    );
    expect(coupleName({ ...david, addressByTitle: false }, bisi)).toBe(
      'David & Sarah Matthews',
    );
  });

  it('accepts a short title of letters, tidied, and no title at all', async () => {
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
    await expect(parse('  Pastor   (Mrs) ')).rejects.toBeDefined();
    await expect(parse('  Dr.  ')).resolves.toMatchObject({ title: 'Dr.' });
    await expect(parse('Very Rev’d')).resolves.toMatchObject({
      title: 'Very Rev’d',
    });
    await expect(parse('   ')).resolves.toMatchObject({ title: null });
    await expect(parse(null)).resolves.toMatchObject({ title: null });
    await expect(parse('x'.repeat(31))).rejects.toBeDefined();
    await expect(parse('<b>Dr</b>')).rejects.toBeDefined();
  });
});
