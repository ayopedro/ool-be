import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Audit } from '../audit/audit-action.decorator';
import type { RequestWithUser } from '../auth/authenticated-request';
import { array, object } from '../common/swagger-models';
import { ApiEnvelope, ApiErrors } from '../common/swagger-responses';
import {
  FamilyNameDto,
  RequestSpouseDto,
  SpouseWithoutAccountDto,
} from './spouses.dto';
import { SpousesService } from './spouses.service';

const text = { type: 'string' as const };
const personFields = {
  memberId: { type: 'string' as const, format: 'uuid' },
  firstName: text,
  lastName: text,
  name: text,
  photoUrl: { type: 'string' as const, nullable: true },
};
const waiting = object({
  ...personFields,
  createdAt: { type: 'string', format: 'date-time' },
});
const spouseState = object({
  spouse: { ...object(personFields), nullable: true },
  sent: { ...waiting, nullable: true },
  received: array(waiting),
  withoutAccount: {
    ...object({
      firstName: text,
      lastName: text,
      name: text,
      email: { type: 'string', nullable: true },
    }),
    nullable: true,
  },
  /** The family name the couple chose, without "family"; null works it out from their surnames. */
  familyName: { type: 'string', nullable: true },
  /** What they can choose from: each surname, and both together. One surname: nothing to choose. */
  familyNameOptions: array(text),
  /** "Shaw-Carter family", as admins see it; null without a spouse. */
  familyNameShown: { type: 'string', nullable: true },
});

/** Linking two members as a married couple: one asks, the other confirms. */
@ApiTags('Spouses')
@Controller('members/me/spouse')
export class SpousesController {
  constructor(private readonly spouses: SpousesService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Your spouse and spouse requests',
    description:
      'Your confirmed spouse, the request you’re waiting on, and requests waiting for you.',
  })
  @ApiEnvelope(200, spouseState)
  @ApiErrors(401, 404)
  mine(@Req() request: RequestWithUser) {
    return this.spouses.mine(request.user.id);
  }

  @Put()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Audit('spouse_request')
  @ApiOperation({
    summary: 'Ask a member to confirm they’re your spouse',
    description:
      'Replaces a request you were waiting on. If they already asked you, you’re linked straight away. Fails if either of you has a spouse or your wedding dates differ.',
  })
  @ApiEnvelope(200, spouseState)
  @ApiErrors(400, 401, 404, 409)
  ask(@Req() request: RequestWithUser, @Body() dto: RequestSpouseDto) {
    return this.spouses.request(request.user.id, dto.memberId);
  }

  @Delete()
  @HttpCode(200)
  @Audit('spouse_unlink')
  @ApiOperation({
    summary: 'Remove your spouse',
    description: 'Unlinks you both. Wedding dates stay as they are.',
  })
  @ApiEnvelope(200, spouseState)
  @ApiErrors(400, 401, 404)
  unlink(@Req() request: RequestWithUser) {
    return this.spouses.unlink(request.user.id);
  }

  @Delete('request')
  @HttpCode(200)
  @ApiOperation({ summary: 'Take back the spouse request you sent' })
  @ApiEnvelope(200, spouseState)
  @ApiErrors(401, 404)
  cancel(@Req() request: RequestWithUser) {
    return this.spouses.cancel(request.user.id);
  }

  @Post('requests/:memberId/accept')
  @HttpCode(200)
  @Audit('spouse_confirm')
  @ApiOperation({
    summary: 'Confirm a member is your spouse',
    description:
      'Links you both. Whichever of you has a wedding date gives it to the other.',
  })
  @ApiEnvelope(200, spouseState)
  @ApiErrors(400, 401, 404, 409)
  accept(
    @Req() request: RequestWithUser,
    @Param('memberId', ParseUUIDPipe) memberId: string,
  ) {
    return this.spouses.accept(request.user.id, memberId);
  }

  @Delete('requests/:memberId')
  @HttpCode(200)
  @ApiOperation({ summary: 'Decline a spouse request' })
  @ApiEnvelope(200, spouseState)
  @ApiErrors(401, 404)
  decline(
    @Req() request: RequestWithUser,
    @Param('memberId', ParseUUIDPipe) memberId: string,
  ) {
    return this.spouses.decline(request.user.id, memberId);
  }

  @Put('family-name')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Audit('family_name')
  @ApiOperation({
    summary: 'Choose your family name',
    description:
      'One of familyNameOptions (each of your surnames, or both together), or null to work it out from your surnames. Your linked spouse gets the same choice.',
  })
  @ApiEnvelope(200, spouseState)
  @ApiErrors(400, 401, 404)
  setFamilyName(@Req() request: RequestWithUser, @Body() dto: FamilyNameDto) {
    return this.spouses.setFamilyName(request.user.id, dto.name ?? null);
  }

  @Put('without-account')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Audit('spouse_without_account')
  @ApiOperation({
    summary: 'Add a spouse who has no account',
    description:
      'Their name, and optionally their email: when it signs up, they get your spouse request. If the email already has an account, the request goes now (`alreadyHasAccount`).',
  })
  @ApiEnvelope(200, spouseState)
  @ApiErrors(400, 401, 404, 409)
  addWithoutAccount(
    @Req() request: RequestWithUser,
    @Body() dto: SpouseWithoutAccountDto,
  ) {
    return this.spouses.addWithoutAccount(request.user.id, dto);
  }

  @Delete('without-account')
  @HttpCode(200)
  @ApiOperation({ summary: 'Remove a spouse who has no account' })
  @ApiEnvelope(200, spouseState)
  @ApiErrors(401, 404)
  removeWithoutAccount(@Req() request: RequestWithUser) {
    return this.spouses.removeWithoutAccount(request.user.id);
  }

  @Post('without-account/invite')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Audit('spouse_invite')
  @ApiOperation({
    summary: 'Invite a spouse who has no account to join',
    description:
      'Emails them a link to sign up, with your spouse request waiting. If the email already has an account, the request goes now.',
  })
  @ApiEnvelope(200, spouseState)
  @ApiErrors(400, 401, 404, 409, 503)
  inviteWithoutAccount(@Req() request: RequestWithUser) {
    return this.spouses.inviteWithoutAccount(request.user.id);
  }
}
