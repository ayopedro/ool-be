import {
  BadRequestException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { NotificationType } from '../generated/prisma/client';
import type {
  ListRecognitionFeedbackDto,
  RecipientQueryDto,
  SubmitFeedbackDto,
  SubmitRecognitionDto,
} from './recognition-feedback.dto';

const activeUser = { isActive: true, isSuspended: false, emailVerified: true };

@Injectable()
export class RecognitionFeedbackService {
  private readonly logger = new Logger(RecognitionFeedbackService.name);

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private authorName(dto: SubmitFeedbackDto) {
    if (dto.anonymous && dto.authorName !== undefined)
      throw new BadRequestException(
        'Anonymous submissions must omit authorName',
      );
    return dto.anonymous ? null : dto.authorName!.trim();
  }

  private failure(operation: string): never {
    this.logger.error(`Failed to ${operation}`);
    throw new InternalServerErrorException();
  }

  async recipients({ q, offset, limit }: RecipientQueryDto) {
    const items = await this.prisma.member.findMany({
      where: {
        user: activeUser,
        OR: [
          { firstName: { contains: q, mode: 'insensitive' } },
          { lastName: { contains: q, mode: 'insensitive' } },
        ],
      },
      select: { id: true, firstName: true, lastName: true },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }, { id: 'asc' }],
      skip: offset,
      take: limit + 1,
    });
    return {
      items: items.slice(0, limit),
      nextOffset: items.length > limit ? offset + limit : null,
    };
  }

  private present(item: {
    id: string;
    content: string;
    authorName: string | null;
    recipientType: 'MEMBER' | 'GROUP';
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
    const item = await this.prisma.recognition.findUnique({ where: { id } });
    if (!item) throw new NotFoundException('Recognition not found');
    return this.present(item);
  }

  async submitRecognition(dto: SubmitRecognitionDto) {
    const authorName = this.authorName(dto);
    try {
      return await this.prisma.$transaction(async (tx) => {
        let recipientName: string;
        let userIds: string[];
        const type = NotificationType.RECOGNITION;
        if (dto.recipientType === 'MEMBER') {
          const member = await tx.member.findFirst({
            where: { id: dto.recipientId, user: activeUser },
            select: { firstName: true, lastName: true, userId: true },
          });
          if (!member) throw new NotFoundException('Recipient not found');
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
        } else {
          const group = await tx.group.findFirst({
            where: { id: dto.recipientId, archivedAt: null },
            select: { name: true },
          });
          if (!group) throw new NotFoundException('Recipient not found');
          recipientName = group.name;
          const members = await tx.groupMember.findMany({
            where: {
              groupId: dto.recipientId,
              member: {
                user: {
                  ...activeUser,
                  notificationTypeMutes: { none: { type } },
                },
              },
            },
            select: { member: { select: { userId: true } } },
          });
          userIds = members.map(({ member }) => member.userId);
        }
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
          })),
          skipDuplicates: true,
        });
        return this.present(item);
      });
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      this.failure('store recognition');
    }
  }

  async submitFeedback(dto: SubmitFeedbackDto) {
    const authorName = this.authorName(dto);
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
