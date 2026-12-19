import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Audit } from '../audit/audit-action.decorator';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import { ChildrenAdminService } from './children-admin.service';
import {
  AdminChildQueryDto,
  ChildBirthdayQueryDto,
  UpdateChildDto,
} from './children.dto';
import {
  childList,
  childPage,
  childSchema,
  removedChild,
} from './children.swagger';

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

  @Patch(':id')
  @Audit('child_update')
  @AdminScopes('children:edit')
  @ApiEnvelope(200, childSchema)
  @ApiErrors(400, 404)
  @ApiOperation({ summary: "Correct a child's name or date of birth" })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateChildDto) {
    return this.children.update(id, dto);
  }

  @Delete(':id')
  @Audit('child_remove')
  @AdminScopes('children:edit')
  @ApiEnvelope(200, removedChild)
  @ApiErrors(400, 404)
  @ApiOperation({ summary: 'Delete a child from every guardian’s profile' })
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.children.remove(id);
  }
}
