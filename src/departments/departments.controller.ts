import {
  ForbiddenException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Audit } from '../audit/audit-action.decorator';
import type { RequestWithUser } from '../auth/authenticated-request';
import { IsPublic } from '../common/decorators/is-public.decorator';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { ApiEnvelope, ApiErrors, nullData } from '../common/swagger-responses';
import {
  array,
  department,
  departmentDetail,
  departmentMembership,
  departmentEligibleLeader,
  publicDepartment,
} from '../common/swagger-models';
import {
  CreateDepartmentDto,
  DepartmentListQuery,
  UpdateDepartmentDto,
} from './departments.dto';
import { DepartmentsService } from './departments.service';
import { ContentService } from '../content/content.service';
import { CreateEventDto, UpdateEventDto } from '../content/content.dto';

@ApiTags('Departments')
@Controller('departments')
export class DepartmentsController {
  constructor(
    private readonly departments: DepartmentsService,
    private readonly content: ContentService,
  ) {}

  @Get('public')
  @IsPublic()
  @ApiEnvelope(200, array(publicDepartment))
  @ApiOperation({ summary: 'List public departments' })
  listPublic() {
    return this.departments.listPublic();
  }

  @Get('public/:slug')
  @IsPublic()
  @ApiEnvelope(200, publicDepartment)
  @ApiErrors(404)
  @ApiOperation({ summary: 'Get a public department by slug' })
  getPublic(@Param('slug') slug: string) {
    return this.departments.getPublic(slug);
  }

  @Get('eligible-leaders')
  @AdminScopes('departments:create')
  @ApiEnvelope(200, array(departmentEligibleLeader))
  @ApiErrors(403)
  @ApiOperation({ summary: 'List eligible department leaders' })
  listEligibleLeaders() {
    return this.departments.listEligibleLeaders();
  }

  @Get()
  @ApiEnvelope(200, array(department))
  @ApiErrors(400, 403)
  @ApiOperation({
    summary: 'List departments',
    description:
      'Users without departments:view see only their own active departments; listing archived departments requires that scope.',
  })
  list(@Req() req: RequestWithUser, @Query() query: DepartmentListQuery) {
    return this.departments.list(req.user, query.archived === 'true');
  }

  @Get('mine')
  @ApiEnvelope(200, array(department))
  @ApiOperation({
    summary: 'List my departments',
    description: 'Active departments the current user belongs to or leads.',
  })
  mine(@Req() req: RequestWithUser) {
    return this.departments.mine(req.user);
  }

  @Get('my-requests')
  @ApiOperation({
    summary: 'Departments I have asked to join',
    description: 'Pending requests, newest first.',
  })
  myRequests(@Req() req: RequestWithUser) {
    return this.departments.myRequests(req.user);
  }

  @Get(':id')
  @ApiEnvelope(200, departmentDetail)
  @ApiErrors(400, 404)
  @ApiOperation({
    summary: 'Get a department by ID',
    description:
      'Without departments:view, only active departments the user belongs to are visible.',
  })
  get(@Req() req: RequestWithUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.departments.get(req.user, { id });
  }

  @Get('by-slug/:slug')
  @ApiEnvelope(200, departmentDetail)
  @ApiErrors(404)
  @ApiOperation({
    summary: 'Get a department by slug',
    description:
      'Without departments:view, only active departments the user belongs to are visible.',
  })
  getBySlug(@Req() req: RequestWithUser, @Param('slug') slug: string) {
    return this.departments.get(req.user, { slug });
  }

  @Post()
  @Audit('department_create')
  @ApiEnvelope(201, department)
  @ApiErrors(400, 409)
  @ApiOperation({ summary: 'Create a department' })
  @AdminScopes('departments:create')
  create(@Body() dto: CreateDepartmentDto) {
    return this.departments.create(dto);
  }

