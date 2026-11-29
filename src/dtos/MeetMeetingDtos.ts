import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  ValidateNested,
} from 'class-validator';

export class AgendaTopicDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsString()
  @IsNotEmpty()
  title!: string;

  @IsNumber()
  @Min(0)
  startMin!: number;

  @IsNumber()
  @Min(0)
  endMin!: number;
}

export class StartMeetingDto {
  @IsString()
  @IsNotEmpty()
  meetingId!: string;

  @IsOptional()
  @IsString()
  meetingTitle?: string | null;

  @IsOptional()
  @IsEmail()
  hostEmail?: string | null;

  @IsOptional()
  @IsString()
  hostName?: string | null;

  @IsOptional()
  @IsUUID()
  sessionId?: string | null;

  @IsOptional()
  @IsDateString()
  startedAt?: string | null;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AgendaTopicDto)
  agendaTopics?: AgendaTopicDto[];
}

export class UpdateAgendaDto {
  @IsOptional()
  @IsEmail()
  hostEmail?: string | null;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AgendaTopicDto)
  agendaTopics!: AgendaTopicDto[];
}

export class AttendanceJoinDto {
  @IsOptional()
  @IsUUID()
  sessionId?: string | null;

  @IsOptional()
  @IsEmail()
  participantEmail?: string | null;

  @IsOptional()
  @IsString()
  participantName?: string | null;

  @IsOptional()
  @IsString()
  role?: string | null;

  @IsOptional()
  @IsString()
  meetingTitle?: string | null;

  @IsOptional()
  @IsDateString()
  joinedAt?: string | null;
}

export class AttendanceLeaveDto {
  @IsOptional()
  @IsUUID()
  sessionId?: string | null;

  @IsOptional()
  @IsEmail()
  participantEmail?: string | null;

  @IsOptional()
  @IsDateString()
  leftAt?: string | null;

  @IsOptional()
  @IsString()
  leaveReason?: string | null;
}

export class ConcludeMeetingDto {
  @IsOptional()
  @IsEmail()
  hostEmail?: string | null;

  @IsOptional()
  @IsBoolean()
  endedForEveryone?: boolean;

  @IsOptional()
  @IsDateString()
  concludedAt?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  durationMinutes?: number;
}
