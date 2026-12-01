import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import { DEFAULT_PAGE_SIZE } from '../common/pagination';

type Operation =
  | 'findUnique'
  | 'findUniqueOrThrow'
  | 'findFirst'
  | 'findFirstOrThrow'
  | 'findMany'
  | 'create'
  | 'createMany'
  | 'createManyAndReturn'
  | 'update'
  | 'updateMany'
  | 'updateManyAndReturn'
  | 'upsert'
  | 'delete'
  | 'deleteMany'
  | 'count';

type ModelDelegate = {
  [K in Operation]: (...args: never[]) => PromiseLike<unknown>;
};

type FindManyArgs<T> = Prisma.Args<T, 'findMany'>;
type PaginationArgs<T> = Omit<
  FindManyArgs<T>,
  'skip' | 'take' | 'cursor' | 'distinct'
>;
type Cursor<T> =
  Prisma.Args<T, 'findUnique'> extends { where: infer W } ? W : never;
type OrderBy<T> =
  FindManyArgs<T> extends { orderBy?: infer O } ? NonNullable<O> : never;
type Item<T, A> =
  Prisma.Result<T, A, 'findMany'> extends (infer I)[] ? I : never;

export type PageOptions = {
  type: 'page';
  page?: number;
  pageSize?: number;
};

export type CursorOptions<T, A> = {
  type: 'cursor';
  pageSize?: number;
  cursor?: Cursor<T>;
  getCursor: (item: Item<T, A>) => Cursor<T>;
};

export abstract class CrudService<T extends ModelDelegate> {
  protected constructor(protected readonly model: T) {}

  private execute<O extends Operation, A>(
    operation: O,
    args: A,
  ): Promise<Prisma.Result<T, A, O>> {
    const method = this.model[operation] as (
      args: A,
    ) => Promise<Prisma.Result<T, A, O>>;
    return method.call(this.model, args);
  }

  findUnique<A extends Prisma.Args<T, 'findUnique'>>(
    args: Prisma.SelectSubset<A, Prisma.Args<T, 'findUnique'>>,
  ) {
    return this.execute<'findUnique', A>('findUnique', args);
  }

  findUniqueOrThrow<A extends Prisma.Args<T, 'findUniqueOrThrow'>>(
    args: Prisma.SelectSubset<A, Prisma.Args<T, 'findUniqueOrThrow'>>,
  ) {
    return this.execute<'findUniqueOrThrow', A>('findUniqueOrThrow', args);
  }

  findFirst(): Promise<Prisma.Result<T, {}, 'findFirst'>>;
  findFirst<A extends Prisma.Args<T, 'findFirst'>>(
    args: Prisma.SelectSubset<A, Prisma.Args<T, 'findFirst'>>,
  ): Promise<Prisma.Result<T, A, 'findFirst'>>;
  findFirst(args?: unknown): Promise<unknown> {
    return this.execute('findFirst', args);
  }

  findFirstOrThrow(): Promise<Prisma.Result<T, {}, 'findFirstOrThrow'>>;
  findFirstOrThrow<A extends Prisma.Args<T, 'findFirstOrThrow'>>(
    args: Prisma.SelectSubset<A, Prisma.Args<T, 'findFirstOrThrow'>>,
  ): Promise<Prisma.Result<T, A, 'findFirstOrThrow'>>;
  findFirstOrThrow(args?: unknown): Promise<unknown> {
    return this.execute('findFirstOrThrow', args);
  }

  findMany(): Promise<Prisma.Result<T, {}, 'findMany'>>;
  findMany<A extends Prisma.Args<T, 'findMany'>>(
    args: Prisma.SelectSubset<A, Prisma.Args<T, 'findMany'>>,
  ): Promise<Prisma.Result<T, A, 'findMany'>>;
  findMany(args?: unknown): Promise<unknown> {
    return this.execute('findMany', args);
  }

  create<A extends Prisma.Args<T, 'create'>>(
    args: Prisma.SelectSubset<A, Prisma.Args<T, 'create'>>,
  ) {
    return this.execute<'create', A>('create', args);
  }

  createMany<A extends Prisma.Args<T, 'createMany'>>(
    args: Prisma.SelectSubset<A, Prisma.Args<T, 'createMany'>>,
  ) {
    return this.execute<'createMany', A>('createMany', args);
  }

  createManyAndReturn<A extends Prisma.Args<T, 'createManyAndReturn'>>(
    args: Prisma.SelectSubset<A, Prisma.Args<T, 'createManyAndReturn'>>,
  ) {
    return this.execute<'createManyAndReturn', A>('createManyAndReturn', args);
  }

