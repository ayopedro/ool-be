import { MessageProvider } from '../../messaging/message-provider.enum';
import { env } from '../env';

type MessagingConfiguration =
  | {
      provider: MessageProvider.Mailtrap;
      from: string;
      apiKey: string;
      sandboxId: string;
    }
  | {
      provider: MessageProvider.SendGrid | MessageProvider.Resend;
      from: string;
      apiKey: string;
    };

export function messagingConfiguration(): MessagingConfiguration {
  const appEnv = env.require('APP_ENV');
  if (!['local', 'staging', 'production'].includes(appEnv)) {
    throw new Error('APP_ENV must be local, staging, or production');
  }

  const provider = env.require('MESSAGE_PROVIDER');
  if (appEnv === 'production') {
    if (
      provider !== MessageProvider.SendGrid &&
      provider !== MessageProvider.Resend
    ) {
      throw new Error('Production MESSAGE_PROVIDER must be sendgrid or resend');
    }
  } else if (provider !== MessageProvider.Mailtrap) {
    throw new Error('Local and staging MESSAGE_PROVIDER must be mailtrap');
  }

  const from = env.require('MESSAGE_FROM');
  if (provider === MessageProvider.Mailtrap) {
    const sandboxId = env.require('MAILTRAP_SANDBOX_ID');
    if (!/^\d+$/.test(sandboxId)) {
      throw new Error('MAILTRAP_SANDBOX_ID must be numeric');
    }
    return {
      provider,
      from,
      apiKey: env.require('MAILTRAP_API_TOKEN'),
      sandboxId,
    };
  }

  if (
    provider === MessageProvider.SendGrid ||
    provider === MessageProvider.Resend
  ) {
    return {
      provider,
      from,
      apiKey: env.require(
        provider === MessageProvider.SendGrid
          ? 'SENDGRID_API_KEY'
          : 'RESEND_API_KEY',
      ),
    };
  }

  throw new Error('Invalid MESSAGE_PROVIDER');
}
