import { ValidationPipe } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { CreateAnnouncementDto, UpdateAnnouncementDto } from './content.dto';

const pipe = new ValidationPipe({
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
});

describe.each([CreateAnnouncementDto, UpdateAnnouncementDto])(
  '%s announcement time validation',
  (metatype) => {
    const validate = (time?: unknown) =>
      pipe.transform(
        { title: 'News', body: '', ...(time === undefined ? {} : { time }) },
        { type: 'body', metatype },
      );

    it.each(['00:00', '09:30', '23:59', null, undefined])(
      'accepts %j',
      async (time) => {
        expect((await validate(time)).time).toBe(time);
      },
    );

    it.each([
      '',
      '24:00',
      '12:60',
      '9:30',
      '09:30:00',
      '09:30Z',
      '09:30\n',
      930,
    ])('rejects %j', async (time) => {
      await expect(validate(time)).rejects.toMatchObject({ status: 400 });
    });
  },
);