  update<A extends Prisma.Args<T, 'update'>>(
    args: Prisma.SelectSubset<A, Prisma.Args<T, 'update'>>,
  ) {
    return this.execute<'update', A>('update', args);
  }

  updateMany<A extends Prisma.Args<T, 'updateMany'>>(
    args: Prisma.SelectSubset<A, Prisma.Args<T, 'updateMany'>>,
  ) {
    return this.execute<'updateMany', A>('updateMany', args);
  }

  updateManyAndReturn<A extends Prisma.Args<T, 'updateManyAndReturn'>>(
    args: Prisma.SelectSubset<A, Prisma.Args<T, 'updateManyAndReturn'>>,
  ) {
    return this.execute<'updateManyAndReturn', A>('updateManyAndReturn', args);
  }

  upsert<A extends Prisma.Args<T, 'upsert'>>(
    args: Prisma.SelectSubset<A, Prisma.Args<T, 'upsert'>>,
  ) {
    return this.execute<'upsert', A>('upsert', args);
  }

  delete<A extends Prisma.Args<T, 'delete'>>(
    args: Prisma.SelectSubset<A, Prisma.Args<T, 'delete'>>,
  ) {
    return this.execute<'delete', A>('delete', args);
  }

  deleteMany(): Promise<Prisma.Result<T, {}, 'deleteMany'>>;
  deleteMany<A extends Prisma.Args<T, 'deleteMany'>>(
    args: Prisma.SelectSubset<A, Prisma.Args<T, 'deleteMany'>>,
  ): Promise<Prisma.Result<T, A, 'deleteMany'>>;
  deleteMany(args?: unknown): Promise<unknown> {
    return this.execute('deleteMany', args);
  }

  count(): Promise<number>;
  count<A extends Prisma.Args<T, 'count'>>(
    args: Prisma.SelectSubset<A, Prisma.Args<T, 'count'>>,
  ): Promise<Prisma.Result<T, A, 'count'>>;
  count(args?: unknown): Promise<unknown> {
    return this.execute('count', args);
  }

  async paginate<A extends PaginationArgs<T>>(
    args: Prisma.SelectSubset<A, PaginationArgs<T>>,
    options: PageOptions,
  ): Promise<{
    data: Item<T, A>[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }>;
  async paginate<A extends PaginationArgs<T> & { orderBy: OrderBy<T> }>(
    args: Prisma.SelectSubset<A, PaginationArgs<T>>,
    options: CursorOptions<T, A>,
  ): Promise<{
    data: Item<T, A>[];
    hasNextPage: boolean;
    nextCursor: Cursor<T> | null;
  }>;
  async paginate<A extends PaginationArgs<T>>(
    args: Prisma.SelectSubset<A, PaginationArgs<T>>,
    options: PageOptions | CursorOptions<T, A>,
  ) {
    const query = args as A & { where?: unknown };
    if (['skip', 'take', 'cursor', 'distinct'].some((key) => key in query)) {
      throw new BadRequestException(
        'Pagination controls must be passed in options',
      );
    }
    const pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE;
    if (
      !Number.isSafeInteger(pageSize) ||
      pageSize < 1 ||
      pageSize >= Number.MAX_SAFE_INTEGER
    ) {
      throw new BadRequestException('pageSize must be a positive safe integer');
    }

    if (options.type === 'page') {
      const page = options.page ?? 1;
      const skip = (page - 1) * pageSize;
      if (
        !Number.isSafeInteger(page) ||
        page < 1 ||
        !Number.isSafeInteger(skip)
      ) {
        throw new BadRequestException('page must be a positive safe integer');
      }

      const [data, total] = await Promise.all([
        this.execute('findMany', { ...query, skip, take: pageSize }) as Promise<
          Item<T, A>[]
        >,
        this.execute(
          'count',
          query.where === undefined ? {} : { where: query.where },
        ) as Promise<number>,
      ]);
      return {
        data,
        total,
        page,
        pageSize,
        totalPages: Math.ceil(total / pageSize),
      };
    }

    if (options.type !== 'cursor' || !('orderBy' in query) || !query.orderBy) {
      throw new BadRequestException('Cursor pagination requires an orderBy');
    }

    const data = (await this.execute('findMany', {
      ...query,
      ...(options.cursor ? { cursor: options.cursor, skip: 1 } : {}),
      take: pageSize + 1,
    })) as Item<T, A>[];
    const hasNextPage = data.length > pageSize;
    const items = data.slice(0, pageSize);
    return {
      data: items,
      hasNextPage,
      nextCursor: hasNextPage
        ? options.getCursor(items[items.length - 1])
        : null,
    };
  }
}
