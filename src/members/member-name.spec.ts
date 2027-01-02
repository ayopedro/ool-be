import { ValidationPipe } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { coupleName } from './celebrations';
import { UpdateOwnMemberDto } from './member.dto';
import { memberName } from './member-name';

const ade = {
  firstName: 'Ade',
  lastName: 'Okafor',
  title: 'Deacon',
  addressByTitle: true,
};

describe('member titles', () => {
  it('shows the title only when the member chose to be addressed by it', () => {
    expect(memberName(ade)).toBe('Deacon Ade Okafor');
    expect(memberName({ ...ade, addressByTitle: false })).toBe('Ade Okafor');
    expect(memberName({ ...ade, title: null })).toBe('Ade Okafor');
  });

  it('names a couple in full when either uses a title', () => {
    const bisi = { firstName: 'Bisi', lastName: 'Okafor' };
    expect(coupleName(ade, bisi)).toBe('Deacon Ade Okafor & Bisi Okafor');
    expect(coupleName({ ...ade, addressByTitle: false }, bisi)).toBe(
      'Ade & Bisi Okafor',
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
