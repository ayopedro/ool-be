import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { NotificationType, Prisma } from '../generated/prisma/client';
import {
  isAdminWith,
  type AuthenticatedUser,
} from '../auth/authenticated-request';
import {
  MAX_RECOGNISED,
  type AddRecognitionRecipientsDto,
  type UpdateRecognitionDto,
  type ListRecognitionsDto,
  type ListRecognitionFeedbackDto,
  type RecipientQueryDto,
  type SubmitFeedbackDto,
  type SubmitRecognitionDto,
  type RecipientType,
} from './recognition-feedback.dto';
import { offsetResult, offsetWindow } from '../common/pagination';
import { memberName } from '../members/member-name';

const activeUser = { isActive: true, isSuspended: false, emailVerified: true };

/** Everyone named, in order, as they were when they were added. */
const withRecipients = {
  recipients: {
    select: { type: true, recipientId: true, name: true },
    orderBy: { position: 'asc' as const },
  },
};

type RecipientRef = { type: RecipientType; id: string };
type Named = RecipientRef & { name: string };

/** "Peter", "Peter and James", "Peter, James and John". */
export function joinNames(names: string[]) {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

@Injectable()
export class RecognitionFeedbackService {
  private readonly logger = new Logger(RecognitionFeedbackService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Anonymous: no name. Signed in: the profile name. Otherwise the name they typed. */
  private authorName(dto: SubmitFeedbackDto, user?: AuthenticatedUser) {
    if (dto.anonymous) return null;
    if (user?.member)
      return `${user.member.firstName} ${user.member.lastName}`.trim();
    const typed = dto.authorName?.trim();
    if (!typed)
      throw new BadRequestException(
        'Add your name, or choose to stay anonymous',
      );
    return typed;
  }

  private failure(operation: string): never {
    this.logger.error(`Failed to ${operation}`);
    throw new InternalServerErrorException();
  }

  /** Members (never yourself), groups, public departments or fellowships whose name matches. */
  async recipients(
    { q, offset, limit, type }: RecipientQueryDto,
    user?: AuthenticatedUser,
  ) {
    const name = { contains: q, mode: 'insensitive' as const };
    const page = offsetWindow({ offset, limit });
    let items: {
      id: string;
      name: string;
      firstName?: string;
      lastName?: string;
    }[];
    switch (type) {
      case 'GROUP':
        items = await this.prisma.group.findMany({
          where: { archivedAt: null, isPrivate: false, name },
          select: { id: true, name: true },
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          ...page,
        });
        break;
      case 'DEPARTMENT':
        items = await this.prisma.department.findMany({
          where: { archived: false, isPublic: true, name },
          select: { id: true, name: true },
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          ...page,
        });
        break;
      case 'FELLOWSHIP':
        items = await this.prisma.fellowship.findMany({
          where: { name },
          select: { id: true, name: true },
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          ...page,
        });
        break;
      default: {
        const members = await this.prisma.member.findMany({
          where: {
            user: activeUser,
            ...(user ? { userId: { not: user.id } } : {}),
            OR: [{ firstName: name }, { lastName: name }],
          },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            title: true,
            addressByTitle: true,
          },
          orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }, { id: 'asc' }],
          ...page,
        });
        items = members.map((member) => ({
          ...member,
          name: memberName(member),
        }));
      }
    }
    return offsetResult(items, { offset, limit });
  }

  /**
   * `recipient` sums everyone up: the first one's type and id, with all their names together
   * ("Peter, James and the Choir"). `recipients` lists each one. Who gave it is never shown.
   */
  private present(
    item: {
      id: string;
      content: string;
      authorName: string | null;
      authorUserId: string | null;
      recipientType: RecipientType;
      recipientId: string;
      recipientName: string;
      createdAt: Date;
      recipients: { type: RecipientType; recipientId: string; name: string }[];
    },
    user?: AuthenticatedUser,
  ) {
    return {
      id: item.id,
      content: item.content,
      authorName: item.authorName,
      recipient: {
        type: item.recipientType,
        id: item.recipientId,
        name: item.recipientName,
      },
      recipients: item.recipients.map((recipient) => ({
        type: recipient.type,
        id: recipient.recipientId,
        name: recipient.name,
      })),
      canEdit: Boolean(user && this.isGiver(item, user)),
      canAddRecipients:
        Boolean(user && this.isGiver(item, user)) &&
        item.recipients.length < MAX_RECOGNISED,
      canDelete: Boolean(user && this.canDelete(item, user)),
      createdAt: item.createdAt,
    };
  }

  /** Only whoever gave it (when they were signed in) can add to it. */
  private isGiver(
    item: { authorUserId: string | null },
    user: AuthenticatedUser,
  ) {
    return item.authorUserId !== null && item.authorUserId === user.id;
  }

  /** Whoever gave it, and admins who moderate the feed, can delete it. */
  private canDelete(
    item: { authorUserId: string | null },
    user: AuthenticatedUser,
  ) {
    return this.isGiver(item, user) || isAdminWith(user, 'feed:moderate');
  }

  async listRecognitions(
    { offset, limit, view = 'all' }: ListRecognitionsDto,
    user?: AuthenticatedUser,
  ) {
    let mine: Prisma.RecognitionWhereInput = {};
    if (view !== 'all') {
      if (!user)
        throw new UnauthorizedException(
          'Sign in to see the recognitions you gave or received',
        );
      mine =
        view === 'given'
          ? { authorUserId: user.id }
          : await this.receivedBy(user.member?.id);
    }
    const items = await this.prisma.recognition.findMany({
      where: { hiddenForPrivateGroup: false, ...mine },
      include: withRecipients,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...offsetWindow({ offset, limit }),
    });
    const page = offsetResult(items, { offset, limit });
    return {
      ...page,
      items: page.items.map((item) => this.present(item, user)),
    };
  }

  /** Naming the member, or a group, department or fellowship they now belong to. */
  private async receivedBy(
    memberId: string | undefined,
  ): Promise<Prisma.RecognitionWhereInput> {
    if (!memberId) return { id: { in: [] } };
    const [groups, departments, fellowships] = await Promise.all([
      this.prisma.groupMember.findMany({
        where: { memberId },
        select: { groupId: true },
      }),
      this.prisma.departmentMembership.findMany({
        where: { memberId },
        select: { departmentId: true },
      }),
      this.prisma.fellowshipMembership.findMany({
        where: { memberId },
        select: { fellowshipId: true },
      }),
    ]);
    const named = (type: RecipientType, ids: string[]) =>
      ids.length ? [{ type, recipientId: { in: ids } }] : [];
    return {
      recipients: {
        some: {
          OR: [
            { type: 'MEMBER', recipientId: memberId },
            ...named(
              'GROUP',
              groups.map(({ groupId }) => groupId),
            ),
            ...named(
              'DEPARTMENT',
              departments.map(({ departmentId }) => departmentId),
            ),
            ...named(
              'FELLOWSHIP',
              fellowships.map(({ fellowshipId }) => fellowshipId),
            ),
          ],
        },
      },
    };
  }

  async getRecognition(id: string, user?: AuthenticatedUser) {
    const item = await this.prisma.recognition.findFirst({
      where: { id, hiddenForPrivateGroup: false },
      include: withRecipients,
    });
    if (!item) throw new NotFoundException('Recognition not found');
    return this.present(item, user);
  }

  /**
   * Checks each one can be recognised (active members other than yourself; public groups and
   * departments; fellowships), and works out who to tell. A notification carries the group it
   * came through, so it goes if that group turns private; anyone named another way gets none.
   */
  private async resolve(
    tx: Prisma.TransactionClient,
    refs: RecipientRef[],
    user?: AuthenticatedUser,
  ) {
    const keys = new Set(refs.map(({ type, id }) => `${type}:${id}`));
    if (keys.size !== refs.length)
      throw new BadRequestException('Each one can only be named once');
    const ids = (type: RecipientType) =>
      refs.filter((ref) => ref.type === type).map(({ id }) => id);
    const memberIds = ids('MEMBER');
    const groupIds = ids('GROUP');
    const departmentIds = ids('DEPARTMENT');
    const fellowshipIds = ids('FELLOWSHIP');
    const type = NotificationType.RECOGNITION;
    const notify = {
      user: {
        ...activeUser,
        notificationsPaused: false,
        notificationTypeMutes: { none: { type } },
      },
    };
    const names = new Map<string, string>();
    const tell = new Map<string, string | null>();
    const add = (userId: string, groupId: string | null) => {
      if (!tell.has(userId) || groupId === null) tell.set(userId, groupId);
    };

    if (memberIds.length) {
      const found = await tx.member.findMany({
        where: { id: { in: memberIds }, user: activeUser },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          title: true,
          addressByTitle: true,
          userId: true,
        },
      });
      if (found.length !== memberIds.length)
        throw new NotFoundException('Recipient not found');
      if (user && found.some((member) => member.userId === user.id))
        throw new BadRequestException('You can’t recognise yourself');
      for (const member of found)
        names.set(`MEMBER:${member.id}`, memberName(member));
      const eligible = await tx.user.findMany({
        where: {
          id: { in: found.map((member) => member.userId) },
          ...activeUser,
          notificationsPaused: false,
          notificationTypeMutes: { none: { type } },
        },
        select: { id: true },
      });
      for (const { id } of eligible) add(id, null);
    }
    if (groupIds.length) {
      // Held until this finishes, so a group can't turn private half way through.
      await tx.$queryRaw`SELECT "id" FROM "groups" WHERE "id" = ANY(${groupIds}::text[]) FOR SHARE`;
      const groups = await tx.group.findMany({
        where: { id: { in: groupIds }, archivedAt: null, isPrivate: false },
        select: { id: true, name: true },
      });
      if (groups.length !== groupIds.length)
        throw new NotFoundException('Recipient not found');
      for (const group of groups) names.set(`GROUP:${group.id}`, group.name);
      const members = await tx.groupMember.findMany({
        where: { groupId: { in: groupIds }, member: notify },
        select: { groupId: true, member: { select: { userId: true } } },
      });
      for (const { groupId, member } of members) add(member.userId, groupId);
    }
    if (departmentIds.length) {
      const departments = await tx.department.findMany({
        where: { id: { in: departmentIds }, archived: false, isPublic: true },
        select: { id: true, name: true },
      });
      if (departments.length !== departmentIds.length)
        throw new NotFoundException('Recipient not found');
      for (const department of departments)
        names.set(`DEPARTMENT:${department.id}`, department.name);
      const members = await tx.departmentMembership.findMany({
        where: { departmentId: { in: departmentIds }, member: notify },
        select: { member: { select: { userId: true } } },
      });
      for (const { member } of members) add(member.userId, null);
    }
    if (fellowshipIds.length) {
      const fellowships = await tx.fellowship.findMany({
        where: { id: { in: fellowshipIds } },
        select: { id: true, name: true },
      });
      if (fellowships.length !== fellowshipIds.length)
        throw new NotFoundException('Recipient not found');
      for (const fellowship of fellowships)
        names.set(`FELLOWSHIP:${fellowship.id}`, fellowship.name);
      const members = await tx.fellowshipMembership.findMany({
        where: { fellowshipId: { in: fellowshipIds }, member: notify },
        select: { member: { select: { userId: true } } },
      });
      for (const { member } of members) add(member.userId, null);
    }
    // The person giving the recognition doesn't need telling about it.
    if (user) tell.delete(user.id);
    const named: Named[] = refs.map((ref) => ({
      ...ref,
      name: names.get(`${ref.type}:${ref.id}`)!,
    }));
    return { named, tell };
  }

  private async notify(
    tx: Prisma.TransactionClient,
    recognitionId: string,
    recipientName: string,
    tell: Map<string, string | null>,
  ) {
    await tx.notification.createMany({
      data: [...tell].map(([userId, groupId]) => ({
        userId,
        type: NotificationType.RECOGNITION,
        title: 'New recognition',
        body: recipientName,
        targetKind: 'RECOGNITION',
        targetId: recognitionId,
        groupId,
      })),
      skipDuplicates: true,
    });
  }

  private rethrow(error: unknown, operation: string): never {
    if (
      error instanceof NotFoundException ||
      error instanceof BadRequestException ||
      error instanceof ForbiddenException
    )
      throw error;
    this.failure(operation);
  }

  async submitRecognition(dto: SubmitRecognitionDto, user?: AuthenticatedUser) {
    const authorName = this.authorName(dto, user);
    const refs: RecipientRef[] = dto.recipients ?? [
      { type: dto.recipientType!, id: dto.recipientId! },
    ];
    try {
      return await this.prisma.$transaction(async (tx) => {
        const { named, tell } = await this.resolve(tx, refs, user);
        const recipientName = joinNames(named.map(({ name }) => name));
        const item = await tx.recognition.create({
          data: {
            content: dto.content,
            authorName,
            authorUserId: user?.id ?? null,
            recipientType: named[0].type,
            recipientId: named[0].id,
            recipientName,
            recipients: {
              create: named.map(({ type, id, name }, position) => ({
                type,
                recipientId: id,
                name,
                position,
              })),
            },
          },
          include: withRecipients,
        });
        await this.notify(tx, item.id, recipientName, tell);
        return this.present(item, user);
      });
    } catch (error) {
      this.rethrow(error, 'store recognition');
    }
  }

  /** Names more people or groups in a recognition. Only the newly named are told. */
  addRecipients(
    id: string,
    dto: AddRecognitionRecipientsDto,
    user: AuthenticatedUser,
  ) {
    return this.updateRecognition(id, { recipients: dto.recipients }, user);
  }

  /**
   * Only whoever gave it: change the message, add people or groups, or both.
   * Only the newly named are notified.
   */
  async updateRecognition(
    id: string,
    dto: UpdateRecognitionDto,
    user: AuthenticatedUser,
  ) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "recognitions" WHERE "id" = ${id} FOR UPDATE`;
        const item = await tx.recognition.findFirst({
          where: { id, hiddenForPrivateGroup: false },
          include: withRecipients,
        });
        if (!item) throw new NotFoundException('Recognition not found');
        if (!this.isGiver(item, user))
          throw new ForbiddenException(
            'Only the person who gave this recognition can change it',
          );
        const content =
          dto.content !== undefined && dto.content !== item.content
            ? dto.content
            : undefined;
        const already = new Set(
          item.recipients.map(
            ({ type, recipientId }) => `${type}:${recipientId}`,
          ),
        );
        const fresh = (dto.recipients ?? []).filter(
          ({ type, id: recipientId }) => !already.has(`${type}:${recipientId}`),
        );
        if (!fresh.length) {
          if (content === undefined) return this.present(item, user);
          const edited = await tx.recognition.update({
            where: { id },
            data: { content },
            include: withRecipients,
          });
          return this.present(edited, user);
        }
        if (item.recipients.length + fresh.length > MAX_RECOGNISED)
          throw new BadRequestException(
            `A recognition can name up to ${MAX_RECOGNISED} people and groups`,
          );
        const { named, tell } = await this.resolve(tx, fresh, user);
        const recipientName = joinNames([
          ...item.recipients.map(({ name }) => name),
          ...named.map(({ name }) => name),
        ]);
        await tx.recognitionRecipient.createMany({
          data: named.map(({ type, id: recipientId, name }, index) => ({
            recognitionId: id,
            type,
            recipientId,
            name,
            position: item.recipients.length + index,
          })),
        });
        const updated = await tx.recognition.update({
          where: { id },
          data: { recipientName, content },
          include: withRecipients,
        });
        // Anyone already told (through someone named earlier) isn't told again.
        const told = await tx.notification.findMany({
          where: { targetKind: 'RECOGNITION', targetId: id },
          select: { userId: true },
        });
        for (const { userId } of told) tell.delete(userId);
        await this.notify(tx, id, recipientName, tell);
        return this.present(updated, user);
      });
    } catch (error) {
      this.rethrow(error, 'update recognition');
    }
  }

  /** For whoever gave it, and feed moderators. Its reactions, comments and notifications go too. */
  async deleteRecognition(id: string, user: AuthenticatedUser) {
    const item = await this.prisma.recognition.findUnique({
      where: { id },
      select: { authorUserId: true },
    });
    if (!item) throw new NotFoundException('Recognition not found');
    if (!this.canDelete(item, user))
      throw new ForbiddenException(
        'Only the person who gave this recognition can delete it',
      );
    await this.prisma.$transaction([
      this.prisma.notification.deleteMany({
        where: { targetKind: 'RECOGNITION', targetId: id },
      }),
      this.prisma.recognition.deleteMany({ where: { id } }),
    ]);
    return null;
  }

  async submitFeedback(dto: SubmitFeedbackDto, user?: AuthenticatedUser) {
    const authorName = this.authorName(dto, user);
    try {
      await this.prisma.feedback.create({
        data: { content: dto.content, authorName },
      });
    } catch {
      this.failure('store feedback');
    }
  }

  async listFeedback({ offset, limit }: ListRecognitionFeedbackDto) {
    try {
      const items = await this.prisma.feedback.findMany({
        select: { id: true, content: true, authorName: true, createdAt: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...offsetWindow({ offset, limit }),
      });
      return offsetResult(items, { offset, limit });
    } catch {
      this.failure('list feedback');
    }
  }
}
