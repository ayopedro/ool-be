import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UploadedFile,
  UseGuards,
} from '@nestjs/common';
import { ImageUpload } from '../uploads/image-upload.decorator';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import type {
  AuthenticatedRequest,
  RequestWithUser,
} from '../auth/authenticated-request';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { OptionalAuth } from '../common/decorators/optional-auth.decorator';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import { array, object } from '../common/swagger-models';
import {
  HandoverDto,
  HelpRequestDto,
  InterestDto,
  ListOffersDto,
  OfferDto,
  RequestListDto,
  RequestStatusDto,
  ReviewDecisionDto,
  ReviewListDto,
} from './help-bank.dto';
import { HELP_BANK_MODERATE_SCOPE } from './help-bank-policy';
import { HelpBankService } from './help-bank.service';
import { Audit } from '../audit/audit-action.decorator';

const uuid = { type: 'string', format: 'uuid' } as const;
const text = { type: 'string' } as const;
const nullableText = { type: 'string', nullable: true } as const;
const date = { type: 'string', format: 'date-time' } as const;
const integer = { type: 'integer' } as const;
const boolean = { type: 'boolean' } as const;
const offerType = { type: 'string', enum: ['ITEM', 'SERVICE', 'ROOM'] };
const offerStatus = {
  type: 'string',
  enum: [
    'PENDING',
    'APPROVED',
    'CHANGES_REQUESTED',
    'DECLINED',
    'CLOSED',
    'TAKEN',
  ],
};
const requestStatus = {
  type: 'string',
  enum: ['OPEN', 'IN_PROGRESS', 'RESOLVED'],
};
const offerFields = {
  id: uuid,
  type: offerType,
  title: text,
  category: text,
  description: text,
  location: nullableText,
  roomPrice: nullableText,
  roomAvailability: nullableText,
  itemPricePence: {
    type: 'integer',
    nullable: true,
    description: "An item's price in pence; 0 is free.",
  },
  photos: array(text),
  createdAt: date,
};
const offerContact = {
  ...object({
    method: { type: 'string', enum: ['EMAIL', 'WHATSAPP'] },
    whatsapp: {
      ...nullableText,
      description: 'Digits with the country code, for https://wa.me/<digits>.',
    },
    email: nullableText,
  }),
  nullable: true,
  description:
    'How to reach the person sharing it: only for people who have shown interest, and the owner.',
};
const publicOffer = object({
  ...offerFields,
  sharedBy: nullableText,
  interestCount: integer,
  contact: offerContact,
  helpedCount: {
    ...integer,
    description: 'Services only: how many people it has helped. Never who.',
  },
  isMine: boolean,
  interested: boolean,
});
const handover = object({ id: uuid, name: nullableText, createdAt: date });
const termsState = object({
  accepted: boolean,
  acceptedAt: { ...date, nullable: true },
  updatedAt: date,
});
const offerResult = object({ id: uuid, status: offerStatus });
const ownOffer = object({
  ...offerFields,
  contactMethod: { type: 'string', enum: ['EMAIL', 'WHATSAPP'] },
  whatsappNumber: nullableText,
  status: offerStatus,
  reviewNote: nullableText,
  handovers: array(handover),
  interests: array(
    object({
      userId: uuid,
      name: nullableText,
      email: text,
      message: nullableText,
      createdAt: date,
    }),
  ),
});
const ownRequest = object({
  id: uuid,
  title: text,
  details: text,
  status: requestStatus,
  createdAt: date,
});
const reviewOffer = object({
  ...offerFields,
  status: offerStatus,
  reviewNote: nullableText,
  ownerName: nullableText,
  ownerEmail: text,
  interestCount: integer,
  handovers: array(object({ name: nullableText, createdAt: date })),
});
const reviewRequest = object({
  id: uuid,
  title: text,
  details: text,
  status: requestStatus,
  createdAt: date,
  requesterName: nullableText,
  requesterEmail: text,
  requesterPhone: nullableText,
});
const interestResult = object({
  interested: boolean,
  interestCount: integer,
  contact: offerContact,
});

@ApiTags('Help Bank')
@Controller('help-bank')
export class HelpBankController {
  constructor(private readonly service: HelpBankService) {}

