import { Test, TestingModule } from '@nestjs/testing';
import {
  Body,
  Controller,
  Get,
  INestApplication,
  Logger,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { IsArray, IsString, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import request from 'supertest';
import { App } from 'supertest/types';
import { vi } from 'vitest';
import { AppModule } from './../src/app.module';
import { PrismaService } from './../src/database/prisma.service';
import { setupSwagger } from './../src/swagger';
import { DocumentUploadInterceptor } from './../src/common/document-upload.interceptor';
import { ApiResponseMetadata } from './../src/common/decorators/api-response-metadata.decorator';
import { IsPublic } from './../src/common/decorators/is-public.decorator';
import { AuthEmailProcessor } from '../src/messaging/auth-email.processor';

class TestDto {
  @IsString()
  name: string;
}

class NestedDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TestDto)
  items: TestDto[];
}

@Controller('validation-test')
@IsPublic()
class ValidationTestController {
  @Post()
  create(@Body() body: TestDto) {
    return { name: body.name, transformed: body instanceof TestDto };
  }

  @Post('nested')
  nested(@Body() body: NestedDto) {
    return body;
  }

  @Post('upload')
  @UseInterceptors(
    new DocumentUploadInterceptor().createInterceptor(
      'document',
      ['application/pdf'],
      null,
      4,
    ),
  )
  upload(@UploadedFile() file: { buffer: Buffer; mimetype: string }) {
    return { contents: file.buffer.toString(), mimetype: file.mimetype };
  }

  @Post('upload-custom')
  @UseInterceptors(
    new DocumentUploadInterceptor().createInterceptor(
      'file',
      ['application/pdf'],
      'PDF files only',
    ),
  )
  uploadCustom(@UploadedFile() file: { buffer: Buffer }) {
    return { size: file.buffer.length };
  }

  @Get('error')
  error() {
    throw new Error('private failure');
  }

  @Get('route/:token')
  route() {
    return 'ok';
  }
}

@Controller('response-test')
@IsPublic()
@ApiResponseMetadata({ message: 'Controller response' })
class ResponseTestController {
  @Get()
  defaultMessage() {
    return 'data';
  }

  @Get('custom')
  @ApiResponseMetadata({ message: 'Route response' })
  customMessage() {
    return 'data';
  }
}

