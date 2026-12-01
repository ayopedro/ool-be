import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { UpdateDepartmentDto } from './departments.dto';

async function check(body: object) {
  const dto = plainToInstance(UpdateDepartmentDto, body);
  return { dto, errors: await validate(dto, { whitelist: true }) };
}

describe('UpdateDepartmentDto', () => {
  it('lets a department have no leader', async () => {
    const { dto, errors } = await check({
      leaderName: '  ',
      leaderMemberId: null,
    });
    expect(errors).toEqual([]);
    expect(dto.leaderName).toBe('');
  });

  it('still limits a leader’s name to 200 characters', async () => {
    const { errors } = await check({ leaderName: 'x'.repeat(201) });
    expect(errors.map((error) => error.property)).toEqual(['leaderName']);
  });
});
