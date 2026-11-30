import {
  BadGatewayException,
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ChurchSettingsService } from '../church-settings/church-settings.service';
import { frontendUrl, onlineGivingEnabled, stripeKey } from './giving.config';
import { GivingCheckoutDto } from './giving.dto';

const STRIPE_SESSIONS = 'https://api.stripe.com/v1/checkout/sessions';

/**
 * Online giving through Stripe Checkout: people choose a reason and an amount here,
 * then pay on Stripe's secure page (card, Apple Pay or Google Pay). Payments and
 * receipts are managed in the Stripe dashboard.
 */
@Injectable()
export class GivingService {
  private readonly logger = new Logger(GivingService.name);

  constructor(
    @Inject(ChurchSettingsService)
    private readonly settings: ChurchSettingsService,
  ) {}

  async checkout(dto: GivingCheckoutDto, userId?: string) {
    if (!onlineGivingEnabled())
      throw new ServiceUnavailableException('Online giving is not set up yet.');
    const { givingReasons } = await this.settings.admin();
    const reason = givingReasons.find(
      (item) => item.label.toLowerCase() === dto.reason.toLowerCase(),
    );
    if (givingReasons.length && !reason)
      throw new BadRequestException('Choose what you are giving for.');
    const label = reason?.label ?? dto.reason;
    const back = `${frontendUrl()}${dto.returnPath ?? '/give'}`;

    const form = new URLSearchParams({
      mode: 'payment',
      submit_type: 'donate',
      'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': 'gbp',
      'line_items[0][price_data][unit_amount]': String(dto.amount),
      'line_items[0][price_data][product_data][name]': `${label} · Oasis of Life`,
      success_url: `${back}?gift=thanks`,
      cancel_url: `${back}?gift=cancelled`,
      'metadata[reason]': label,
      'payment_intent_data[description]': `${label} (Oasis of Life)`,
      'payment_intent_data[metadata][reason]': label,
    });
    if (reason?.reference)
      form.set('payment_intent_data[metadata][reference]', reason.reference);
    if (dto.name) {
      form.set('metadata[name]', dto.name);
      form.set('payment_intent_data[metadata][name]', dto.name);
    }
    if (dto.email) form.set('customer_email', dto.email);
    if (userId) form.set('metadata[userId]', userId);

    let response: Response;
    try {
      response = await fetch(STRIPE_SESSIONS, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${stripeKey()}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form,
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      this.logger.error(`Stripe could not be reached: ${String(error)}`);
      throw new BadGatewayException(
        'The payment page could not be opened. Please try again.',
      );
    }
    const body = (await response.json().catch(() => ({}))) as {
      url?: string;
      error?: { message?: string };
    };
    if (!response.ok || !body.url?.startsWith('https://')) {
      this.logger.error(
        `Stripe returned HTTP ${response.status}: ${body.error?.message ?? 'no checkout URL'}`,
      );
      throw new BadGatewayException(
        'The payment page could not be opened. Please try again.',
      );
    }
    return { url: body.url };
  }
}
