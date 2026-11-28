import { Module } from '@nestjs/common';
import { FellowshipsController } from './fellowships.controller';
import { FellowshipsService } from './fellowships.service';
import {
  FellowshipManualController,
  SundaySchoolManualController,
} from './manual.controller';
import { ManualService } from './manual.service';

@Module({
  controllers: [
    FellowshipsController,
    FellowshipManualController,
    SundaySchoolManualController,
  ],
  providers: [FellowshipsService, ManualService],
})
export class FellowshipsModule {}
