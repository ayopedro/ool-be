import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class RequestSpouseDto {
  @ApiProperty({ format: 'uuid', description: 'The member to ask.' })
  @IsUUID()
  memberId: string;
}
