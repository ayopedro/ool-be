import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import { hasScope } from '../auth/authenticated-request';
import {
  DEFAULT_PAGE_SIZE,
  pageResult,
  pageWindow,
} from '../common/pagination';
import { frontendUrl } from '../common/frontend-url';
import { PrismaService } from '../database/prisma.service';
import {
  NotificationType,
  Prisma,
  QuestionAudience,
  QuestionStatus,
} from '../generated/prisma/client';
import { MessagingService } from '../messaging/messaging.service';
import type {
  AnswerQuestionDto,
  AskQuestionDto,
  PublishQuestionDto,
  QuestionBankQueryDto,
} from './question-bank.dto';
import { errorMessage } from '../common/errors';
import { adminsWithScope } from '../auth/active-user';

export const PASTOR_SCOPE = 'questions:pastor';

const AUDIENCE_NAMES: Record<QuestionAudience, string> = {
  PASTOR: 'the pastor',
  SUNDAY_SCHOOL: 'the Sunday school',
};

function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        character
      ] as string,
  );
}

/**
 * The question bank: anyone asks the pastor or the Sunday school a question; those who answer
 * reply privately and may publish it, without who asked, on the public questions page.
 */
@Injectable()
export class QuestionBankService {
  private readonly logger = new Logger(QuestionBankService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly messaging: MessagingService,
  ) {}

  /**
   * The department that answers Sunday school questions: the one whose address is
   * `sunday-school`, or failing that, the first whose name mentions Sunday school.
   */
  private async sundaySchool() {
    return (
      (await this.prisma.department.findFirst({
        where: { slug: 'sunday-school', archived: false },
        select: { id: true, slug: true, leaderUserId: true },
      })) ??
      (await this.prisma.department.findFirst({
        where: {
          archived: false,
          name: { contains: 'sunday school', mode: 'insensitive' },
        },
        orderBy: { name: 'asc' },
        select: { id: true, slug: true, leaderUserId: true },
      }))
    );
  }

  /** Which questions this person may read and answer. */
  async audiences(user: AuthenticatedUser): Promise<QuestionAudience[]> {
    const audiences: QuestionAudience[] = [];
    if (
      user.roles.some((role) => role.name === 'admin') &&
      hasScope(user, PASTOR_SCOPE)
    )
      audiences.push(QuestionAudience.PASTOR);
    const school = await this.sundaySchool();
    if (school) {
      const inSchool =
        school.leaderUserId === user.id ||
        Boolean(
          await this.prisma.departmentMembership.findFirst({
            where: { departmentId: school.id, member: { userId: user.id } },
            select: { memberId: true },
          }),
        );
      if (inSchool) audiences.push(QuestionAudience.SUNDAY_SCHOOL);
    }
    return audiences;
  }

  /**
   * Which questions this person answers and, if they answer the Sunday school's, which department
   * that is, so its page can show them in a tab.
   */
  async access(user: AuthenticatedUser) {
    const audiences = await this.audiences(user);
    const school = audiences.includes(QuestionAudience.SUNDAY_SCHOOL)
      ? await this.sundaySchool()
      : null;
    return {
      audiences,
      sundaySchool: school ? { id: school.id, slug: school.slug } : null,
    };
  }

  private async requireAudience(
    user: AuthenticatedUser,
    audience: QuestionAudience,
  ) {
    if (!(await this.audiences(user)).includes(audience))
      throw new ForbiddenException();
  }

  /** People told about a new question: the Sunday school, or whoever answers for the pastor. */
  private async answerers(audience: QuestionAudience) {
    if (audience === QuestionAudience.SUNDAY_SCHOOL) {
      const school = await this.sundaySchool();
      if (!school) return [];
      const members = await this.prisma.departmentMembership.findMany({
        where: { departmentId: school.id },
        select: { member: { select: { userId: true } } },
      });
      return [
        ...new Set([
          ...members.map(({ member }) => member.userId),
          ...(school.leaderUserId ? [school.leaderUserId] : []),
        ]),
      ];
    }
    const users = await this.prisma.user.findMany({
      where: adminsWithScope(PASTOR_SCOPE),
      select: { id: true },
    });
    return users.map((user) => user.id);
  }

