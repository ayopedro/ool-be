import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  Matches,
  IsOptional,
  IsString,
} from 'class-validator';
import { CursorQueryDto } from '../common/pagination';

export class NotificationsQueryDto extends CursorQueryDto({ max: 50 }) {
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

export class NotificationsOnDto {
  @ApiProperty({
    description:
      'Notifications at all. Off creates none, keeping the choices by type and fellowship.',
  })
  @IsBoolean()
  on!: boolean;
}