  @Get('offers')
  @OptionalAuth()
  @ApiOperation({
    summary: 'List approved Help Bank offers',
    description:
      'Open to everyone. Signed-in members also see which offers they are interested in.',
  })
  @ApiEnvelope(
    200,
    object({
      items: array(publicOffer),
      nextOffset: { type: 'integer', nullable: true },
      canModerate: boolean,
    }),
  )
  @ApiErrors(400, 401)
  list(@Query() query: ListOffersDto, @Req() request: AuthenticatedRequest) {
    return this.service.listOffers(query, request.user);
  }

  @Get('offers/:id')
  @OptionalAuth()
  @ApiOperation({
    summary: 'One approved Help Bank offer',
    description:
      'For links to an offer. Your own offers are found at any stage. How to get in touch is included only once you have shown interest.',
  })
  @ApiEnvelope(200, object({ ...publicOffer.properties, status: offerStatus }))
  @ApiErrors(404)
  offer(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.offer(id, request.user);
  }

  @Get('categories')
  @OptionalAuth()
  @ApiOperation({
    summary: 'Categories with approved offers',
    description: 'Each category and how many offers it has, most first.',
  })
  categories() {
    return this.service.categories();
  }

  @Post('photos')
  @UseGuards(ThrottlerGuard)
  @ApiOperation({
    summary: 'Upload a photo for an offer (JPEG, PNG or WebP up to 5 MiB)',
  })
  @ApiErrors(400, 401, 403, 413, 429, 503)
  @ImageUpload()
  photo(
    @Req() request: RequestWithUser,
    @UploadedFile() file: { buffer: Buffer } | undefined,
  ) {
    return this.service.uploadPhoto(request.user, file);
  }

  @Audit('help_offer_create')
  @Post('offers')
  @UseGuards(ThrottlerGuard)
  @ApiOperation({
    summary:
      'Share an item, service or room. It is reviewed before it appears.',
  })
  @ApiEnvelope(201, offerResult)
  @ApiErrors(400, 401, 403, 429)
  create(@Req() request: RequestWithUser, @Body() dto: OfferDto) {
    return this.service.createOffer(request.user, dto);
  }

  @Audit('help_offer_update')
  @Put('offers/:id')
  @ApiOperation({ summary: 'Edit your offer. It goes back for review.' })
  @ApiEnvelope(200, offerResult)
  @ApiErrors(400, 401, 404)
  update(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OfferDto,
  ) {
    return this.service.updateOffer(request.user, id, dto);
  }

  @Audit('help_offer_close')
  @Post('offers/:id/close')
  @ApiOperation({
    summary:
      'Close your offer once it has been given or is no longer available',
  })
  @ApiEnvelope(201, offerResult)
  @ApiErrors(400, 401, 404)
  close(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.closeOffer(request.user, id);
  }

  @Audit('help_offer_handover')
  @Post('offers/:id/handovers')
  @ApiOperation({
    summary: 'Record who your offer went to',
    description:
      'Someone who showed interest, or null for someone else. An item or room comes off the listings as taken; a service stays up and counts the people it has helped. The name is seen only by you, them and the Help Bank team.',
  })
  @ApiEnvelope(201, object({ id: uuid, createdAt: date, status: offerStatus }))
  @ApiErrors(400, 401, 404)
  addHandover(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: HandoverDto,
  ) {
    return this.service.addHandover(request.user, id, dto);
  }

  @Audit('help_offer_handover_remove')
  @Delete('offers/:id/handovers/:handoverId')
  @ApiOperation({
    summary: 'Undo a record of who your offer went to',
    description: 'A taken item or room goes back on the listings.',
  })
  @ApiEnvelope(200, object({ status: offerStatus }))
  @ApiErrors(400, 401, 404)
  removeHandover(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('handoverId', ParseUUIDPipe) handoverId: string,
  ) {
    return this.service.removeHandover(request.user, id, handoverId);
  }

  @Get('terms')
  @ApiOperation({
    summary: 'Whether you have agreed to the current Help Bank terms',
    description:
      'Sharing, asking for help and showing interest need them agreed; people are asked again when they change.',
  })
  @ApiEnvelope(200, termsState)
  @ApiErrors(401)
  terms(@Req() request: RequestWithUser) {
    return this.service.terms(request.user);
  }

