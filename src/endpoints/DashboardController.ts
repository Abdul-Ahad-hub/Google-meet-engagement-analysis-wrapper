import {
  Body,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Put,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';

import {
  MEET_ENGAGEMENT_SERVICE,
  MEET_MEETINGS_SERVICE,
} from '../common/constants/injection-tokens';
import { AuthenticatedUser, GoogleAuthGuard } from '../common/guards/GoogleAuthGuard';
import { UpdateAgendaDto } from '../dtos/MeetMeetingDtos';
import type { IMeetEngagementService } from '../interfaces/service/IMeetEngagementService';
import { MeetMeetingsService } from '../services/MeetMeetingsService';

/**
 * Authenticated endpoints for the Google Meet Analytics Dashboard.
 * Supports Brevo Email OTP session tokens (`v1.*`) as well as Google Bearer tokens.
 */
@Controller('engagement/me')
@UseGuards(GoogleAuthGuard)
export class DashboardController {
  constructor(
    @Inject(MEET_ENGAGEMENT_SERVICE)
    private readonly meetEngagementService: IMeetEngagementService,
    @Inject(MEET_MEETINGS_SERVICE)
    private readonly meetingsService: MeetMeetingsService,
  ) {}

  @Get('sessions')
  async listSessions(@Req() req: { user?: AuthenticatedUser }) {
    const email = this.requireEmail(req.user);
    return { sessions: await this.meetEngagementService.listUserSessions(email) };
  }

  @Get('sessions/:sessionId')
  async getSession(
    @Param('sessionId', new ParseUUIDPipe({ version: '4' })) sessionId: string,
    @Req() req: { user?: AuthenticatedUser },
  ) {
    const email = this.requireEmail(req.user);
    const report = await this.meetEngagementService.getUserSessionReport(sessionId, email);
    if (!report) throw new NotFoundException('Session not found');
    return report;
  }

  @Get('meetings')
  async listMeetings(@Req() req: { user?: AuthenticatedUser }) {
    const email = this.requireEmail(req.user);
    return { meetings: await this.meetingsService.listHostMeetings(email) };
  }

  @Get('meetings/:id')
  async getMeeting(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: { user?: AuthenticatedUser },
  ) {
    const email = this.requireEmail(req.user);
    const report = await this.meetingsService.getHostMeetingReport(id, email);
    if (!report) throw new NotFoundException('Meeting not found');
    return report;
  }

  @Put('meetings/:id/agenda')
  async updateMeetingAgenda(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateAgendaDto,
    @Req() req: { user?: AuthenticatedUser },
  ) {
    const email = this.requireEmail(req.user);
    const updated = await this.meetingsService.updateAgendaById(id, email, dto.agendaTopics);
    if (!updated) throw new NotFoundException('Meeting not found');
    return updated;
  }

  private requireEmail(user?: AuthenticatedUser): string {
    if (!user?.email) {
      throw new UnauthorizedException('Email verification token is required');
    }
    return user.email;
  }
}
