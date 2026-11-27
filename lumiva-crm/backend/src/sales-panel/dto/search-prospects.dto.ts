import { IsBooleanString, IsOptional, IsString, MinLength } from 'class-validator';

export class SearchProspectsDto {
  @IsString()
  @MinLength(1)
  city: string;

  @IsString()
  @MinLength(1)
  businessType: string;

  @IsOptional()
  @IsString()
  pageToken?: string;

  /** Retained for compatibility; contact details are now fetched by the contacts action. */
  @IsOptional()
  @IsBooleanString()
  refresh?: string;
}
