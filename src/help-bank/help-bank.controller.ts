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
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import type {
  AuthenticatedRequest,
  RequestWithUser,
} from '../auth/authenticated-request';
import { AdminScopes } from '../common/decorators/admin-scopes.decorator';
import { OptionalAuth } from '../common/decorators/optional-auth.decorator';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import { array, object } from '../common/swagger-models';
import { MAX_IMAGE_BYTES } from '../uploads/upload.service';
import {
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
  enum: ['PENDING', 'APPROVED', 'CHANGES_REQUESTED', 'DECLINED', 'CLOSED'],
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
  photos: array(text),
  createdAt: date,
};
const publicOffer = object({
  ...offerFields,
  sharedBy: nullableText,
  interestCount: integer,
  isMine: boolean,
  interested: boolean,
});
const offerResult = object({ id: uuid, status: offerStatus });
const ownOffer = object({
  ...offerFields,
  status: offerStatus,
  reviewNote: nullableText,
  interests: array(
    object({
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
const interestResult = object({ interested: boolean, interestCount: integer });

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
  @ApiConsumes('multipart/form-data')
  @ApiEnvelope(201, object({ url: text }))
  @ApiErrors(400, 401, 403, 413, 429, 503)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
    }),
  )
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