Reflect.defineMetadata(
  'design:paramtypes',
  [TestDto],
  ValidationTestController.prototype,
  'create',
);
Reflect.defineMetadata(
  'design:paramtypes',
  [NestedDto],
  ValidationTestController.prototype,
  'nested',
);

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    vi.stubEnv('DATABASE_URL', 'postgresql://test:test@localhost:5432/ool');
    vi.stubEnv('JWT_ACCESS_SECRET', 'test-access-secret');
    vi.stubEnv('JWT_REFRESH_SECRET', 'test-refresh-secret');
    vi.stubEnv('AUTH_CODE_SECRET', 'test-code-secret');
    vi.stubEnv('GOOGLE_CLIENT_ID', 'test-google-client');
    vi.stubEnv('APP_ENV', 'production');
    vi.stubEnv('MESSAGE_PROVIDER', 'sendgrid');
    vi.stubEnv('MESSAGE_FROM', 'sender@example.test');
    vi.stubEnv('SENDGRID_API_KEY', 'test-provider-key');
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ValidationTestController, ResponseTestController],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(AuthEmailProcessor)
      .useValue({})
      .compile();

    app = moduleFixture.createNestApplication();
    setupSwagger(app);
    await app.init();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect({ message: 'Success', data: 'Hello World!' });
  });

  it('uses response metadata from the route or controller', async () => {
    await request(app.getHttpServer())
      .get('/response-test')
      .expect(200)
      .expect({ message: 'Controller response', data: 'data' });
    await request(app.getHttpServer())
      .get('/response-test/custom')
      .expect(200)
      .expect({ message: 'Route response', data: 'data' });
  });

  it('logs the route without request values', async () => {
    const log = vi.spyOn(app.get(Logger), 'log').mockImplementation(() => {});

    await request(app.getHttpServer())
      .post('/validation-test?token=query-secret')
      .send({ name: 'body-secret' })
      .expect(201);
    await request(app.getHttpServer())
      .get('/validation-test/route/path-secret')
      .expect(200);

    expect(log).toHaveBeenCalledWith(
      'POST /validation-test',
      'RequestInterceptor',
    );
    expect(log).toHaveBeenCalledWith(
      'GET /validation-test/route/:token',
      'RequestInterceptor',
    );
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret');
  });

  it('validates and transforms request DTOs', async () => {
    await request(app.getHttpServer())
      .post('/validation-test')
      .send({ name: 123 })
      .expect(400)
      .expect({
        error: {
          statusCode: 400,
          message: 'Validation failed',
          errors: { name: ['name must be a string'] },
        },
      });

    await request(app.getHttpServer())
      .post('/validation-test')
      .send({ name: 'ool' })
      .expect(201)
      .expect({ message: 'Success', data: { name: 'ool', transformed: true } });
  });

  it('rejects unknown properties and formats nested validation errors', async () => {
    await request(app.getHttpServer())
      .post('/validation-test')
      .send({ name: 'ool', extra: 'private value' })
      .expect(400)
      .expect({
        error: {
          statusCode: 400,
          message: 'Validation failed',
          errors: { extra: ['property extra should not exist'] },
        },
      });

    await request(app.getHttpServer())
      .post('/validation-test/nested')
      .send({ items: [{ name: 123 }] })
      .expect(400)
      .expect({
        error: {
          statusCode: 400,
          message: 'Validation failed',
          errors: { 'items.0.name': ['name must be a string'] },
        },
      });
  });

  it('wraps errors before and inside the request handler', async () => {
    await request(app.getHttpServer())
      .get('/missing')
      .expect(404)
      .expect({ error: { statusCode: 404, message: 'Cannot GET /missing' } });

    await request(app.getHttpServer())
      .get('/validation-test/error')
      .expect(500)
      .expect({ error: { statusCode: 500, message: 'Internal server error' } });
  });

  it('accepts allowed documents in memory and rejects invalid uploads', async () => {
    await request(app.getHttpServer())
      .post('/validation-test/upload')
      .attach('document', Buffer.from('pdf'), {
        filename: 'document.pdf',
        contentType: 'application/pdf',
      })
      .expect(201)
      .expect({
        message: 'Success',
        data: { contents: 'pdf', mimetype: 'application/pdf' },
      });

    await request(app.getHttpServer())
      .post('/validation-test/upload')
      .attach('document', Buffer.from('pdf'), {
        filename: 'document.txt',
        contentType: 'text/plain',
      })
      .expect(400)
      .expect({
        error: {
          statusCode: 400,
          message: 'Please use valid file types: "application/pdf".',
        },
      });

    await request(app.getHttpServer())
      .post('/validation-test/upload')
      .attach('document', Buffer.from('12345'), {
        filename: 'document.pdf',
        contentType: 'application/pdf',
      })
      .expect(413);
  });

  it('uses the supplied error message and permits files without a size limit', async () => {
    await request(app.getHttpServer())
      .post('/validation-test/upload-custom')
      .attach('file', Buffer.from('12345'), {
        filename: 'document.pdf',
        contentType: 'application/pdf',
      })
      .expect(201)
      .expect({ message: 'Success', data: { size: 5 } });

    await request(app.getHttpServer())
      .post('/validation-test/upload-custom')
      .attach('file', Buffer.from('test'), {
        filename: 'document.txt',
        contentType: 'text/plain',
      })
      .expect(400)
      .expect({ error: { statusCode: 400, message: 'PDF files only' } });
  });

  it('serves Swagger documentation for the response envelope', async () => {
    await request(app.getHttpServer()).get('/docs/').expect(200);
    const response = await request(app.getHttpServer())
      .get('/docs-json')
      .expect(200);

    expect(
      response.body.paths['/'].get.responses['200'].content['application/json']
        .schema,
    ).toMatchObject({
      properties: {
        message: { type: 'string' },
        data: { type: 'string' },
      },
    });
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllEnvs();
  });
});
