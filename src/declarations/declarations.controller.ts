import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Audit } from '../audit/audit-action.decorator';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { array, object } from '../common/swagger-models';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import {
  DeclarationDto,
  DeclarationOrderDto,
  UpdateDeclarationDto,
} from './declarations.dto';
import { DeclarationsService } from './declarations.service';

const declaration = object({
  id: { type: 'string', format: 'uuid' },
  title: { type: 'string' },
  body: { type: 'string' },
  updatedAt: { type: 'string', format: 'date-time' },
});

@ApiTags('Declarations')
@Controller('declarations')
export class DeclarationsController {
  constructor(private readonly declarations: DeclarationsService) {}

  @Get()
  @IsPublic()
  @Header('Cache-Control', 'public, max-age=60')
  @ApiOperation({
    summary: 'The church’s declarations, in order',
    description: 'For the website’s Declarations page.',
  })
  @ApiEnvelope(200, array(declaration))
  list() {
    return this.declarations.list();
  }

  @Post()
  @Audit('declaration_create')
  @AdminScopes('declarations:manage')
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Add a declaration',
    description: 'Requires declarations:manage. It goes at the end.',
  })
  @ApiEnvelope(201, declaration)
  @ApiErrors(400, 401, 403)
  create(@Body() dto: DeclarationDto) {
    return this.declarations.create(dto);
  }

  @Put('order')
  @Audit('declaration_reorder')
  @AdminScopes('declarations:manage')
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Change the order of the declarations',
    description: 'Send every declaration id once, in the new order.',
  })
  @ApiEnvelope(200, array(declaration))
  @ApiErrors(400, 401, 403)
  reorder(@Body() dto: DeclarationOrderDto) {
    return this.declarations.reorder(dto);
  }

  @Patch(':id')
  @Audit('declaration_update')
  @AdminScopes('declarations:manage')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Edit a declaration' })
  @ApiEnvelope(200, declaration)
  @ApiErrors(400, 401, 403, 404)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDeclarationDto,
  ) {
    return this.declarations.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(200)
  @Audit('declaration_delete')
  @AdminScopes('declarations:manage')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Remove a declaration' })
  @ApiEnvelope(200, object({ deleted: { type: 'boolean' } }))
  @ApiErrors(401, 403, 404)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.declarations.remove(id);
  }
}