  /** Sends in a question. Never fails because a notification couldn't be sent. */
  async ask(dto: AskQuestionDto, user?: AuthenticatedUser) {
    const name = user?.member
      ? `${user.member.firstName} ${user.member.lastName}`
      : dto.name?.trim() || null;
    const question = await this.prisma.askedQuestion.create({
      data: {
        audience: dto.audience,
        body: dto.question.trim(),
        askerUserId: user?.id ?? null,
        anonymous: Boolean(user && dto.anonymous),
        askerName: user && dto.anonymous ? null : name,
        askerEmail: user ? null : dto.email?.toLowerCase() || null,
      },
      select: { id: true, audience: true },
    });
    try {
      const type = NotificationType.QUESTION_ASKED;
      const recipients = (await this.answerers(question.audience)).filter(
        (id) => id !== user?.id,
      );
      if (recipients.length) {
        const muted = await this.prisma.user.findMany({
          where: {
            id: { in: recipients },
            OR: [
              { notificationsPaused: true },
              { notificationTypeMutes: { some: { type } } },
            ],
          },
          select: { id: true },
        });
        const skip = new Set(muted.map((row) => row.id));
        await this.prisma.notification.createMany({
          data: recipients
            .filter((id) => !skip.has(id))
            .map((userId) => ({
              userId,
              type,
              title: `New question for ${AUDIENCE_NAMES[question.audience]}`,
              body:
                question.audience === QuestionAudience.SUNDAY_SCHOOL
                  ? 'Read and answer it in the Questions tab on the Sunday school’s wall.'
                  : 'Open the question bank to read and answer it.',
              targetKind: 'QUESTION' as const,
              targetId: question.id,
            })),
          skipDuplicates: true,
        });
      }
    } catch (error) {
      this.logger.error(
        `Failed to tell answerers about a question: ${errorMessage(error)}`,
      );
    }
    return { id: question.id };
  }

  /** Questions and answers published on the website, newest first. */
  async published(audience?: QuestionAudience, page = 1) {
    const where: Prisma.AskedQuestionWhereInput = {
      published: true,
      answer: { not: null },
      ...(audience ? { audience } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.askedQuestion.count({ where }),
      this.prisma.askedQuestion.findMany({
        where,
        orderBy: { publishedAt: 'desc' },
        ...pageWindow({ page, pageSize: DEFAULT_PAGE_SIZE }),
        select: {
          id: true,
          audience: true,
          body: true,
          publicQuestion: true,
          answer: true,
          publishedAt: true,
        },
      }),
    ]);
    return {
      ...pageResult(
        rows.map((row) => ({
          id: row.id,
          audience: row.audience,
          question: row.publicQuestion || row.body,
          answer: row.answer as string,
          publishedAt: row.publishedAt,
        })),
        total,
        { page, pageSize: DEFAULT_PAGE_SIZE },
      ),
    };
  }

