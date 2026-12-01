import {
  BadRequestException,
  INestApplication,
  Logger,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppUtilities } from '../common/app.utilities';
import { HttpExceptionFilter } from '../common/http-exception.filter';
import { MemberController } from './member.controller';
import { UpdateMemberDto, UpdateOwnMemberDto } from './member.dto';
import { MemberService } from './member.service';

const pipe = new ValidationPipe({
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
  validationError: { target: false, value: false },
  exceptionFactory: (errors = []) =>
    new BadRequestException({
      message: 'Validation failed',
      errors: AppUtilities.formatValidationErrors(errors),
    }),
});

describe.each([UpdateMemberDto, UpdateOwnMemberDto])(
  '%s phone validation',
  (metatype) => {
    const validate = (body: object) =>
      pipe.transform(body, { type: 'body', metatype });

    it.each([
      ['07911 123456', '+447911123456'],
      ['  +1 (202) 555-0123  ', '+12025550123'],
    ])('normalizes %s to %s', async (input, expected) => {
      expect(await validate({ phone: input })).toMatchObject({
        phone: expected,
      });
    });

    it('preserves omission and null', async () => {
      expect((await validate({})).phone).toBeUndefined();
      expect(await validate({ phone: null })).toMatchObject({ phone: null });
    });

    it.each([
      '',
      '   ',
      '123',
      '+1 202 555 0123 ext 123',
      'Call +1 202 555 0123',
      `${' '.repeat(30)}07700900123`,
      123,
      {},
    ])('rejects invalid input %j with a field error', async (phone) => {
      await expect(validate({ phone })).rejects.toMatchObject({
        response: {
          message: 'Validation failed',
          errors: { phone: ['phone must be a valid phone number'] },
        },
      });
    });
  },
);

describe('member phone HTTP contract', () => {
  let app: INestApplication;

  beforeAll(async () => {
    Reflect.defineMetadata(
      'design:paramtypes',
      [MemberService],
      MemberController,
    );
    Reflect.defineMetadata(
      'design:paramtypes',
      [Object, UpdateOwnMemberDto],
      MemberController.prototype,
      'updateOwn',
    );
    Reflect.defineMetadata(
      'design:paramtypes',
      [Object, String, UpdateMemberDto],
      MemberController.prototype,
      'update',
    );
    const module = await Test.createTestingModule({
      controllers: [MemberController],
      providers: [
        {
          provide: MemberService,
          useValue: {
            updateOwn: (_id: string, dto: UpdateOwnMemberDto) => dto,
            update: (_id: string, dto: UpdateMemberDto) => dto,
          },
        },
      ],
    }).compile();
    app = module.createNestApplication();
    app.use((req: { user?: object }, _res: unknown, next: () => void) => {
      req.user = { id: 'user-id', roles: [{ name: 'admin' }] };
      next();
    });
    app.useGlobalPipes(pipe);
    app.useGlobalFilters(new HttpExceptionFilter(new Logger()));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it.each(['/members/me', '/members/admin/member-id'])(
    'normalizes and rejects phone values at %s',
    async (path) => {
      const valid = await request(app.getHttpServer())
        .patch(path)
        .send({ phone: '07911 123456' })
        .expect(200);
      expect(valid.body.phone).toBe('+447911123456');
      const invalid = await request(app.getHttpServer())
        .patch(path)
        .send({ phone: '123' })
        .expect(400);
      expect(invalid.body).toEqual({
        error: {
          statusCode: 400,
          message: 'Validation failed',
          errors: { phone: ['phone must be a valid phone number'] },
        },
      });
    },
  );
});
