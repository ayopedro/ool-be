import {
  Controller,
  DefaultValuePipe,
  Get,
  Inject,
  ParseIntPipe,
  Query,
} from '@nestjs/common';
import { Scopes } from '../common/decorators/scopes.decorator';
import { AuditService } from './audit.service';

@Controller('audit')
@Scopes('audit:read')
export class AuditController {
  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  @Get()
  list(
    @Query('limit', new DefaultValuePipe(50), ParseIntPipe)
    limit: number | undefined,
    @Query('offset', new DefaultValuePipe(0), ParseIntPipe)
    offset: number | undefined,
  ) {
    return this.audit.list(limit ?? 50, offset ?? 0);
  }
}
