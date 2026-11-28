import { applyDecorators, SetMetadata } from '@nestjs/common';
import { IS_PUBLIC_KEY } from './is-public.decorator';

export const OPTIONAL_AUTH_KEY = 'optionalAuth';

export const OptionalAuth = () =>
  applyDecorators(
    SetMetadata(IS_PUBLIC_KEY, true),
    SetMetadata(OPTIONAL_AUTH_KEY, true),
  );
