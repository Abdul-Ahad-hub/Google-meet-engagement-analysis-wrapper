import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { MEET_MEETINGS_SERVICE } from '../common/constants/injection-tokens';
import { AuthenticatedUser, GoogleAuthGuard } from '../common/guards/GoogleAuthGuard';
import {
  AttendanceJoinDto,
  AttendanceLeaveDto,
  ConcludeMeetingDto,
  StartMeetingDto,
  UpdateAgendaDto,
} from '../dtos/MeetMeetingDtos';
import { MeetMeetingsService } from '../services/MeetMeetingsService';

/**
 * Meeting lifecycle, attendance, and agenda endpoints called by the Meet extension.
 * Auth header is optional here so normal participants can report attendance and
 * engagement seamlessly without mandatory OAuth sign-in.
 */
@Controller('meetings')
@UseGuards(GoogleAuthGuard)
export class MeetMeetingsController {
  constructor(
    @Inject(MEET_MEETINGS_SERVICE)
    private readonly meetingsService: MeetMeetingsService,
  ) {}

  @Post('start')
  @HttpCode(HttpStatus.CREATED)
  async startMeeting(@Body() dto: StartMeetingDto, @Req() req: { user?: AuthenticatedUser }) {
    if (req.user?.email && !dto.hostEmail) dto.hostEmail = req.user.email;
    return this.meetingsService.startMeeting(dto);
  }

  @Get(':meetingId/status')
  async getStatus(@Param('meetingId') meetingId: string) {
    return this.meetingsService.getMeetingStatus(meetingId);
  }

  @Put(':meetingId/agenda')
  @HttpCode(HttpStatus.OK)
  async updateAgenda(
    @Param('meetingId') meetingId: string,
    @Body() dto: UpdateAgendaDto,
    @Req() req: { user?: AuthenticatedUser },
  ) {
    if (req.user?.email && !dto.hostEmail) dto.hostEmail = req.user.email;
    return this.meetingsService.updateAgendaByMeetingCode(meetingId, dto);
  }

  @Post(':meetingId/attendance/join')
  @HttpCode(HttpStatus.CREATED)
  async recordJoin(
    @Param('meetingId') meetingId: string,
    @Body() dto: AttendanceJoinDto,
    @Req() req: { user?: AuthenticatedUser },
  ) {
    if (req.user?.email && !dto.participantEmail) dto.participantEmail = req.user.email;
    return this.meetingsService.recordJoin(meetingId, dto);
  }

  @Post(':meetingId/attendance/leave')
  @HttpCode(HttpStatus.OK)
  async recordLeave(
    @Param('meetingId') meetingId: string,
    @Body() dto: AttendanceLeaveDto,
    @Req() req: { user?: AuthenticatedUser },
  ) {
    if (req.user?.email && !dto.participantEmail) dto.participantEmail = req.user.email;
    return this.meetingsService.recordLeave(meetingId, dto);
  }

  @Post(':meetingId/conclude')
  @HttpCode(HttpStatus.OK)
  async concludeMeeting(
    @Param('meetingId') meetingId: string,
    @Body() dto: ConcludeMeetingDto,
    @Req() req: { user?: AuthenticatedUser },
  ) {
    if (req.user?.email && !dto.hostEmail) dto.hostEmail = req.user.email;
    return this.meetingsService.concludeMeeting(meetingId, dto);
  }
}