  @Audit('help_bank_terms_accept')
  @Post('terms')
  @ApiOperation({ summary: 'Agree to the Help Bank terms' })
  @ApiEnvelope(201, termsState)
  @ApiErrors(401, 403)
  acceptTerms(@Req() request: RequestWithUser) {
    return this.service.acceptTerms(request.user);
  }

  @Audit('help_offer_interest')
  @Put('offers/:id/interest')
  @ApiOperation({
    summary: 'Show interest in an offer',
    description:
      'Your name and email are shared with the person offering so they can contact you.',
  })
  @ApiEnvelope(200, interestResult)
  @ApiErrors(400, 401, 403, 404)
  interest(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: InterestDto,
  ) {
    return this.service.setInterest(request.user, id, true, dto);
  }

  @Audit('help_offer_withdraw')
  @Delete('offers/:id/interest')
  @ApiOperation({ summary: 'Withdraw your interest' })
  @ApiEnvelope(200, interestResult)
  @ApiErrors(400, 401, 403, 404)
  withdraw(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.setInterest(request.user, id, false);
  }

  @Audit('help_request_create')
  @Post('requests')
  @UseGuards(ThrottlerGuard)
  @ApiOperation({
    summary: 'Ask for help privately. Only Help Bank moderators see requests.',
  })
  @ApiEnvelope(201, object({ id: uuid, status: requestStatus }))
  @ApiErrors(400, 401, 403, 429)
  request(@Req() request: RequestWithUser, @Body() dto: HelpRequestDto) {
    return this.service.createRequest(request.user, dto);
  }

  @Get('me')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Your offers, interests and requests' })
  @ApiEnvelope(
    200,
    object({
      offers: array(ownOffer),
      requests: array(ownRequest),
      interests: array(
        object({
          id: uuid,
          title: text,
          type: offerType,
          status: offerStatus,
          sharedBy: nullableText,
          contact: offerContact,
          receivedByMe: boolean,
          createdAt: date,
        }),
      ),
    }),
  )
  @ApiErrors(401)
  mine(@Req() request: RequestWithUser) {
    return this.service.mine(request.user);
  }

  @Get('review/offers')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Offers to review',
    description: 'Requires helpbank:moderate.',
  })
  @AdminScopes(HELP_BANK_MODERATE_SCOPE)
  @ApiEnvelope(200, array(reviewOffer))
  @ApiErrors(400, 401, 403)
  reviewOffers(@Req() request: RequestWithUser, @Query() query: ReviewListDto) {
    return this.service.reviewOffers(request.user, query);
  }

  @Audit('help_offer_review')
  @Patch('review/offers/:id')
  @ApiOperation({
    summary: 'Approve, request changes to, or decline an offer',
    description: 'Requires helpbank:moderate.',
  })
  @AdminScopes(HELP_BANK_MODERATE_SCOPE)
  @ApiEnvelope(
    200,
    object({ id: uuid, status: offerStatus, reviewNote: nullableText }),
  )
  @ApiErrors(400, 401, 403, 404)
  decide(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewDecisionDto,
  ) {
    return this.service.decide(request.user, id, dto);
  }

  @Get('review/requests')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Private help requests',
    description: 'Requires helpbank:moderate.',
  })
  @AdminScopes(HELP_BANK_MODERATE_SCOPE)
  @ApiEnvelope(200, array(reviewRequest))
  @ApiErrors(400, 401, 403)
  reviewRequests(
    @Req() request: RequestWithUser,
    @Query() query: RequestListDto,
  ) {
    return this.service.reviewRequests(request.user, query);
  }

  @Audit('help_request_review')
  @Patch('review/requests/:id')
  @ApiOperation({
    summary: 'Update a help request status',
    description: 'Requires helpbank:moderate.',
  })
  @AdminScopes(HELP_BANK_MODERATE_SCOPE)
  @ApiEnvelope(200, object({ id: uuid, status: requestStatus }))
  @ApiErrors(400, 401, 403, 404)
  requestStatus(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RequestStatusDto,
  ) {
    return this.service.setRequestStatus(request.user, id, dto.status);
  }
}
