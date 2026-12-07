import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  Matches,
  IsOptional,
  IsString,
} from 'class-validator';
import { CursorQuery, DEFAULT_PAGE_SIZE, IntQuery } from '../common/pagination';

export class NotificationsQueryDto {
  @CursorQuery()
  cursor?: string;

  @IntQuery({ max: 50, default: DEFAULT_PAGE_SIZE })
  limit?: number;

  @ApiPropertyOptional({
    enum: ['unread', 'read'],
    description: 'Only unread or only read notifications.',
  })
  @IsOptional()
  @IsIn(['unread', 'read'])
  status?: 'unread' | 'read';
}

export class NotificationMuteDto {
  @IsBoolean()
  muted: boolean;
}

/** Expo push tokens look like ExponentPushToken[xxxxxxxx] (or ExpoPushToken[…]). */
export const EXPO_PUSH_TOKEN = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{1,200}\]$/;

export class PushDeviceTokenDto {
  @ApiProperty({ example: 'ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]' })
  @IsString()
  @Matches(EXPO_PUSH_TOKEN, { message: 'token must be an Expo push token' })
  token: string;
}

export class PushDeviceDto extends PushDeviceTokenDto {
  @ApiProperty({ enum: ['ios', 'android'] })
  @IsIn(['ios', 'android'])
  platform: 'ios' | 'android';
}
