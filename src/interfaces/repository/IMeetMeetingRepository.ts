import { MeetAttendance } from '../../entities/MeetAttendance';
import { MeetMeeting } from '../../entities/MeetMeeting';

export interface IMeetMeetingRepository {
  saveMeeting(meeting: Partial<MeetMeeting>): Promise<MeetMeeting>;
  findMeetingById(id: string): Promise<MeetMeeting | null>;
  findActiveByMeetingId(meetingId: string): Promise<MeetMeeting | null>;
  findLatestByMeetingId(meetingId: string): Promise<MeetMeeting | null>;
  findMeetingsByHostEmail(hostEmail: string, limit: number): Promise<MeetMeeting[]>;

  saveAttendance(record: Partial<MeetAttendance>): Promise<MeetAttendance>;
  findOpenAttendance(
    meetingRecordId: string,
    participantEmail: string | null,
    sessionId: string | null,
  ): Promise<MeetAttendance | null>;
  findAttendanceByMeetingRecordId(meetingRecordId: string): Promise<MeetAttendance[]>;
  findAttendanceByMeetingRecordIds(meetingRecordIds: string[]): Promise<MeetAttendance[]>;
  closeOpenAttendance(meetingRecordId: string, leftAt: Date, reason: string): Promise<void>;
}
