import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/configuration';
import { useBirthDateKey } from './birth-date';
import { BirthYearRemovalService } from './birth-year-removal.service';

@Module({ providers: [BirthYearRemovalService] })
export class PersonalDataModule {
  constructor(config: ConfigService<AppConfig, true>) {
    useBirthDateKey(config.get('personalData.encryptionKey', { infer: true }));
  }
}
