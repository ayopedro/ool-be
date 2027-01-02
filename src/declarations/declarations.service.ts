import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import type {
  DeclarationDto,
  DeclarationOrderDto,
  UpdateDeclarationDto,
} from './declarations.dto';

const select = { id: true, title: true, body: true, updatedAt: true } as const;

/** The church's declarations: admins add, edit, remove and order them; anyone can read them. */
@Injectable()
export class DeclarationsService {
  constructor(private readonly prisma: PrismaService) {}

  list() {
    return this.prisma.declaration.findMany({
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
      select,
    });
  }

  /** A new declaration goes at the end. */
  async create(dto: DeclarationDto) {
    const last = await this.prisma.declaration.aggregate({
      _max: { position: true },
    });
    return this.prisma.declaration.create({
      data: {
        title: dto.title,
        body: dto.body,
        position: (last._max.position ?? -1) + 1,
      },
      select,
    });
  }

  async update(id: string, dto: UpdateDeclarationDto) {
    await this.find(id);
    return this.prisma.declaration.update({
      where: { id },
      data: { title: dto.title, body: dto.body },
      select,
    });
  }

  async remove(id: string) {
    await this.find(id);
    await this.prisma.declaration.delete({ where: { id } });
    return { deleted: true };
  }

  /** Puts them in the order given, which must name every declaration once. */
  async reorder(dto: DeclarationOrderDto) {
    const existing = await this.prisma.declaration.findMany({
      select: { id: true },
    });
    const known = new Set(existing.map((item) => item.id));
    if (dto.ids.length !== known.size || dto.ids.some((id) => !known.has(id)))
      throw new BadRequestException(
        'The list changed while you were ordering it. Reload and try again.',
      );
    await this.prisma.$transaction(
      dto.ids.map((id, position) =>
        this.prisma.declaration.update({ where: { id }, data: { position } }),
      ),
    );
    return this.list();
  }

  private async find(id: string) {
    const found = await this.prisma.declaration.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!found) throw new NotFoundException('Declaration not found');
  }
}
