import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import type { MessagingService } from '../messaging/messaging.service';
import {
  SignupRemindersService,
  UNFINISHED_SIGNUP,
  signupReminder,
} from './signup-reminders.service';

const NOW = new Date('2026-12-07T10:00:00Z');
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY);

type Where = Record<string, unknown>;

function setup(people: { id: string; email: string; firstName?: string }[]) {
  const sendAuth = vi.fn().mockResolvedValue(undefined);
  const findMany = vi.fn(async ({ where }: { where: Where }) =>
    // Hand everyone to whichever step asks first, to see what each step does.
    where.signupReminders === 0
      ? people.map((p) => ({
          id: p.id,
          email: p.email,
          member: p.firstName ? { firstName: p.firstName } : null,
        }))
      : [],
  );
  const updateMany = vi.fn().mockResolvedValue({ count: 1 });
  const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
  const prisma = { user: { findMany, updateMany, deleteMany } };
  const service = new SignupRemindersService(
    prisma as unknown as PrismaService,
    { sendAuth } as unknown as MessagingService,
  );
  return { service, sendAuth, findMany, updateMany, deleteMany };
}

afterEach(() => {
  delete process.env.FRONTEND_URL;
});

describe('SignupRemindersService', () => {
  it('looks only at sign-ups nobody finished, never invited or deleted accounts', async () => {
    const { service, findMany } = setup([]);
    await service.run(NOW);
    const steps = findMany.mock.calls.map(([args]) => args.where as Where);
    expect(steps).toHaveLength(3);
    for (const where of steps) expect(where).toMatchObject(UNFINISHED_SIGNUP);
    expect(UNFINISHED_SIGNUP).toMatchObject({
      isActive: false,
      passwordHash: null,
      googleSubject: null,
      deletedAt: null,
      isSuperAdmin: false,
      accountInvites: { none: {} },
    });
  });

  it('reminds after 2 days, warns at 23 days and removes after 30, each a gap after the last', async () => {
    const { service, findMany } = setup([]);
    await service.run(NOW);
    const [first, final, removal] = findMany.mock.calls.map(
      ([args]) => args.where as Where,
    );
    expect(first).toMatchObject({
      signupReminders: 0,
      createdAt: { lte: ago(2) },
      OR: [{ signupRemindedAt: null }, { signupRemindedAt: { lte: ago(2) } }],
    });
    expect(final).toMatchObject({
      signupReminders: 1,
      createdAt: { lte: ago(23) },
      signupRemindedAt: { lte: ago(3) },
    });
    expect(removal).toMatchObject({
      signupReminders: { gte: 2 },
      createdAt: { lte: ago(30) },
      signupRemindedAt: { lte: ago(7) },
    });
  });

  it('claims each person before emailing, and skips anyone already claimed', async () => {
    const { service, sendAuth, updateMany } = setup([
      { id: 'u1', email: 'grace@example.com', firstName: 'Grace' },
      { id: 'u2', email: 'tom@example.com' },
    ]);
    updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    await service.run(NOW);
    expect(updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ id: 'u1', signupReminders: 0 }),
      data: { signupReminders: 1, signupRemindedAt: NOW },
    });
    expect(sendAuth).toHaveBeenCalledTimes(1);
    expect(sendAuth.mock.calls[0][0]).toMatchObject({
      to: 'grace@example.com',
      subject: 'Finish creating your Oasis Connect account',
    });
  });

  it('keeps going when an email fails', async () => {
    const { service, sendAuth } = setup([
      { id: 'u1', email: 'a@example.com' },
      { id: 'u2', email: 'b@example.com' },
    ]);
    sendAuth.mockRejectedValueOnce(new Error('provider down'));
    await service.run(NOW);
    expect(sendAuth).toHaveBeenCalledTimes(2);
  });

  it('deletes unfinished sign-ups only if they are still unfinished', async () => {
    const { service, findMany, deleteMany } = setup([]);
    findMany.mockImplementation(async ({ where }: { where: Where }) =>
      typeof where.signupReminders === 'object' ? [{ id: 'old' }] : [],
    );
    await service.run(NOW);
    expect(deleteMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: 'old',
        ...UNFINISHED_SIGNUP,
        signupReminders: { gte: 2 },
      }),
    });
  });
});

describe('signupReminder', () => {
  it('links to finishing sign-up with their email, and warns on the last one', () => {
    process.env.FRONTEND_URL = 'https://oasis.example/';
    const message = signupReminder({
      email: 'grace+x@example.com',
      firstName: 'Grace',
      final: true,
      removeOn: new Date('2026-12-14T10:00:00Z'),
    });
    expect(message.subject).toBe(
      'Last reminder: finish creating your Oasis Connect account',
    );
    expect(message.text).toContain(
      'https://oasis.example/signup?verify=1&email=grace%2Bx%40example.com',
    );
    expect(message.text).toContain('If you don’t finish by 14 December');
    expect(message.html).toContain('Finish signing up');
    expect(message.html).toContain('14 December');
  });

  it('greets people without a name, and leaves out the warning on the first', () => {
    const message = signupReminder({
      email: 'a@example.com',
      firstName: null,
      final: false,
      removeOn: null,
    });
    expect(message.text.startsWith('Hello,')).toBe(true);
    expect(message.text).not.toContain('delete');
    expect(message.html).not.toContain('delete the details');
  });

  it('escapes names in the email', () => {
    const message = signupReminder({
      email: 'a@example.com',
      firstName: '<b>Eve</b>',
      final: false,
      removeOn: null,
    });
    expect(message.html).not.toContain('<b>Eve</b>');
  });
});