  @Patch(':id')
  @Audit('department_update')
  @ApiEnvelope(200, department)
  @ApiErrors(400, 404, 409)
  @ApiOperation({ summary: 'Update a department' })
  @AdminScopes('departments:edit')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDepartmentDto,
  ) {
    return this.departments.update(id, dto);
  }

  @Put(':id/archive')
  @Audit('department_archive')
  @ApiEnvelope(200, department)
  @ApiErrors(400, 404)
  @ApiOperation({ summary: 'Archive a department' })
  @AdminScopes('departments:archive')
  archive(@Param('id', ParseUUIDPipe) id: string) {
    return this.departments.setArchived(id, true);
  }

  @Delete(':id')
  @HttpCode(200)
  @Audit('department_delete')
  @ApiEnvelope(200, nullData)
  @ApiErrors(400, 404)
  @ApiOperation({ summary: 'Permanently delete a department' })
  @AdminScopes('departments:delete')
  async remove(
    @Req() req: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    req.auditTarget = await this.departments.remove(id);
    return null;
  }

  @Put(':id/restore')
  @Audit('department_restore')
  @ApiEnvelope(200, department)
  @ApiErrors(400, 404)
  @ApiOperation({ summary: 'Restore a department' })
  @AdminScopes('departments:archive')
  restore(@Param('id', ParseUUIDPipe) id: string) {
    return this.departments.setArchived(id, false);
  }

  @Get(':id/events')
  @ApiOperation({
    summary: 'Upcoming events a department has created',
    description: 'For its members, leader and admins who can view departments.',
  })
  @ApiErrors(400, 403)
  async events(
    @Req() req: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    if (!(await this.departments.canSeeEvents(req.user, id)))
      throw new ForbiddenException();
    return this.content.scopedEvents({ departmentId: id });
  }

  @Post(':id/events')
  @Audit('event_create')
  @ApiOperation({
    summary: 'Create an event for a department',
    description:
      'For the department leader, and admins who edit departments or manage events. Reminders go to the department’s members.',
  })
  @ApiErrors(400, 403, 404)
  async createEvent(
    @Req() req: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateEventDto,
  ) {
    await this.departments.requireEventManager(req.user, id);
    return this.content.createScopedEvent({ departmentId: id }, dto);
  }

  @Patch(':id/events/:eventId')
  @Audit('event_update')
  @ApiOperation({ summary: 'Update a department’s event' })
  @ApiErrors(400, 403, 404)
  async updateEvent(
    @Req() req: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() dto: UpdateEventDto,
  ) {
    await this.departments.requireEventManager(req.user, id);
    return this.content.updateScopedEvent({ departmentId: id }, eventId, dto);
  }

  @Audit('department_event_delete')
  @Delete(':id/events/:eventId')
  @HttpCode(200)
  @ApiOperation({ summary: 'Delete a department’s event' })
  @ApiErrors(400, 403, 404)
  async deleteEvent(
    @Req() req: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
  ) {
    await this.departments.requireEventManager(req.user, id);
    await this.content.deleteScopedEvent({ departmentId: id }, eventId);
    return null;
  }

  @Audit('department_join_request')
  @Post(':id/join')
  @ApiErrors(400, 403, 404, 409)
  @ApiOperation({
    summary: 'Ask to join a public department',
    description: 'The department leader is told and can approve or decline.',
  })
  requestToJoin(
    @Req() req: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.departments.requestToJoin(req.user, id);
  }

  @Audit('department_join_cancel')
  @Delete(':id/join')
  @HttpCode(200)
  @ApiErrors(400, 403)
  @ApiOperation({ summary: 'Cancel your request to join a department' })
  cancelRequest(
    @Req() req: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.departments.cancelRequest(req.user, id);
  }

  @Get(':id/requests')
  @ApiErrors(400, 403, 404)
  @ApiOperation({
    summary: 'Requests to join a department',
    description:
      'For the department leader and admins who manage department members.',
  })
  requests(
    @Req() req: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.departments.requests(req.user, id);
  }

  @Post(':id/requests/:memberId/approve')
  @Audit('department_member_add')
  @ApiErrors(400, 403, 404)
  @ApiOperation({ summary: 'Approve a request to join a department' })
  approveRequest(
    @Req() req: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
  ) {
    return this.departments.approveRequest(req.user, id, memberId);
  }

  @Audit('department_request_decline')
  @Delete(':id/requests/:memberId')
  @HttpCode(200)
  @ApiErrors(400, 403, 404)
  @ApiOperation({ summary: 'Decline a request to join a department' })
  declineRequest(
    @Req() req: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
  ) {
    return this.departments.declineRequest(req.user, id, memberId);
  }

  @Put(':id/members/:memberId')
  @Audit('department_member_add')
  @ApiEnvelope(200, departmentMembership)
  @ApiErrors(400, 404, 409)
  @ApiOperation({ summary: 'Add a department member' })
  @AdminScopes('departments:manage-members')
  addMember(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
  ) {
    return this.departments.addMember(id, memberId);
  }

  @Delete(':id/members/:memberId')
  @Audit('department_member_remove')
  @ApiEnvelope(200, departmentMembership)
  @ApiErrors(400, 404, 409)
  @ApiOperation({ summary: 'Remove a department member' })
  @HttpCode(200)
  @AdminScopes('departments:manage-members')
  removeMember(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('memberId', ParseUUIDPipe) memberId: string,
  ) {
    return this.departments.removeMember(id, memberId);
  }
}
