import { CrudService } from '../src/database/crud.service';
import type { Prisma, PrismaClient } from './.generated/prisma/client';

class UserService extends CrudService<PrismaClient['user']> {
  constructor(model: PrismaClient['user']) {
    super(model);
  }
}

declare const users: UserService;

const selected: Promise<{ name: string } | null> = users.findUnique({
  where: { id: 1 },
  select: { name: true },
});
const all: Promise<{ id: number; name: string }[]> = users.findMany();
const first: Promise<{ id: number; name: string } | null> = users.findFirst();
const count: Promise<number> = users.count();
const created: Promise<{ name: string }> = users.create({
  data: { name: 'Ada' },
  select: { name: true },
});
const counts: Promise<{ id: number }> = users.count({ select: { id: true } });
const related: Promise<
  { id: number; name: string; posts: { id: number; authorId: number }[] }[]
> = users.findMany({ include: { posts: true } });
const page: Promise<{
  data: { name: string }[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> = users.paginate({ select: { name: true } }, { type: 'page' });
const cursor = users.paginate(
  { select: { id: true }, orderBy: { id: 'asc' } },
  { type: 'cursor', getCursor: (item) => ({ id: item.id }) },
);
const cursorResult: Promise<{
  data: { id: number }[];
  hasNextPage: boolean;
  nextCursor: Prisma.UserWhereUniqueInput | null;
}> = cursor;

// @ts-expect-error Unknown fields must be rejected.
users.findUnique({ where: { nonexistent: 1 } });
// @ts-expect-error Prisma does not allow select and include together.
users.findMany({ select: { name: true }, include: { posts: true } });
// @ts-expect-error Pagination owns skip and take.
users.paginate({ skip: 1 }, { type: 'page' });
// @ts-expect-error Cursor pagination requires an explicit order.
users.paginate({}, { type: 'cursor', getCursor: (item) => ({ id: item.id }) });
users.paginate(
  { select: { id: true }, orderBy: { id: 'asc' } },
  // @ts-expect-error Selected records do not contain the name field.
  { type: 'cursor', getCursor: (item) => ({ id: item.name }) },
);

void [selected, all, first, count, created, counts, related, page, cursorResult];
