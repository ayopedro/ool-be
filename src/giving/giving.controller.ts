import { Body, Controller, Inject, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { OptionalAuth } from '../common/decorators/optional-auth.decorator';
import type { RequestWithUser } from '../auth/authenticated-request';
import { GivingCheckoutDto } from './giving.dto';
import { GivingService } from './giving.service';

@ApiTags('Giving')
@Controller('giving')
export class GivingController {
  constructor(@Inject(GivingService) private readonly giving: GivingService) {}

  @Post('checkout')
  @OptionalAuth()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Start an online gift and get the secure payment page address',
  })
  checkout(@Body() dto: GivingCheckoutDto, @Req() request: RequestWithUser) {
    return this.giving.checkout(dto, request.user?.id);
  }
}