  /** A member's own questions and any answers. */
  mine(user: AuthenticatedUser) {
    return this.prisma.askedQuestion.findMany({
      where: { askerUserId: user.id },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        audience: true,
        body: true,
        anonymous: true,
        status: true,
        answer: true,
        answeredAt: true,
        published: true,
        createdAt: true,
      },
    });
  }

  private view(
    row: Prisma.AskedQuestionGetPayload<{
      include: {
        asker: { select: { email: true } };
        answeredBy: {
          select: { member: { select: { firstName: true; lastName: true } } };
        };
      };
    }>,
  ) {
    const member = Boolean(row.askerUserId);
    return {
      id: row.id,
      audience: row.audience,
      question: row.body,
      status: row.status,
      asker: row.anonymous
        ? { kind: 'anonymous-member' as const, name: null, email: null }
        : member
          ? {
              kind: 'member' as const,
              name: row.askerName,
              email: row.asker?.email ?? null,
            }
          : {
              kind:
                row.askerName || row.askerEmail
                  ? ('visitor' as const)
                  : ('anonymous' as const),
              name: row.askerName,
              email: row.askerEmail,
            },
      canReply: member || Boolean(row.askerEmail),
      answer: row.answer,
      answeredAt: row.answeredAt,
      answeredBy: row.answeredBy?.member
        ? `${row.answeredBy.member.firstName} ${row.answeredBy.member.lastName}`
        : null,
      published: row.published,
      publicQuestion: row.publicQuestion,
      createdAt: row.createdAt,
    };
  }

  private readonly include = {
    asker: { select: { email: true } },
    answeredBy: {
      select: { member: { select: { firstName: true, lastName: true } } },
    },
  } as const;

  /** The bank for those who answer: only the audiences they're allowed to read. */
  async list(user: AuthenticatedUser, query: QuestionBankQueryDto) {
    const allowed = await this.audiences(user);
    if (!allowed.length) throw new ForbiddenException();
    if (query.audience && !allowed.includes(query.audience))
      throw new ForbiddenException();
    const page = query.page ?? 1;
    const audienceFilter = query.audience ? [query.audience] : allowed;
    const where: Prisma.AskedQuestionWhereInput = {
      audience: { in: audienceFilter },
      ...(query.status ? { status: query.status } : {}),
    };
    const [total, rows, counts] = await Promise.all([
      this.prisma.askedQuestion.count({ where }),
      this.prisma.askedQuestion.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        ...pageWindow({ page, pageSize: DEFAULT_PAGE_SIZE }),
        include: this.include,
      }),
      this.prisma.askedQuestion.groupBy({
        by: ['status'],
        where: { audience: { in: audienceFilter } },
        _count: { _all: true },
      }),
    ]);
    return {
      audiences: allowed,
      counts: Object.fromEntries(
        counts.map((row) => [row.status, row._count._all]),
      ),
      ...pageResult(
        rows.map((row) => this.view(row)),
        total,
        { page, pageSize: DEFAULT_PAGE_SIZE },
      ),
    };
  }

  private async find(user: AuthenticatedUser, id: string) {
    const row = await this.prisma.askedQuestion.findUnique({
      where: { id },
      include: this.include,
    });
    if (!row) throw new NotFoundException('Question not found');
    await this.requireAudience(user, row.audience);
    return row;
  }

  /**
   * Answers a question: the member is notified, a visitor who left an email is emailed. Can also
   * publish it. The answer is saved even if the email can't be sent.
   */
  async answer(user: AuthenticatedUser, id: string, dto: AnswerQuestionDto) {
    const row = await this.find(user, id);
    const answer = dto.answer.trim();
    const now = new Date();
    const publish = dto.publish ?? row.published;
    await this.prisma.askedQuestion.update({
      where: { id },
      data: {
        answer,
        answeredAt: now,
        answeredByUserId: user.id,
        status: QuestionStatus.ANSWERED,
        published: publish,
        publicQuestion: dto.publicQuestion?.trim() || row.publicQuestion,
        publishedAt: publish ? (row.publishedAt ?? now) : null,
      },
    });
    let emailed = false;
    if (dto.notify !== false) {
      if (row.askerUserId) {
        try {
          const type = NotificationType.QUESTION_ANSWERED;
          await this.prisma.notification.deleteMany({
            where: { userId: row.askerUserId, type, targetId: id },
          });
          const muted = await this.prisma.notificationTypeMute.findFirst({
            where: { userId: row.askerUserId, type },
          });
          if (!muted)
            await this.prisma.notification.create({
              data: {
                userId: row.askerUserId,
                type,
                title: `${AUDIENCE_NAMES[row.audience].replace(/^the /, 'The ')} answered your question`,
                body: answer.slice(0, 180),
                targetKind: 'QUESTION',
                targetId: id,
              },
            });
        } catch (error) {
          this.logger.error(
            `Failed to notify the asker: ${errorMessage(error)}`,
          );
        }
      } else if (row.askerEmail) {
        emailed = await this.email(row, answer);
      }
    }
    return { ...this.view(await this.find(user, id)), emailed };
  }

  private async email(
    row: {
      audience: QuestionAudience;
      body: string;
      askerName: string | null;
      askerEmail: string | null;
    },
    answer: string,
  ) {
    if (!row.askerEmail) return false;
    const greeting = row.askerName ? `Hello ${row.askerName},` : 'Hello,';
    const who = AUDIENCE_NAMES[row.audience];
    const link = `${frontendUrl()}/ask`;
    try {
      await this.messaging.sendAuth({
        to: row.askerEmail,
        subject: `An answer to your question for ${who}`,
        text: `${greeting}\n\nYou asked ${who}:\n\n${row.body}\n\nThe answer:\n\n${answer}\n\nYou can ask another question at ${link}\n\nOasis of Life, RCCG Southampton`,
        html: `<p>${escapeHtml(greeting)}</p><p>You asked ${escapeHtml(who)}:</p><blockquote style="margin:0 0 1em;padding:.5em 1em;border-left:3px solid #ccc;color:#444">${escapeHtml(row.body).replace(/\n/g, '<br>')}</blockquote><p>The answer:</p><p>${escapeHtml(answer).replace(/\n/g, '<br>')}</p><p><a href="${escapeHtml(link)}">Ask another question</a></p><p>Oasis of Life, RCCG Southampton</p>`,
      });
      return true;
    } catch (error) {
      this.logger.error(`Failed to email an answer: ${errorMessage(error)}`);
      return false;
    }
  }

  async publish(user: AuthenticatedUser, id: string, dto: PublishQuestionDto) {
    const row = await this.find(user, id);
    if (dto.published && !row.answer)
      throw new BadRequestException('Answer the question before publishing it');
    await this.prisma.askedQuestion.update({
      where: { id },
      data: {
        published: dto.published,
        publicQuestion:
          dto.publicQuestion === undefined
            ? row.publicQuestion
            : dto.publicQuestion?.trim() || null,
        publishedAt: dto.published ? (row.publishedAt ?? new Date()) : null,
      },
    });
    return this.view(await this.find(user, id));
  }

  async setStatus(user: AuthenticatedUser, id: string, archived: boolean) {
    const row = await this.find(user, id);
    await this.prisma.askedQuestion.update({
      where: { id },
      data: {
        status: archived
          ? QuestionStatus.ARCHIVED
          : row.answer
            ? QuestionStatus.ANSWERED
            : QuestionStatus.NEW,
        ...(archived ? { published: false, publishedAt: null } : {}),
      },
    });
    return this.view(await this.find(user, id));
  }
}
