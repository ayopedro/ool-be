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
  whatsappDigits,
} from './help-bank-policy';
import type {
  HandoverDto,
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
import {
  HELP_BANK_TERMS_UPDATED,
  hasCurrentTerms,
  takesOneRecipient,
} from './help-bank-terms';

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
  contactMethod: true,
  whatsappNumber: true,
  owner: { select: { email: true, member: { select: { firstName: true } } } },
  _count: { select: { interests: true, handovers: true } },
} satisfies Prisma.HelpOfferSelect;

/**
 * How to reach the person sharing an offer: their WhatsApp number or their email, whichever they
 * chose. Only for people who have shown interest (and the owner); everyone else gets null.
 */
export function offerContact(offer: {
  contactMethod: 'EMAIL' | 'WHATSAPP';
  whatsappNumber: string | null;
  owner: { email: string };
}) {
  return offer.contactMethod === 'WHATSAPP' && offer.whatsappNumber
    ? {
        method: 'WHATSAPP' as const,
        whatsapp: offer.whatsappNumber,
        email: null,
      }
    : { method: 'EMAIL' as const, whatsapp: null, email: offer.owner.email };
}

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
      contact:
        viewerId === offer.ownerUserId || interested?.has(offer.id)
          ? offerContact(offer)
          : null,
      interestCount: offer._count.interests,
      // Services stay up and say how many they've helped; never who.
      helpedCount: offer.type === 'SERVICE' ? offer._count.handovers : 0,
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
    if (dto.contactMethod === 'WHATSAPP' && !whatsappDigits(dto.whatsappNumber))
      throw new BadRequestException(
        'Add your WhatsApp number with the country code, such as +44 7700 900123',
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
      contactMethod: dto.contactMethod ?? 'EMAIL',
      whatsappNumber:
        dto.contactMethod === 'WHATSAPP'
          ? whatsappDigits(dto.whatsappNumber)
          : null,
    };
  }

  /** One live offer, for a link to it (say, in a WhatsApp message); your own at any stage. */
  async offer(id: string, viewer?: AuthenticatedUser) {
    const offer = await this.prisma.helpOffer.findUnique({
      where: { id },
      select: { ...publicOfferSelect, status: true },
    });
    if (
      !offer ||
      (offer.status !== 'APPROVED' && offer.ownerUserId !== viewer?.id)
    )
      throw new NotFoundException('Offer not found');
    const interested =
      viewer &&
      (await this.prisma.helpInterest.findUnique({
        where: { offerId_userId: { offerId: id, userId: viewer.id } },
        select: { offerId: true },
      }))
        ? new Set([id])
        : undefined;
    return {
      ...this.presentOffer(offer, viewer?.id, interested),
      status: offer.status,
    };
  }

  uploadPhoto(user: AuthenticatedUser, file: { buffer: Buffer } | undefined) {
    this.requireMember(user);
    return this.uploads.image(file, STORAGE_FOLDERS.helpBank);
  }

  /** Whether the person has agreed to the current Help Bank terms. */
  async terms(user: AuthenticatedUser) {
    const row = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { helpBankTermsAcceptedAt: true },
    });
    const acceptedAt = row?.helpBankTermsAcceptedAt ?? null;
    return {
      accepted: hasCurrentTerms(acceptedAt),
      acceptedAt,
      updatedAt: HELP_BANK_TERMS_UPDATED,
    };
  }

  async acceptTerms(user: AuthenticatedUser) {
    this.requireMember(user);
    await this.prisma.user.update({
      where: { id: user.id },
      data: { helpBankTermsAcceptedAt: new Date() },
    });
    return this.terms(user);
  }

  /** Sharing, asking and showing interest all need the terms agreed first. */
  private async requireTerms(user: AuthenticatedUser) {
    this.requireMember(user);
    if (!(await this.terms(user)).accepted)
      throw new ForbiddenException(
        'Please read and accept the Help Bank terms first',
      );
  }

  async createOffer(user: AuthenticatedUser, dto: OfferDto) {
    await this.requireTerms(user);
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
    await this.requireTerms(user);
    this.validateOffer(dto);
    const offer = await this.ownOffer(user, id);
    if (offer.status === 'TAKEN')
      throw new BadRequestException(
        'This has already gone to someone. Undo that first to change it.',
      );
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
    if (interested) await this.requireTerms(user);
    else this.requireMember(user);
    const offer = await this.prisma.helpOffer.findUnique({
      where: { id },
      select: {
        status: true,
        ownerUserId: true,
        contactMethod: true,
        whatsappNumber: true,
        owner: { select: { email: true } },
      },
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
    // Once interested, they can get in touch the way the person sharing chose.
    return {
      interested,
      interestCount,
      contact: interested ? offerContact(offer) : null,
    };
  }

  /**
   * Records who an offer went to: someone who showed interest, or someone else (null). An item or
   * room then comes off the listings as taken; a service stays up and counts the people helped.
   * The name stays between the owner, the recipient and the Help Bank team.
   */
  async addHandover(user: AuthenticatedUser, id: string, dto: HandoverDto) {
    const offer = await this.prisma.helpOffer.findUnique({
      where: { id },
      select: {
        id: true,
        type: true,
        title: true,
        status: true,
        ownerUserId: true,
        owner: { select: { member: { select: { firstName: true } } } },
      },
    });
    if (!offer || offer.ownerUserId !== user.id)
      throw new NotFoundException('Offer not found');
    if (offer.status !== 'APPROVED')
      throw new BadRequestException(
        offer.status === 'TAKEN'
          ? 'This has already gone to someone'
          : 'Only live offers can be marked as taken',
      );
    const recipientUserId = dto.recipientUserId ?? null;
    if (recipientUserId) {
      const interest = await this.prisma.helpInterest.findUnique({
        where: { offerId_userId: { offerId: id, userId: recipientUserId } },
        select: { userId: true },
      });
      if (!interest)
        throw new BadRequestException(
          'Choose someone who showed interest, or someone else',
        );
      const already = await this.prisma.helpHandover.findFirst({
        where: { offerId: id, recipientUserId },
        select: { id: true },
      });
      if (already)
        throw new BadRequestException('You have already recorded this person');
    }
    const one = takesOneRecipient(offer.type);
    const handover = await this.prisma.$transaction(async (tx) => {
      const created = await tx.helpHandover.create({
        data: { offerId: id, recipientUserId },
        select: { id: true, createdAt: true },
      });
      if (one)
        await tx.helpOffer.update({
          where: { id },
          data: { status: 'TAKEN' },
        });
      return created;
    });
    if (recipientUserId) {
      const giver = offer.owner.member?.firstName ?? 'Someone';
      await this.notifications.helpBank({
        recipientUserId,
        offerId: id,
        title: one ? 'It’s yours' : 'Thank you for using the Help Bank',
        body: one
          ? `${giver} has marked “${offer.title}” as gone to you.`
          : `${giver} has noted that “${offer.title}” helped you.`,
      });
    }
    return { ...handover, status: one ? 'TAKEN' : offer.status };
  }

  /** Takes back a record made by mistake; a taken item or room goes back on the listings. */
  async removeHandover(
    user: AuthenticatedUser,
    id: string,
    handoverId: string,
  ) {
    const offer = await this.ownOffer(user, id);
    const result = await this.prisma.helpHandover.deleteMany({
      where: { id: handoverId, offerId: id },
    });
    if (!result.count) throw new NotFoundException('Record not found');
    if (offer.status === 'TAKEN')
      await this.prisma.helpOffer.update({
        where: { id },
        data: { status: 'APPROVED' },
      });
    return { status: offer.status === 'TAKEN' ? 'APPROVED' : offer.status };
  }

  async createRequest(user: AuthenticatedUser, dto: HelpRequestDto) {
    await this.requireTerms(user);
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
          contactMethod: true,
          whatsappNumber: true,
          status: true,
          reviewNote: true,
          createdAt: true,
          handovers: {
            orderBy: { createdAt: 'asc' },
            select: {
              id: true,
              createdAt: true,
              recipient: {
                select: {
                  member: { select: { firstName: true, lastName: true } },
                },
              },
            },
          },
          interests: {
            orderBy: { createdAt: 'desc' },
            select: {
              message: true,
              createdAt: true,
              user: {
                select: {
                  id: true,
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
            select: {
              id: true,
              title: true,
              type: true,
              status: true,
              contactMethod: true,
              whatsappNumber: true,
              owner: {
                select: {
                  email: true,
                  member: { select: { firstName: true } },
                },
              },
              handovers: {
                where: { recipientUserId: user.id },
                select: { id: true },
                take: 1,
              },
            },
          },
        },
      }),
    ]);
    return {
      offers: offers.map(({ interests: list, handovers, ...offer }) => ({
        ...offer,
        // Who it went to: private to the owner (and the recipient and the Help Bank team).
        handovers: handovers.map((handover) => ({
          id: handover.id,
          name: handover.recipient ? fullName(handover.recipient.member) : null,
          createdAt: handover.createdAt,
        })),
        // People who show interest agree to share their name and email with the person offering.
        interests: list.map((interest) => ({
          userId: interest.user.id,
          name: fullName(interest.user.member),
          email: interest.user.email,
          message: interest.message,
          createdAt: interest.createdAt,
        })),
      })),
      requests,
      interests: interests.map(({ offer, createdAt }) => {
        const { handovers, contactMethod, whatsappNumber, owner, ...rest } =
          offer;
        const receivedByMe = handovers.length > 0;
        return {
          ...rest,
          sharedBy: owner.member?.firstName ?? null,
          // Still reachable while it's up, or once it has gone to them.
          contact:
            offer.status === 'APPROVED' || receivedByMe
              ? offerContact({ contactMethod, whatsappNumber, owner })
              : null,
          // Whether it went to them (or, for a service, helped them).
          receivedByMe,
          createdAt,
        };
      }),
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
        handovers: {
          orderBy: { createdAt: 'asc' },
          select: {
            createdAt: true,
            recipient: {
              select: {
                member: { select: { firstName: true, lastName: true } },
              },
            },
          },
        },
      },
    });
    return offers.map(({ owner, _count, handovers, ...offer }) => ({
      ...offer,
      ownerName: fullName(owner.member),
      ownerEmail: owner.email,
      interestCount: _count.interests,
      // The Help Bank team can see who things went to.
      handovers: handovers.map((handover) => ({
        name: handover.recipient ? fullName(handover.recipient.member) : null,
        createdAt: handover.createdAt,
      })),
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
    await this.notifications.helpBank({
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
