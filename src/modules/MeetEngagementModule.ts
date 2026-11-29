import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MeetEngagementController } from '../endpoints/MeetEngagementController';
import { DashboardController } from '../endpoints/DashboardController';
import { MeetMeetingsController } from '../endpoints/MeetMeetingsController';
import { MeetEngagementService } from '../services/MeetEngagementService';
import { MeetMeetingsService } from '../services/MeetMeetingsService';
import { MeetSessionRepository } from '../repositories/MeetSessionRepository';
import { MeetMeetingRepository } from '../repositories/MeetMeetingRepository';
import { HttpEngagementEngineClient } from '../services/HttpEngagementEngineClient';
import { MeetAttendance } from '../entities/MeetAttendance';
import { MeetMeeting } from '../entities/MeetMeeting';
import { MeetSession } from '../entities/MeetSession';
import { AuthModule } from './AuthModule';
import {
  ENGAGEMENT_ENGINE_CLIENT,
  MEET_ENGAGEMENT_SERVICE,
  MEET_MEETINGS_SERVICE,
  MEET_MEETING_REPOSITORY,
  MEET_SESSION_REPOSITORY,
} from '../common/constants/injection-tokens';

@Module({
  imports: [
    TypeOrmModule.forFeature([MeetSession, MeetMeeting, MeetAttendance]),
    AuthModule,
  ],
  controllers: [MeetEngagementController, MeetMeetingsController, DashboardController],
  providers: [
    { provide: MEET_ENGAGEMENT_SERVICE, useClass: MeetEngagementService },
    { provide: MEET_MEETINGS_SERVICE, useClass: MeetMeetingsService },
    { provide: MEET_SESSION_REPOSITORY, useClass: MeetSessionRepository },
    { provide: MEET_MEETING_REPOSITORY, useClass: MeetMeetingRepository },
    { provide: ENGAGEMENT_ENGINE_CLIENT, useClass: HttpEngagementEngineClient },
  ],
  exports: [MEET_ENGAGEMENT_SERVICE, MEET_MEETINGS_SERVICE],
})
export class MeetEngagementModule {}
