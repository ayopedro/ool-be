import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/configuration';
import { PrismaService } from '../database/prisma.service';
import type { AuthEmailSettingsDto } from './auth-email-settings.dto';
import { SettingsEncryption } from './settings-encryption';
import {
  type EmailSettingsData,
  rejectSmtpFields,
  resolveSmtp,
  saveSmtp,
  smtpComplete,
  smtpView,
} from './smtp-settings';
import {
  rejectSesFields,
  resolveSes,
  saveSes,
  sesComplete,
  sesView,
} from './ses-settings';

export class AuthEmailSettingsService {
  private readonly encryption: SettingsEncryption;
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {
    this.encryption = new SettingsEncryption(
      config,
      'Authentication',
      'Saved Resend API key cannot be decrypted',
    );
  }

  async read() {
    const saved = await this.prisma.authEmailSettings.findUnique({
      where: { id: 'auth' },
    });
    if (saved) {
      const provider = saved.provider ?? 'resend';
      const smtp = provider === 'smtp';
      const ses = provider === 'ses';
      const configured = smtp
        ? smtpComplete(saved)
        : ses
          ? sesComplete(saved)
          : !!saved.encryptedApiKey;
      return {
        source: configured
          ? ('saved' as const)
          : ('reconfiguration_required' as const),
        provider,
        from: saved.from,
        apiKeyConfigured: !smtp && !ses && !!saved.encryptedApiKey,
        ...smtpView(smtp ? saved : null),
        ...sesView(ses ? saved : null),
      };
    }
    const messaging = this.config.get('messaging', { infer: true });
    return {
      source: messaging.resendApiKey
        ? ('environment' as const)
        : ('none' as const),
      from: messaging.resendApiKey ? messaging.from : null,
      provider: 'resend' as const,
      apiKeyConfigured: !!messaging.resendApiKey,
      ...smtpView(null),
      ...sesView(null),
    };
  }

  async save(dto: AuthEmailSettingsDto) {
    const existing = await this.prisma.authEmailSettings.findUnique({
      where: { id: 'auth' },
    });
    const provider = dto.provider ?? 'resend';
    const sameProvider = (existing?.provider ?? 'resend') === provider;
    let data: EmailSettingsData = { from: dto.from, provider };
    if (provider === 'ses') {
      if (dto.apiKey !== undefined)
        throw new BadRequestException('API key is not used by Amazon SES');
      rejectSmtpFields(dto, 'SMTP fields are not used by Amazon SES');
      data = {
        ...data,
        ...saveSes(
          dto,
          sameProvider && existing?.provider === 'ses' ? existing : null,
          this.encryption,
        ),
      };
    } else if (provider === 'smtp') {
      if (dto.apiKey !== undefined)
        throw new BadRequestException('API key is not used by SMTP');
      rejectSesFields(dto, 'Amazon SES fields are not used by SMTP');
      data = {
        ...data,
        ...saveSmtp(
          dto,
          sameProvider && existing?.provider === 'smtp' ? existing : null,
          this.encryption,
        ),
      };
    } else {
      rejectSmtpFields(dto, 'SMTP fields are not used by Resend');
      rejectSesFields(dto, 'Amazon SES fields are not used by Resend');
      if (!dto.apiKey && (!sameProvider || !existing?.encryptedApiKey))
        throw new BadRequestException(
          'Resend API key is required on first save or provider change',
        );
      if (!dto.apiKey && existing?.encryptedApiKey)
        this.encryption.decrypt(existing.encryptedApiKey);
      if (dto.apiKey)
        data.encryptedApiKey = this.encryption.encrypt(dto.apiKey);
    }
    await this.prisma.authEmailSettings.upsert({
      where: { id: 'auth' },
      create: {
        id: 'auth',
        ...data,
      },
      update: data,
    });
    return this.read();
  }

  async resolve() {
    const saved = await this.prisma.authEmailSettings.findUnique({
      where: { id: 'auth' },
    });
    if (saved) {
      if (saved.provider === 'smtp') {
        return {
          provider: 'smtp' as const,
          from: saved.from,
          ...resolveSmtp(saved, this.encryption),
        };
      }
      if (saved.provider === 'ses')
        return {
          provider: 'ses' as const,
          from: saved.from,
          ...resolveSes(saved, this.encryption),
        };
      if (!saved.encryptedApiKey) {
        throw new ServiceUnavailableException(
          'Authentication email settings require Resend reconfiguration',
        );
      }
      return {
        from: saved.from,
        provider: 'resend' as const,
        apiKey: this.encryption.decrypt(saved.encryptedApiKey),
      };
    }
    const messaging = this.config.get('messaging', { infer: true });
    if (!messaging.resendApiKey)
      throw new ServiceUnavailableException(
        'Resend authentication email settings are not configured',
      );
    return {
      provider: 'resend' as const,
      from: messaging.from,
      apiKey: messaging.resendApiKey,
    };
  }
}
