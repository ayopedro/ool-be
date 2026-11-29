import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Inject,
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
import { OptionalAuth } from '../common/decorators/optional-auth.decorator';
import { ApiErrors } from '../common/swagger-responses';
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
import { HelpBankService } from './help-bank.service';

@ApiTags('Help Bank')
@Controller('help-bank')
export class HelpBankController {
  constructor(
    @Inject(HelpBankService) private readonly service: HelpBankService,
  ) {}

  @Get('offers')
  @OptionalAuth()
  @ApiOperation({
    summary: 'List approved Help Bank offers',
    description:
      'Open to everyone. Signed-in members also see which offers they are interested in.',
  })
  @ApiErrors(400)
  list(@Query() query: ListOffersDto, @Req() request: AuthenticatedRequest) {
    return this.service.listOffers(query, request.user);
  }

  @Post('photos')
  @UseGuards(ThrottlerGuard)
  @ApiOperation({
    summary: 'Upload a photo for an offer (JPEG, PNG or WebP up to 5 MiB)',
  })
  @ApiConsumes('multipart/form-data')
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

  @Post('offers')
  @UseGuards(ThrottlerGuard)
  @ApiOperation({
    summary:
      'Share an item, service or room. It is reviewed before it appears.',
  })
  @ApiErrors(400, 401, 403, 429)
  create(@Req() request: RequestWithUser, @Body() dto: OfferDto) {
    return this.service.createOffer(request.user, dto);
  }

  @Put('offers/:id')
  @ApiOperation({ summary: 'Edit your offer. It goes back for review.' })
  @ApiErrors(400, 401, 404)
  update(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OfferDto,
  ) {
    return this.service.updateOffer(request.user, id, dto);
  }

  @Post('offers/:id/close')
  @ApiOperation({
    summary:
      'Close your offer once it has been given or is no longer available',
  })
  @ApiErrors(401, 404)
  close(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.closeOffer(request.user, id);
  }

  @Put('offers/:id/interest')
  @ApiOperation({
    summary: 'Show interest in an offer',
    description:
      'Your name and email are shared with the person offering so they can contact you.',
  })
  @ApiErrors(400, 401, 403, 404)
  interest(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: InterestDto,
  ) {
    return this.service.setInterest(request.user, id, true, dto);
  }

  @Delete('offers/:id/interest')
  @ApiOperation({ summary: 'Withdraw your interest' })
  @ApiErrors(401, 403, 404)
  withdraw(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.setInterest(request.user, id, false);
  }

  @Post('requests')
  @UseGuards(ThrottlerGuard)
  @ApiOperation({
    summary: 'Ask for help privately. Only Help Bank moderators see requests.',
  })
  @ApiErrors(400, 401, 403, 429)
  request(@Req() request: RequestWithUser, @Body() dto: HelpRequestDto) {
    return this.service.createRequest(request.user, dto);
  }

  @Get('me')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Your offers, interests and requests' })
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
  @ApiErrors(400, 401, 403)
  reviewOffers(@Req() request: RequestWithUser, @Query() query: ReviewListDto) {
    return this.service.reviewOffers(request.user, query);
  }

  @Patch('review/offers/:id')
  @ApiOperation({
    summary: 'Approve, request changes to, or decline an offer',
    description: 'Requires helpbank:moderate.',
  })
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
  @ApiErrors(400, 401, 403)
  reviewRequests(
    @Req() request: RequestWithUser,
    @Query() query: RequestListDto,
  ) {
    return this.service.reviewRequests(request.user, query);
  }

  @Patch('review/requests/:id')
  @ApiOperation({
    summary: 'Update a help request status',
    description: 'Requires helpbank:moderate.',
  })
  @ApiErrors(400, 401, 403, 404)
  requestStatus(
    @Req() request: RequestWithUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RequestStatusDto,
  ) {
    return this.service.setRequestStatus(request.user, id, dto.status);
  }
}
