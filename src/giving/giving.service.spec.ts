import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChurchSettingsService } from '../church-settings/church-settings.service';
import { onlineGivingEnabled } from './giving.config';
import { GivingService } from './giving.service';

const reasons = [
  { label: 'Tithe', description: null, url: null, reference: 'TITHE' },
  { label: 'Building fund', description: null, url: null, reference: null },
];

function service() {
  const settings = {
    admin: vi.fn().mockResolvedValue({ givingReasons: reasons }),
  } as unknown as ChurchSettingsService;
  return new GivingService(settings);
}

describe('GivingService', () => {
  beforeEach(() => {
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_example');
    vi.stubEnv('FRONTEND_URL', 'https://church.example/');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('is off until a Stripe key and website address are set', () => {
    expect(onlineGivingEnabled()).toBe(true);
    vi.stubEnv('STRIPE_SECRET_KEY', '');
    expect(onlineGivingEnabled()).toBe(false);
  });

  it('creates a Stripe Checkout session for the chosen reason and amount', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ url: 'https://checkout.stripe.com/c/pay/cs_1' }),
          { status: 200 },
        ),
      );
    vi.stubGlobal('fetch', fetch);

    await expect(
      service().checkout(
        {
          reason: 'tithe',
          amount: 2500,
          name: 'Ada',
          email: 'ada@example.test',
          returnPath: '/portal/give',
        },
        'user-1',
      ),
    ).resolves.toEqual({ url: 'https://checkout.stripe.com/c/pay/cs_1' });

    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.stripe.com/v1/checkout/sessions');
    expect((init.headers as Record<string, string>).Authorization).toBe(
      'Bearer sk_test_example',
    );
    const body = init.body as URLSearchParams;
    expect(body.get('line_items[0][price_data][unit_amount]')).toBe('2500');
    expect(body.get('line_items[0][price_data][currency]')).toBe('gbp');
    expect(body.get('metadata[reason]')).toBe('Tithe');
    expect(body.get('payment_intent_data[metadata][reference]')).toBe('TITHE');
    expect(body.get('customer_email')).toBe('ada@example.test');
    expect(body.get('metadata[userId]')).toBe('user-1');
    expect(body.get('success_url')).toBe(
      'https://church.example/portal/give?gift=thanks',
    );
  });

  it('rejects unknown reasons and reports gateway failures', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: { message: 'bad' } }), {
          status: 400,
        }),
      ),
    );
    await expect(
      service().checkout({ reason: 'Holiday', amount: 1000 }),
    ).rejects.toThrow('Choose what you are giving for.');
    await expect(
      service().checkout({ reason: 'Tithe', amount: 1000 }),
    ).rejects.toThrow('The payment page could not be opened');
  });

  it('refuses when online giving is not configured', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', '');
    await expect(
      service().checkout({ reason: 'Tithe', amount: 1000 }),
    ).rejects.toThrow('Online giving is not set up yet.');
  });
});
