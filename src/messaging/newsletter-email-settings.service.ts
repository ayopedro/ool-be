import {
  BadRequestException,
  ConflictException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/configuration';
import { PrismaService } from '../database/prisma.service';
import type { Prisma } from '../generated/prisma/client';
import { MessageProvider } from './message-provider.enum';
import type { NewsletterEmailSettingsDto } from './newsletter-email-settings.dto';
import { lockNewsletterSettings } from './newsletter-settings-lock';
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

const blockingCampaigns: Prisma.NewsletterCampaignWhereInput = {
  cancelledAt: null,
  AND: [
    {
      deliveries: {
        some: { status: { in: ['PENDING', 'SENDING', 'UNKNOWN'] } },
      },
    },
    {
      deliveries: {
        some: { status: { in: ['SENDING', 'ACCEPTED', 'UNKNOWN'] } },
      },
    },
  ],
};

type NewsletterDeliverySettings =
  | {
      provider: MessageProvider.Smtp;
      from: string;
      host: string;
      port: number;
      secure: boolean;
      username: string;
      password: string;
    }
  | {
      provider: MessageProvider.Ses;
      from: string;
      region: string;
      accessKeyId: string;
      secretAccessKey: string;
    }
  | {
      provider: MessageProvider.SendGrid | MessageProvider.Resend;
      from: string;
      apiKey: string;
    };

export class NewsletterEmailSettingsService {
  private readonly encryption: SettingsEncryption;
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {
    this.encryption = new SettingsEncryption(config, 'Newsletter');
  }

  async read() {
    const [saved, blocking] = await Promise.all([
      this.prisma.newsletterEmailSettings.findUnique({
        where: { id: 'newsletter' },
      }),
      this.prisma.newsletterCampaign.findMany({
        where: blockingCampaigns,
        select: { id: true },
        orderBy: { id: 'asc' },
      }),
    ]);
    const blockingCampaignIds = blocking.map((campaign) => campaign.id);
    if (saved) {
      const configured =
        saved.provider === MessageProvider.Smtp
          ? smtpComplete(saved)
          : saved.provider === MessageProvider.Ses
            ? sesComplete(saved)
            : !!saved.encryptedApiKey;
      return {
        source: configured
          ? ('saved' as const)
          : ('reconfiguration_required' as const),
        provider: saved.provider,
        from: saved.from,
        apiKeyConfigured:
          saved.provider !== MessageProvider.Smtp &&
          saved.provider !== MessageProvider.Ses &&
          !!saved.encryptedApiKey,
        ...smtpView(saved.provider === MessageProvider.Smtp ? saved : null),
        ...sesView(saved.provider === MessageProvider.Ses ? saved : null),
        blockingCampaignIds,
      };
    }
    const settings = this.config.get('messaging', { infer: true });
    return {
      source: settings.apiKey ? ('environment' as const) : ('none' as const),
      provider: settings.provider,
      from: settings.apiKey ? settings.from : null,
      apiKeyConfigured: !!settings.apiKey,
      ...smtpView(null),
      ...sesView(null),
      blockingCampaignIds,
    };
  }

  async save(dto: NewsletterEmailSettingsDto) {
    await this.prisma.$transaction(async (tx) => {
      await lockNewsletterSettings(tx);
      const active = await tx.newsletterCampaign.findFirst({
        where: blockingCampaigns,
        select: { id: true },
      });
      if (active)
        throw new ConflictException(
          'Cancel the partially sent newsletter campaign before changing email settings',
        );
      const existing = await tx.newsletterEmailSettings.findUnique({
        where: { id: 'newsletter' },
      });
      let data: EmailSettingsData = {
        provider: dto.provider,
        from: dto.from,
      };
      if (dto.provider === MessageProvider.Ses) {
        if (dto.apiKey !== undefined)
          throw new BadRequestException('API key is not used by Amazon SES');
        rejectSmtpFields(dto, 'SMTP fields are not used by Amazon SES');
        data = {
          ...data,
          ...saveSes(
            dto,
            existing?.provider === MessageProvider.Ses ? existing : null,
            this.encryption,
          ),
        };
      } else if (dto.provider === MessageProvider.Smtp) {
        if (dto.apiKey !== undefined)
          throw new BadRequestException('API key is not used by SMTP');
        rejectSesFields(dto, 'Amazon SES fields are not used by SMTP');
        data = {
          ...data,
          ...saveSmtp(
            dto,
            existing?.provider === MessageProvider.Smtp ? existing : null,
            this.encryption,
          ),
        };
      } else {
        rejectSmtpFields(dto, 'SMTP fields are not used by this provider');
        rejectSesFields(dto, 'Amazon SES fields are not used by this provider');
        if (dto.apiKey)
          data.encryptedApiKey = this.encryption.encrypt(dto.apiKey);
        else if (
          existing?.provider === dto.provider &&
          existing.encryptedApiKey
        ) {
          this.encryption.decrypt(existing.encryptedApiKey);
          data.encryptedApiKey = existing.encryptedApiKey;
        } else {
          throw new BadRequestException(
            'An API key is required on first save or when changing provider',
          );
        }
      }
      await tx.newsletterEmailSettings.upsert({
        where: { id: 'newsletter' },
        create: {
          id: 'newsletter',
          ...data,
        },
        update: data,
      });
    });
    return this.read();
  }

  async resolve(
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<NewsletterDeliverySettings> {
    const saved = await tx.newsletterEmailSettings.findUnique({
      where: { id: 'newsletter' },
    });
    if (saved) {
      if (saved.provider === MessageProvider.Smtp)
        return {
          provider: MessageProvider.Smtp,
          from: saved.from,
          ...resolveSmtp(saved, this.encryption),
        };
      if (saved.provider === MessageProvider.Ses)
        return {
          provider: MessageProvider.Ses,
          from: saved.from,
          ...resolveSes(saved, this.encryption),
        };
      if (
        saved.provider !== MessageProvider.SendGrid &&
        saved.provider !== MessageProvider.Resend
      ) {
        throw new ServiceUnavailableException(
          'Saved newsletter provider is invalid',
        );
      }
      if (!saved.encryptedApiKey)
        throw new ServiceUnavailableException(
          'Saved newsletter API key is missing',
        );
      return {
        provider: saved.provider,
        from: saved.from,
        apiKey: this.encryption.decrypt(saved.encryptedApiKey),
      };
    }
    const { provider, from, apiKey } = this.config.get('messaging', {
      infer: true,
    });
    if (!apiKey)
      throw new ServiceUnavailableException(
        'Newsletter email API key is not configured',
      );
    if (
      provider !== MessageProvider.SendGrid &&
      provider !== MessageProvider.Resend
    )
      throw new ServiceUnavailableException(
        'Newsletter environment provider is invalid',
      );
    return { provider, from, apiKey };
  }
}
