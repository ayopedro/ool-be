import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { SubmitTestimonyDto } from './testimonies.dto';

const author = { id: true, firstName: true, lastName: true } as const;
const moderationSelect = {
  id: true,
  content: true,
  anonymous: true,
  status: true,
  createdAt: true,
  author: { select: author },
} as const;

@Injectable()
export class TestimoniesService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async submit(userId: string, dto: SubmitTestimonyDto) {
    const member = await this.prisma.member.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!member) throw new NotFoundException('Member profile not found');
    return this.prisma.testimony.create({
      data: { ...dto, authorId: member.id },
      select: {
        id: true,
        content: true,
        anonymous: true,
        status: true,
        createdAt: true,
      },
    });
  }

  async publicList() {
    const items = await this.prisma.testimony.findMany({
      where: { status: 'APPROVED' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        content: true,
        anonymous: true,
        createdAt: true,
        author: { select: { firstName: true, lastName: true } },
      },
    });
    return items.map(({ id, content, anonymous, createdAt, author }) => ({
      id,
      content,
      authorName: anonymous ? null : `${author.firstName} ${author.lastName}`,
      createdAt,
    }));
  }

  pending() {
    return this.prisma.testimony.findMany({
      where: { status: 'PENDING' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: moderationSelect,
    });
  }

  async review(id: string, status: 'APPROVED' | 'REJECTED') {
    return this.prisma.$transaction(async (tx) => {
      const result = await tx.testimony.updateMany({
        where: { id, status: 'PENDING' },
        data: { status },
      });
      if (!result.count) {
        const existing = await tx.testimony.findUnique({
          where: { id },
          select: { id: true },
        });
        if (!existing) throw new NotFoundException('Testimony not found');
        throw new ConflictException('Testimony has already been reviewed');
      }
      return tx.testimony.findUniqueOrThrow({
        where: { id },
        select: moderationSelect,
      });
    });
  }
}
