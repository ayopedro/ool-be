import { Module } from '@nestjs/common';
import { FellowshipsController } from './fellowships.controller';
import { FellowshipsService } from './fellowships.service';
import {
  FellowshipManualController,
  SundaySchoolManualController,
} from './manual.controller';
import { ManualService } from './manual.service';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [NotificationsModule],
  controllers: [
    FellowshipsController,
    FellowshipManualController,
    SundaySchoolManualController,
  ],
  providers: [FellowshipsService, ManualService],
  exports: [FellowshipsService],
})
export class FellowshipsModule {}
