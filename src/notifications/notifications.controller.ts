import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Get,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Patch,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import {
  notification,
  notificationPreferences,
  page,
} from '../common/swagger-models';
import type { RequestWithUser } from '../auth/authenticated-request';
import { NotificationType } from '../generated/prisma/client';
import {
  NotificationMuteDto,
  NotificationsOnDto,
  NotificationsQueryDto,
  PushDeviceDto,
  PushDeviceTokenDto,
} from './notifications.dto';
import { NotificationsService } from './notifications.service';
import { PushService } from './push.service';

@ApiTags('Notifications')
@Controller('notifications')
export class NotificationsController {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly push: PushService,
  ) {}

  @Put('devices')
  @HttpCode(204)
  @ApiErrors(400)
  @ApiOperation({
    summary: 'Register this phone for push notifications',
    description:
      'Called by the mobile app after sign-in. A token already registered to someone else moves to the caller.',
  })
  async registerDevice(
    @Req() request: RequestWithUser,
    @Body() dto: PushDeviceDto,
  ) {
    await this.push.register(request.user.id, dto.token, dto.platform);
  }

  @Delete('devices')
  @HttpCode(204)
  @ApiErrors(400)
  @ApiOperation({
    summary: 'Stop push notifications to this phone',
    description: 'Called by the mobile app before signing out.',
  })
  async unregisterDevice(
    @Req() request: RequestWithUser,
    @Body() dto: PushDeviceTokenDto,
  ) {
    await this.push.unregister(request.user.id, dto.token);
  }

  @Get()
  @ApiEnvelope(200, page(notification))
  @ApiErrors(400)
  @ApiOperation({ summary: 'List my notifications' })
  list(@Req() request: RequestWithUser, @Query() query: NotificationsQueryDto) {
    return this.notifications.list(request.user.id, query);
  }

  @Get('preferences')
  @ApiEnvelope(200, notificationPreferences)
  @ApiOperation({ summary: 'Get notification preferences' })
  preferences(@Req() request: RequestWithUser) {
    return this.notifications.preferences(request.user.id);
  }

  @Put('preferences/on')
  @ApiEnvelope(200, notificationPreferences)
  @ApiErrors(400)
  @ApiOperation({ summary: 'Turn all notifications off or on' })
  setNotificationsOn(
    @Req() request: RequestWithUser,
    @Body() dto: NotificationsOnDto,
  ) {
    return this.notifications.setNotificationsOn(request.user.id, dto.on);
  }

  @Put('preferences/types/:type')
  @ApiParam({ name: 'type', enum: NotificationType })
  @ApiEnvelope(200, notificationPreferences)
  @ApiErrors(400)
  @ApiOperation({ summary: 'Set a notification type mute preference' })
  setTypeMute(
    @Req() request: RequestWithUser,
    @Param('type', new ParseEnumPipe(NotificationType)) type: NotificationType,
    @Body() dto: NotificationMuteDto,
  ) {
    return this.notifications.setTypeMute(request.user.id, type, dto.muted);
  }

  @Put('preferences/fellowships/:fellowshipId')
  @ApiEnvelope(200, notificationPreferences)
  @ApiErrors(400, 403)
  @ApiOperation({
    summary: 'Set a fellowship notification mute preference',
    description: 'Requires approved fellowship membership.',
  })
  setFellowshipMute(
    @Req() request: RequestWithUser,
    @Param('fellowshipId', ParseUUIDPipe) fellowshipId: string,
    @Body() dto: NotificationMuteDto,
  ) {
    return this.notifications.setFellowshipMute(
      request.user.id,
      fellowshipId,
      dto.muted,
    );
  }

  @Patch(':id/read')
  @ApiEnvelope(200, notification)
  @ApiErrors(400, 404)
  @ApiOperation({ summary: 'Mark a notification as read' })
  markRead(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notifications.markRead(request.user.id, id);
  }
}
