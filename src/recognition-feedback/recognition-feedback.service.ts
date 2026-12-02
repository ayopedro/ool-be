import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { NotificationType } from '../generated/prisma/client';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import type {
  ListRecognitionFeedbackDto,
  RecipientQueryDto,
  SubmitFeedbackDto,
  SubmitRecognitionDto,
  RecipientType,
} from './recognition-feedback.dto';

const activeUser = { isActive: true, isSuspended: false, emailVerified: true };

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
    const page = { skip: offset, take: limit + 1 };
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
          select: { id: true, firstName: true, lastName: true },
          orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }, { id: 'asc' }],
          ...page,
        });
        items = members.map((member) => ({
          ...member,
          name: `${member.firstName} ${member.lastName}`,
        }));
      }
    }
    return {
      items: items.slice(0, limit),
      nextOffset: items.length > limit ? offset + limit : null,
    };
  }

  private present(item: {
    id: string;
    content: string;
    authorName: string | null;
    recipientType: RecipientType;
    recipientId: string;
    recipientName: string;
    createdAt: Date;
  }) {
    return {
      id: item.id,
      content: item.content,
      authorName: item.authorName,
      recipient: {
        type: item.recipientType,
        id: item.recipientId,
        name: item.recipientName,
      },
      createdAt: item.createdAt,
    };
  }

  async listRecognitions({ offset, limit }: ListRecognitionFeedbackDto) {
    const items = await this.prisma.recognition.findMany({
      where: { hiddenForPrivateGroup: false },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: offset,
      take: limit + 1,
    });
    return {
      items: items.slice(0, limit).map((item) => this.present(item)),
      nextOffset: items.length > limit ? offset + limit : null,
    };
  }

  async getRecognition(id: string) {
    const item = await this.prisma.recognition.findFirst({
      where: { id, hiddenForPrivateGroup: false },
    });
    if (!item) throw new NotFoundException('Recognition not found');
    return this.present(item);
  }

  async submitRecognition(dto: SubmitRecognitionDto, user?: AuthenticatedUser) {
    const authorName = this.authorName(dto, user);
    try {
      return await this.prisma.$transaction(async (tx) => {
        let recipientName: string;
        let userIds: string[];
        const type = NotificationType.RECOGNITION;
        const notify = {
          user: { ...activeUser, notificationTypeMutes: { none: { type } } },
        };
        if (dto.recipientType === 'MEMBER') {
          const member = await tx.member.findFirst({
            where: { id: dto.recipientId, user: activeUser },
            select: { firstName: true, lastName: true, userId: true },
          });
          if (!member) throw new NotFoundException('Recipient not found');
          if (user && member.userId === user.id)
            throw new BadRequestException('You can’t recognise yourself');
          recipientName = `${member.firstName} ${member.lastName}`;
          const eligible = await tx.user.findMany({
            where: {
              id: member.userId,
              ...activeUser,
              notificationTypeMutes: { none: { type } },
            },
            select: { id: true },
          });
          userIds = eligible.map(({ id }) => id);
        } else if (dto.recipientType === 'GROUP') {
          await tx.$queryRaw`SELECT "id" FROM "groups" WHERE "id" = ${dto.recipientId} FOR SHARE`;
          const group = await tx.group.findFirst({
            where: { id: dto.recipientId, archivedAt: null, isPrivate: false },
            select: { name: true },
          });
          if (!group) throw new NotFoundException('Recipient not found');
          recipientName = group.name;
          const members = await tx.groupMember.findMany({
            where: { groupId: dto.recipientId, member: notify },
            select: { member: { select: { userId: true } } },
          });
          userIds = members.map(({ member }) => member.userId);
        } else if (dto.recipientType === 'DEPARTMENT') {
          const department = await tx.department.findFirst({
            where: { id: dto.recipientId, archived: false, isPublic: true },
            select: { name: true },
          });
          if (!department) throw new NotFoundException('Recipient not found');
          recipientName = department.name;
          const members = await tx.departmentMembership.findMany({
            where: { departmentId: dto.recipientId, member: notify },
            select: { member: { select: { userId: true } } },
          });
          userIds = members.map(({ member }) => member.userId);
        } else {
          const fellowship = await tx.fellowship.findFirst({
            where: { id: dto.recipientId },
            select: { name: true },
          });
          if (!fellowship) throw new NotFoundException('Recipient not found');
          recipientName = fellowship.name;
          const members = await tx.fellowshipMembership.findMany({
            where: { fellowshipId: dto.recipientId, member: notify },
            select: { member: { select: { userId: true } } },
          });
          userIds = members.map(({ member }) => member.userId);
        }
        // The person giving the recognition doesn't need telling about it.
        if (user) userIds = userIds.filter((id) => id !== user.id);
        const item = await tx.recognition.create({
          data: {
            content: dto.content,
            authorName,
            recipientType: dto.recipientType,
            recipientId: dto.recipientId,
            recipientName,
          },
        });
        await tx.notification.createMany({
          data: userIds.map((userId) => ({
            userId,
            type,
            title: 'New recognition',
            body: recipientName,
            targetKind: 'RECOGNITION',
            targetId: item.id,
            groupId: dto.recipientType === 'GROUP' ? dto.recipientId : null,
          })),
          skipDuplicates: true,
        });
        return this.present(item);
      });
    } catch (error) {
      if (
        error instanceof NotFoundException ||
        error instanceof BadRequestException
      )
        throw error;
      this.failure('store recognition');
    }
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
        skip: offset,
        take: limit + 1,
      });
      return {
        items: items.slice(0, limit),
        nextOffset: items.length > limit ? offset + limit : null,
      };
    } catch {
      this.failure('list feedback');
    }
  }
}
