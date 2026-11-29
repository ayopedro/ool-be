import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { IMAGE_FOLDERS, type ImageFolder } from './upload.service';

export class ImageUploadQueryDto {
  @ApiPropertyOptional({
    enum: IMAGE_FOLDERS,
    default: 'general',
    description: 'Folder under images/ in the storage bucket.',
  })
  @IsOptional()
  @IsIn(IMAGE_FOLDERS)
  folder?: ImageFolder;
}
