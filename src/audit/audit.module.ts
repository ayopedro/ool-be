import { Logger, Module } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { AuditController } from './audit.controller';
import { AuditService } from './audit.service';

@Module({
  controllers: [AuditController],
  providers: [
    {
      provide: AuditService,
      useFactory: (prisma: PrismaService, logger: Logger) =>
        new AuditService(prisma, logger),
      inject: [PrismaService, Logger],
    },
  ],
  exports: [AuditService],
})
export class AuditModule {}
