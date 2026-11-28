import {
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import type {
  CreateCounsellingRequestDto,
  ListCounsellingRequestsDto,
} from './counselling.dto';

@Injectable()
export class CounsellingService {
  private readonly logger = new Logger(CounsellingService.name);

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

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
        skip: offset,
        take: limit + 1,
        select: {
          id: true,
          email: true,
          name: true,
          message: true,
          createdAt: true,
        },
      });
      return {
        items: results.slice(0, limit),
        nextOffset: results.length > limit ? offset + limit : null,
      };
    } catch {
      this.logger.error('Failed to list counselling requests');
      throw new InternalServerErrorException();
    }
  }
}
