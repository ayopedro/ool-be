import { SetMetadata } from '@nestjs/common';

export const API_RESPONSE_METADATA_KEY = 'apiResponseMetadata';

export interface ApiResponseMetadataOptions {
  message: string;
}

export const ApiResponseMetadata = (metadata: ApiResponseMetadataOptions) =>
  SetMetadata(API_RESPONSE_METADATA_KEY, metadata);
