import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Audit } from '../audit/audit-action.decorator';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import { ChildrenAdminService } from './children-admin.service';
import { AdminChildQueryDto, ChildBirthdayQueryDto } from './children.dto';
import { childList, childPage } from './children.swagger';

@ApiTags('Children')
@Controller('children/admin')
export class ChildrenAdminController {
  constructor(private readonly children: ChildrenAdminService) {}

  @Audit('children_admin_view')
  @Get()
  @AdminScopes('children:read')
  @ApiEnvelope(200, childPage)
  @ApiErrors(400)
  @ApiOperation({
    summary: 'List children for administration',
    description: "Search by the child's or a guardian's name.",
  })
  list(@Query() query: AdminChildQueryDto) {
    return this.children.list(query);
  }

  @Audit('children_admin_view')
  @Get('birthdays')
  @AdminScopes('children:read')
  @ApiEnvelope(200, childList)
  @ApiErrors(400)
  @ApiOperation({ summary: "List children's upcoming birthdays" })
  birthdays(@Query() query: ChildBirthdayQueryDto) {
    return this.children.birthdays(query);
  }
}
