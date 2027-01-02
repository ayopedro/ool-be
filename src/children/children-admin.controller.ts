import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Audit } from '../audit/audit-action.decorator';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import { ChildrenAdminService } from './children-admin.service';
import { AdminChildQueryDto, ChildBirthdayQueryDto } from './children.dto';
import { childList, familyPage } from './children.swagger';

@ApiTags('Children')
@Controller('children/admin')
export class ChildrenAdminController {
  constructor(private readonly children: ChildrenAdminService) {}

  @Audit('children_admin_view')
  @Get('families')
  @AdminScopes('children:read')
  @ApiEnvelope(200, familyPage)
  @ApiErrors(400)
  @ApiOperation({
    summary: 'List families, with their children',
    description:
      'Everyone joined by a confirmed spouse link or a child they both look after. Search by any parent’s or child’s name.',
  })
  families(@Query() query: AdminChildQueryDto) {
    return this.children.families(query);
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
