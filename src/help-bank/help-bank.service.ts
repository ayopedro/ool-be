import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../database/prisma.service';
import type { AuthenticatedUser } from '../auth/authenticated-request';
import { STORAGE_FOLDERS } from '../storage/object-storage';
import { UploadService } from '../uploads/upload.service';
import {
  canModerateHelpBank,
  missingPrice,
  missingRoomDetails,
  statusAfterOwnerEdit,
  validOfferPhotos,
} from './help-bank-policy';
import type {
  HelpRequestDto,
  InterestDto,
  ListOffersDto,
  OfferDto,
  RequestListDto,
  ReviewDecisionDto,
  ReviewListDto,
} from './help-bank.dto';
import { offsetResult, offsetWindow } from '../common/pagination';
import { NotificationsService } from '../notifications/notifications.service';

/** What the person who shared an offer is told about the review. */
export function reviewNotice(
  title: string,
  decision: ReviewDecisionDto['decision'],
  note: string | null,
) {
  const reason = note ? ` ${note}` : '';
  if (decision === 'APPROVED')
    return {
      title: 'Your Help Bank offer is live',
      body: `“${title}” is now on the Help Bank for others to see.`,
    };
  if (decision === 'CHANGES_REQUESTED')
    return {
      title: 'Your Help Bank offer needs a change',
      body: `“${title}” needs a small change before it goes live.${reason}`,
    };
  return {
    title: 'Your Help Bank offer wasn’t approved',
    body: `“${title}” won’t be shared on the Help Bank.${reason}`,
  };
}

const publicOfferSelect = {
  id: true,
  type: true,
  title: true,
  category: true,
  description: true,
  location: true,
  roomPrice: true,
  roomAvailability: true,
  itemPricePence: true,
  photos: true,
  createdAt: true,
  ownerUserId: true,
  owner: { select: { member: { select: { firstName: true } } } },
  _count: { select: { interests: true } },
} satisfies Prisma.HelpOfferSelect;

type PublicOfferRecord = Prisma.HelpOfferGetPayload<{
  select: typeof publicOfferSelect;
}>;

function fullName(
  member: { firstName: string; lastName: string } | null | undefined,
) {
  return member ? `${member.firstName} ${member.lastName}` : null;
}

