import {
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import type {
  CreateCounsellingRequestDto,
  ListCounsellingRequestsDto,
} from './counselling.dto';
import { offsetResult, offsetWindow } from '../common/pagination';

@Injectable()
export class CounsellingService {
  private readonly logger = new Logger(CounsellingService.name);

  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateCounsellingRequestDto): Promise<void> {
    try {
      await this.prisma.counsellingRequest.create({
        data: { email: dto.email, name: dto.name, message: dto.message },
      });
    } catch {
      this.logger.error('Failed to store a counselling request');
      throw new InternalServerErrorException();
    }
  }

  async list({ offset, limit }: ListCounsellingRequestsDto) {
    try {
      const results = await this.prisma.counsellingRequest.findMany({
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...offsetWindow({ offset, limit }),
        select: {
          id: true,
          email: true,
          name: true,
          message: true,
          createdAt: true,
        },
      });
      return offsetResult(results, { offset, limit });
    } catch {
      this.logger.error('Failed to list counselling requests');
      throw new InternalServerErrorException();
    }
  }
}
