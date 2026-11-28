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
import type { RequestWithUser } from '../auth/authenticated-request';
import { NotificationType } from '../generated/prisma/client';
import {
  NotificationMuteDto,
  NotificationsQueryDto,
} from './notifications.dto';
import { NotificationsService } from './notifications.service';

@Controller('notifications')
export class NotificationsController {
  constructor(
    @Inject(NotificationsService)
    private readonly notifications: NotificationsService,
  ) {}

  @Get()
  list(@Req() request: RequestWithUser, @Query() query: NotificationsQueryDto) {
    return this.notifications.list(request.user.id, query);
  }

  @Get('preferences')
  preferences(@Req() request: RequestWithUser) {
    return this.notifications.preferences(request.user.id);
  }

  @Put('preferences/types/:type')
  setTypeMute(
    @Req() request: RequestWithUser,
    @Param('type', new ParseEnumPipe(NotificationType)) type: NotificationType,
    @Body() dto: NotificationMuteDto,
  ) {
    return this.notifications.setTypeMute(request.user.id, type, dto.muted);
  }

  @Put('preferences/fellowships/:fellowshipId')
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
  markRead(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notifications.markRead(request.user.id, id);
  }
}