@Injectable()
export class HelpBankService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly uploads: UploadService,
    private readonly notifications: NotificationsService,
  ) {}

  private requireMember(user: AuthenticatedUser) {
    if (!user.member)
      throw new ForbiddenException(
        'Complete your profile to use the Help Bank',
      );
  }

  private presentOffer(
    offer: PublicOfferRecord,
    viewerId?: string,
    interested?: Set<string>,
  ) {
    return {
      id: offer.id,
      type: offer.type,
      title: offer.title,
      category: offer.category,
      description: offer.description,
      location: offer.location,
      roomPrice: offer.roomPrice,
      roomAvailability: offer.roomAvailability,
      itemPricePence: offer.itemPricePence,
      photos: offer.photos,
      createdAt: offer.createdAt,
      sharedBy: offer.owner.member?.firstName ?? null,
      interestCount: offer._count.interests,
      isMine: viewerId === offer.ownerUserId,
      interested: interested?.has(offer.id) ?? false,
    };
  }

  /** Categories with something on offer right now, most offers first, for the filter chips. */
  async categories() {
    const rows = await this.prisma.helpOffer.groupBy({
      by: ['category'],
      where: { status: 'APPROVED' },
      _count: { _all: true },
    });
    const merged = new Map<string, { name: string; count: number }>();
    for (const row of rows) {
      const name = row.category.trim();
      if (!name) continue;
      const key = name.toLowerCase();
      const entry = merged.get(key) ?? { name, count: 0 };
      entry.count += row._count._all;
      merged.set(key, entry);
    }
    return [...merged.values()].sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name),
    );
  }

  async listOffers(query: ListOffersDto, viewer?: AuthenticatedUser) {
    const term = query.q?.trim();
    const where: Prisma.HelpOfferWhereInput = {
      status: 'APPROVED',
      ...(query.type ? { type: query.type } : {}),
      ...(query.category
        ? { category: { equals: query.category, mode: 'insensitive' as const } }
        : {}),
      ...(term
        ? {
            OR: ['title', 'category', 'description', 'location'].map(
              (field) => ({
                [field]: { contains: term, mode: 'insensitive' as const },
              }),
            ),
          }
        : {}),
    };
    const rows = await this.prisma.helpOffer.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...offsetWindow(query),
      select: publicOfferSelect,
    });
    const { items: page, nextOffset } = offsetResult(rows, query);
    const interested = viewer
      ? new Set(
          (
            await this.prisma.helpInterest.findMany({
              where: {
                userId: viewer.id,
                offerId: { in: page.map((offer) => offer.id) },
              },
              select: { offerId: true },
            })
          ).map((row) => row.offerId),
        )
      : undefined;
    return {
      items: page.map((offer) =>
        this.presentOffer(offer, viewer?.id, interested),
      ),
      nextOffset,
      canModerate: canModerateHelpBank(viewer),
    };
  }

  private validateOffer(dto: OfferDto) {
    if (!validOfferPhotos(dto.photos))
      throw new BadRequestException(
        'Add up to 4 photos uploaded through the Help Bank',
      );
    const missing = missingRoomDetails(dto);
    if (missing.length)
      throw new BadRequestException(
        'Rooms need a general location and when they’re available',
      );
    if (missingPrice(dto))
      throw new BadRequestException(
        dto.type === 'ITEM'
          ? 'Items need a price: enter 0 if it’s free'
          : 'Add a price, even a rough one, such as “£15–£25 an hour” or “Free”',
      );
  }

  private offerData(dto: OfferDto) {
    const room = dto.type === 'ROOM';
    return {
      type: dto.type,
      title: dto.title,
      category: dto.category,
      description: dto.description,
      location: dto.location ?? null,
      // Services and rooms: the price in words, as it can vary.
      roomPrice: dto.type === 'ITEM' ? null : (dto.roomPrice ?? null),
      roomAvailability: room ? (dto.roomAvailability ?? null) : null,
      itemPricePence: dto.type === 'ITEM' ? (dto.itemPricePence ?? null) : null,
      photos: dto.photos ?? [],
    };
  }

  uploadPhoto(user: AuthenticatedUser, file: { buffer: Buffer } | undefined) {
    this.requireMember(user);
    return this.uploads.image(file, STORAGE_FOLDERS.helpBank);
  }

  async createOffer(user: AuthenticatedUser, dto: OfferDto) {
    this.requireMember(user);
    this.validateOffer(dto);
    const offer = await this.prisma.helpOffer.create({
      data: { ...this.offerData(dto), ownerUserId: user.id },
      select: { id: true, status: true },
    });
    return offer;
  }

  private async ownOffer(user: AuthenticatedUser, id: string) {
    const offer = await this.prisma.helpOffer.findUnique({
      where: { id },
      select: { ownerUserId: true, status: true },
    });
    if (!offer || offer.ownerUserId !== user.id)
      throw new NotFoundException('Offer not found');
    return offer;
  }

  async updateOffer(user: AuthenticatedUser, id: string, dto: OfferDto) {
    this.validateOffer(dto);
    const offer = await this.ownOffer(user, id);
    return this.prisma.helpOffer.update({
      where: { id },
      data: {
        ...this.offerData(dto),
        status: statusAfterOwnerEdit(offer.status),
        reviewNote: null,
        reviewedAt: null,
      },
      select: { id: true, status: true },
    });
  }

  async closeOffer(user: AuthenticatedUser, id: string) {
    await this.ownOffer(user, id);
    return this.prisma.helpOffer.update({
      where: { id },
      data: { status: 'CLOSED' },
      select: { id: true, status: true },
    });
  }

  async setInterest(
    user: AuthenticatedUser,
    id: string,
    interested: boolean,
    dto?: InterestDto,
  ) {
    this.requireMember(user);
    const offer = await this.prisma.helpOffer.findUnique({
      where: { id },
      select: { status: true, ownerUserId: true },
    });
    if (!offer || offer.status !== 'APPROVED')
      throw new NotFoundException('Offer not found');
    if (offer.ownerUserId === user.id)
      throw new BadRequestException(
        'You cannot show interest in your own offer',
      );
    if (interested) {
      await this.prisma.helpInterest.upsert({
        where: { offerId_userId: { offerId: id, userId: user.id } },
        create: { offerId: id, userId: user.id, message: dto?.message ?? null },
        update: { message: dto?.message ?? null },
      });
    } else {
      await this.prisma.helpInterest.deleteMany({
        where: { offerId: id, userId: user.id },
      });
    }
    const interestCount = await this.prisma.helpInterest.count({
      where: { offerId: id },
    });
    return { interested, interestCount };
  }

  async createRequest(user: AuthenticatedUser, dto: HelpRequestDto) {
    this.requireMember(user);
    return this.prisma.helpRequest.create({
      data: { userId: user.id, title: dto.title, details: dto.details },
      select: { id: true, status: true },
    });
  }

  async mine(user: AuthenticatedUser) {
    const [offers, requests, interests] = await Promise.all([
      this.prisma.helpOffer.findMany({
        where: { ownerUserId: user.id },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          type: true,
          title: true,
          category: true,
          description: true,
          location: true,
          roomPrice: true,
          roomAvailability: true,
          itemPricePence: true,
          photos: true,
          status: true,
          reviewNote: true,
          createdAt: true,
          interests: {
            orderBy: { createdAt: 'desc' },
            select: {
              message: true,
              createdAt: true,
              user: {
                select: {
                  email: true,
                  member: { select: { firstName: true, lastName: true } },
                },
              },
            },
          },
        },
      }),
      this.prisma.helpRequest.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          title: true,
          details: true,
          status: true,
          createdAt: true,
        },
      }),
      this.prisma.helpInterest.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: 'desc' },
        select: {
          createdAt: true,
          offer: {
            select: { id: true, title: true, type: true, status: true },
          },
        },
      }),
    ]);
    return {
      offers: offers.map(({ interests: list, ...offer }) => ({
        ...offer,
        // People who show interest agree to share their name and email with the person offering.
        interests: list.map((interest) => ({
          name: fullName(interest.user.member),
          email: interest.user.email,
          message: interest.message,
          createdAt: interest.createdAt,
        })),
      })),
      requests,
      interests: interests.map((interest) => ({
        ...interest.offer,
        createdAt: interest.createdAt,
      })),
    };
  }

  private requireModerator(user: AuthenticatedUser) {
    if (!canModerateHelpBank(user)) throw new ForbiddenException();
  }

  async reviewOffers(user: AuthenticatedUser, query: ReviewListDto) {
    this.requireModerator(user);
    const offers = await this.prisma.helpOffer.findMany({
      where: { status: query.status },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 100,
      select: {
        id: true,
        type: true,
        title: true,
        category: true,
        description: true,
        location: true,
        roomPrice: true,
        roomAvailability: true,
        itemPricePence: true,
        photos: true,
        status: true,
        reviewNote: true,
        createdAt: true,
        owner: {
          select: {
            email: true,
            member: { select: { firstName: true, lastName: true } },
          },
        },
        _count: { select: { interests: true } },
      },
    });
    return offers.map(({ owner, _count, ...offer }) => ({
      ...offer,
      ownerName: fullName(owner.member),
      ownerEmail: owner.email,
      interestCount: _count.interests,
    }));
  }

  async decide(user: AuthenticatedUser, id: string, dto: ReviewDecisionDto) {
    this.requireModerator(user);
    const offer = await this.prisma.helpOffer.findUnique({
      where: { id },
      select: { id: true, title: true, ownerUserId: true },
    });
    if (!offer) throw new NotFoundException('Offer not found');
    const reviewed = await this.prisma.helpOffer.update({
      where: { id },
      data: {
        status: dto.decision,
        reviewNote: dto.note ?? null,
        reviewedAt: new Date(),
      },
      select: { id: true, status: true, reviewNote: true },
    });
    await this.notifications.helpBankReviewed({
      recipientUserId: offer.ownerUserId,
      offerId: offer.id,
      ...reviewNotice(offer.title, dto.decision, reviewed.reviewNote),
    });
    return reviewed;
  }

  async reviewRequests(user: AuthenticatedUser, query: RequestListDto) {
    this.requireModerator(user);
    const requests = await this.prisma.helpRequest.findMany({
      where: query.status
        ? { status: query.status }
        : { status: { not: 'RESOLVED' } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 100,
      select: {
        id: true,
        title: true,
        details: true,
        status: true,
        createdAt: true,
        user: {
          select: {
            email: true,
            member: {
              select: { firstName: true, lastName: true, phone: true },
            },
          },
        },
      },
    });
    return requests.map(({ user: requester, ...request }) => ({
      ...request,
      requesterName: fullName(requester.member),
      requesterEmail: requester.email,
      requesterPhone: requester.member?.phone ?? null,
    }));
  }

  async setRequestStatus(
    user: AuthenticatedUser,
    id: string,
    status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED',
  ) {
    this.requireModerator(user);
    const request = await this.prisma.helpRequest.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!request) throw new NotFoundException('Request not found');
    return this.prisma.helpRequest.update({
      where: { id },
      data: { status },
      select: { id: true, status: true },
    });
  }
}
