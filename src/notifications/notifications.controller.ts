import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Patch,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { RequestWithUser } from '../auth/authenticated-request';
import { NotificationType } from '../generated/prisma/client';
import {
  NotificationMuteDto,
  NotificationsQueryDto,
} from './notifications.dto';
import { NotificationsService } from './notifications.service';

@ApiTags('Notifications')
@Controller('notifications')
export class NotificationsController {
  constructor(
    @Inject(NotificationsService)
    private readonly notifications: NotificationsService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List my notifications' })
  list(@Req() request: RequestWithUser, @Query() query: NotificationsQueryDto) {
    return this.notifications.list(request.user.id, query);
  }

  @Get('preferences')
  @ApiOperation({ summary: 'Get notification preferences' })
  preferences(@Req() request: RequestWithUser) {
    return this.notifications.preferences(request.user.id);
  }

  @Put('preferences/types/:type')
  @ApiOperation({ summary: 'Set a notification type mute preference' })
  setTypeMute(
    @Req() request: RequestWithUser,
    @Param('type', new ParseEnumPipe(NotificationType)) type: NotificationType,
    @Body() dto: NotificationMuteDto,
  ) {
    return this.notifications.setTypeMute(request.user.id, type, dto.muted);
  }

  @Put('preferences/fellowships/:fellowshipId')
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
  @ApiOperation({ summary: 'Mark a notification as read' })
  markRead(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notifications.markRead(request.user.id, id);
  }
}
