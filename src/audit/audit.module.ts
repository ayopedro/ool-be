import { Logger, Module } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { ActivityController } from './activity.controller';
import { AuditController } from './audit.controller';
import { AuditService } from './audit.service';

@Module({
  controllers: [AuditController, ActivityController],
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
