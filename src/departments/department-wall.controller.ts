import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Audit } from '../audit/audit-action.decorator';
import type { RequestWithUser } from '../auth/authenticated-request';
import { ApiEnvelope, ApiErrors, nullData } from '../common/swagger-responses';
import { WallPostBodyDto } from '../walls/wall-post.dto';
import { DepartmentWallService } from './department-wall.service';

export class DepartmentWallQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(512)
  cursor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(30)
  limit?: number;
}

export class DepartmentPostDto extends WallPostBodyDto {}

@ApiTags('Department walls')
@Controller('departments')
export class DepartmentWallController {
  constructor(private readonly walls: DepartmentWallService) {}

  @Get(':department/wall')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Your access to a department wall (by id or slug)' })
  @ApiErrors(401, 404)
  access(
    @Req() request: RequestWithUser,
    @Param('department') department: string,
  ) {
    return this.walls.access(request.user, department);
  }

  @Get(':department/posts')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Department wall posts',
    description:
      'Private to the department: its members and leader, and admins with departments:view.',
  })
  @ApiErrors(400, 401, 404)
  posts(
    @Req() request: RequestWithUser,
    @Param('department') department: string,
    @Query() query: DepartmentWallQueryDto,
  ) {
    return this.walls.posts(
      request.user,
      department,
      query.cursor,
      query.limit,
    );
  }

  @Audit('department_post_create')
  @Post(':department/posts')
  @ApiOperation({
    summary: 'Post on a department wall',
    description: 'Members and the leader of the department.',
  })
  @ApiErrors(400, 401, 403, 404)
  create(
    @Req() request: RequestWithUser,
    @Param('department') department: string,
    @Body() dto: DepartmentPostDto,
  ) {
    return this.walls.createPost(request.user, department, dto);
  }

  @Get(':department/posts/:postId/replies')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Replies to a department wall post' })
  @ApiErrors(400, 401, 404)
  replies(
    @Req() request: RequestWithUser,
    @Param('department') department: string,
    @Param('postId', ParseUUIDPipe) postId: string,
    @Query() query: DepartmentWallQueryDto,
  ) {
    return this.walls.replies(request.user, department, postId, query.cursor);
  }

  @Audit('department_reply_create')
  @Post(':department/posts/:postId/replies')
  @ApiOperation({ summary: 'Reply to a department wall post' })
  @ApiErrors(400, 401, 403, 404)
  reply(
    @Req() request: RequestWithUser,
    @Param('department') department: string,
    @Param('postId', ParseUUIDPipe) postId: string,
    @Body() dto: DepartmentPostDto,
  ) {
    return this.walls.createPost(request.user, department, dto, postId);
  }

  @Delete(':department/posts/:postId')
  @Audit('department_post_delete')
  @ApiEnvelope(200, nullData)
  @ApiOperation({
    summary: 'Delete a department wall post or reply',
    description:
      'The author, the department leader, or an admin with departments:edit.',
  })
  @ApiErrors(400, 401, 403, 404)
  remove(
    @Req() request: RequestWithUser,
    @Param('department') department: string,
    @Param('postId', ParseUUIDPipe) postId: string,
  ) {
    return this.walls.deletePost(request.user, department, postId);
  }
}
