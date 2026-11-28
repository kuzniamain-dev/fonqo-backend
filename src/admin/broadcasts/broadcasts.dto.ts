import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  BUTTON_STYLES,
  MAX_ALBUM_ITEMS,
  MAX_BUTTONS_PER_ROW,
  MAX_BUTTON_ROWS,
  MEDIA_KINDS,
  type ButtonStyle,
  type MediaKind,
} from './broadcast-content';
import {
  MAX_USERNAME_INPUT_LENGTH,
  normalizeUsername,
  REGISTRATION_FILTERS,
  SEGMENT_FILTERS,
  type RegistrationFilter,
  type SegmentFilter,
} from './broadcast-audience';

const FILE_ID_PATTERN = /^[A-Za-z0-9_-]{1,512}$/;
const MAX_HTML_LENGTH = 32_768;

export class BroadcastAudienceDto {
  @IsOptional()
  @IsIn(SEGMENT_FILTERS)
  segment?: SegmentFilter;

  @IsOptional()
  @IsIn(REGISTRATION_FILTERS)
  registration?: RegistrationFilter;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3650)
  days?: number;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? normalizeUsername(value) : value,
  )
  @IsString()
  @MaxLength(MAX_USERNAME_INPUT_LENGTH)
  username?: string;
}

export class BroadcastMediaDto {
  @IsIn(MEDIA_KINDS)
  kind: MediaKind;

  @IsString()
  @Matches(FILE_ID_PATTERN)
  fileId: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  fileName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  mimeType?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  size?: number | null;
}

export class BroadcastButtonDto {
  @IsString()
  @MaxLength(64)
  text: string;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  url?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  copyText?: string | null;

  @IsOptional()
  @IsIn(BUTTON_STYLES)
  style?: ButtonStyle | null;
}

export class BroadcastButtonRowDto {
  @IsArray()
  @ArrayMaxSize(MAX_BUTTONS_PER_ROW)
  @ValidateNested({ each: true })
  @Type(() => BroadcastButtonDto)
  buttons: BroadcastButtonDto[];
}

export class BroadcastOptionsDto {
  @IsOptional() @IsBoolean() silent?: boolean;
  @IsOptional() @IsBoolean() protect?: boolean;
  @IsOptional() @IsBoolean() disablePreview?: boolean;
  @IsOptional() @IsBoolean() previewAboveText?: boolean;
  @IsOptional() @IsBoolean() previewLarge?: boolean;
  @IsOptional() @IsString() @MaxLength(2048) previewUrl?: string | null;
  @IsOptional() @IsBoolean() captionAbove?: boolean;
  @IsOptional() @IsBoolean() mediaSpoiler?: boolean;
}

export class BroadcastContentDto {
  @IsOptional()
  @IsString()
  @MaxLength(MAX_HTML_LENGTH)
  html?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_ALBUM_ITEMS + 1)
  @ValidateNested({ each: true })
  @Type(() => BroadcastMediaDto)
  media?: BroadcastMediaDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_BUTTON_ROWS + 1)
  @ValidateNested({ each: true })
  @Type(() => BroadcastButtonRowDto)
  rows?: BroadcastButtonRowDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => BroadcastOptionsDto)
  options?: BroadcastOptionsDto;
}

export class CreateBroadcastDto {
  @IsUUID()
  requestId: string;

  @ValidateNested()
  @Type(() => BroadcastAudienceDto)
  audience: BroadcastAudienceDto;

  @ValidateNested()
  @Type(() => BroadcastContentDto)
  content: BroadcastContentDto;

  @IsOptional()
  @IsISO8601({ strict: true })
  scheduledAt?: string;
}

export class TestBroadcastDto {
  @ValidateNested()
  @Type(() => BroadcastContentDto)
  content: BroadcastContentDto;
}

export class UploadBroadcastMediaDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsIn(MEDIA_KINDS)
  kind: MediaKind;
}

export class ListBroadcastsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

export class BroadcastRecipientDto {
  name: string;
  username: string;
}

export class BroadcastAudienceCountDto {
  count: number;
  segment: Record<SegmentFilter, number>;
  registration: Record<RegistrationFilter, number>;
  recipient: BroadcastRecipientDto | null;
  transport: 'telegram' | 'simulator' | 'off';
}

export class BroadcastDeliveryCountsDto {
  pending: number;
  sent: number;
  unreachable: number;
  failed: number;
}

export class BroadcastAudienceResponseDto {
  segment: SegmentFilter;
  registration: RegistrationFilter;
  days: number;
  username?: string;
}

export class BroadcastDto {
  id: string;
  status: 'scheduled' | 'sending' | 'completed' | 'cancelled' | 'failed';
  audience: BroadcastAudienceResponseDto;
  content: BroadcastContentDto;
  scheduledAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  createdByName: string | null;
  recipientCount: number;
  counts: BroadcastDeliveryCountsDto;
  failureCode: string | null;
  failureMessage: string | null;
}

export class BroadcastPageDto {
  items: BroadcastDto[];
  total: number;
  page: number;
  pageCount: number;
}
