import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { onlineGivingEnabled } from '../giving/giving.config';
import { ChurchSettingsDto, GivingAccountDto } from './church-settings.dto';

const ID = 'church';

export type GivingAccount = {
  label: string;
  accountName: string;
  bank: string | null;
  sortCode: string | null;
  accountNumber: string | null;
  reference: string | null;
  note: string | null;
};

function accounts(value: unknown): GivingAccount[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (item): item is Record<string, unknown> =>
        typeof item === 'object' && item !== null,
    )
    .map((item) => {
      const text = (key: string) =>
        typeof item[key] === 'string' && item[key] ? item[key] : null;
      return {
        label: text('label') ?? '',
        accountName: text('accountName') ?? '',
        bank: text('bank'),
        sortCode: text('sortCode'),
        accountNumber: text('accountNumber'),
        reference: text('reference'),
        note: text('note'),
      };
    });
}

export type GivingReason = {
  label: string;
  description: string | null;
  url: string | null;
  reference: string | null;
};

function reasons(value: unknown): GivingReason[] {
  if (!Array.isArray(value)) return [];
  const text = (item: Record<string, unknown>, key: string) =>
    typeof item[key] === 'string' && item[key] ? item[key] : null;
  return value
    .filter(
      (item): item is Record<string, unknown> =>
        typeof item === 'object' &&
        item !== null &&
        Boolean(text(item, 'label')),
    )
    .map((item) => {
      const url = text(item, 'url');
      return {
        label: text(item, 'label') as string,
        description: text(item, 'description'),
        url: url?.startsWith('https://') ? url : null,
        reference: text(item, 'reference'),
      };
    });
}

@Injectable()
export class ChurchSettingsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private async load() {
    return this.prisma.churchSettings.findUnique({ where: { id: ID } });
  }

  /** Everything admins can change. */
  async admin() {
    const saved = await this.load();
    return {
      intercessorPhone: saved?.intercessorPhone ?? null,
      churchPhone: saved?.churchPhone ?? null,
      carePhone: saved?.carePhone ?? null,
      givingReasons: reasons(saved?.givingReasons),
      givingAccounts: accounts(saved?.givingAccounts),
      bannerEnabled: saved?.bannerEnabled ?? false,
      bannerMessage: saved?.bannerMessage ?? null,
      bannerTone: saved?.bannerTone ?? 'info',
      bannerAudience: saved?.bannerAudience ?? 'everyone',
      bannerLinkUrl: saved?.bannerLinkUrl ?? null,
      bannerLinkLabel: saved?.bannerLinkLabel ?? null,
      bannerUpdatedAt: saved?.bannerUpdatedAt ?? null,
    };
  }

  /** What visitors see. The banner only shows when it is on and meant for this viewer. */
  async public(signedIn: boolean) {
    const settings = await this.admin();
    const showBanner =
      settings.bannerEnabled &&
      Boolean(settings.bannerMessage) &&
      (settings.bannerAudience === 'everyone' || signedIn);
    return {
      intercessorPhone: settings.intercessorPhone,
      churchPhone: settings.churchPhone,
      carePhone: settings.carePhone,
      givingReasons: settings.givingReasons,
      givingAccounts: settings.givingAccounts,
      onlineGiving: onlineGivingEnabled(),
      banner: showBanner
        ? {
            message: settings.bannerMessage,
            tone: settings.bannerTone,
            linkUrl: settings.bannerLinkUrl,
            linkLabel: settings.bannerLinkLabel,
            // Changes whenever the banner does, so people see a new message after dismissing an old one.
            version: settings.bannerUpdatedAt?.toISOString() ?? '',
          }
        : null,
    };
  }

  async save(dto: ChurchSettingsDto) {
    const current = await this.admin();
    const banner = {
      bannerEnabled: dto.bannerEnabled,
      bannerMessage: dto.bannerMessage ?? null,
      bannerTone: dto.bannerTone,
      bannerAudience: dto.bannerAudience,
      bannerLinkUrl: dto.bannerLinkUrl ?? null,
      bannerLinkLabel: dto.bannerLinkUrl ? (dto.bannerLinkLabel ?? null) : null,
    };
    const bannerChanged = (Object.keys(banner) as (keyof typeof banner)[]).some(
      (key) => banner[key] !== current[key],
    );
    const data = {
      intercessorPhone: dto.intercessorPhone ?? null,
      churchPhone: dto.churchPhone ?? null,
      carePhone: dto.carePhone ?? null,
      givingReasons: (dto.givingReasons ?? []).map((reason) => ({
        label: reason.label,
        description: reason.description ?? null,
        url: reason.url ?? null,
        reference: reason.reference ?? null,
      })),
      givingAccounts: dto.givingAccounts.map((account: GivingAccountDto) => ({
        label: account.label,
        accountName: account.accountName,
        bank: account.bank ?? null,
        sortCode: account.sortCode ?? null,
        accountNumber: account.accountNumber ?? null,
        reference: account.reference ?? null,
        note: account.note ?? null,
      })),
      ...banner,
      ...(bannerChanged ? { bannerUpdatedAt: new Date() } : {}),
    };
    await this.prisma.churchSettings.upsert({
      where: { id: ID },
      create: { id: ID, ...data },
      update: data,
    });
    return this.admin();
  }
}
