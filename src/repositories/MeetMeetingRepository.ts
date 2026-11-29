import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { MeetAttendance } from '../entities/MeetAttendance';
import { MeetMeeting } from '../entities/MeetMeeting';
import { IMeetMeetingRepository } from '../interfaces/repository/IMeetMeetingRepository';
import { PersistenceException } from '../common/exceptions/Exceptions';

@Injectable()
export class MeetMeetingRepository implements IMeetMeetingRepository {
  constructor(
    @InjectRepository(MeetMeeting)
    private readonly meetingRepo: Repository<MeetMeeting>,
    @InjectRepository(MeetAttendance)
    private readonly attendanceRepo: Repository<MeetAttendance>,
  ) {}

  async saveMeeting(meeting: Partial<MeetMeeting>): Promise<MeetMeeting> {
    try {
      return await this.meetingRepo.save(this.meetingRepo.create(meeting));
    } catch (err) {
      throw new PersistenceException({ operation: 'saveMeeting', cause: (err as Error).message });
    }
  }

  async findMeetingById(id: string): Promise<MeetMeeting | null> {
    try {
      return await this.meetingRepo.findOne({ where: { id } });
    } catch (err) {
      throw new PersistenceException({
        operation: 'findMeetingById',
        cause: (err as Error).message,
      });
    }
  }

  async findActiveByMeetingId(meetingId: string): Promise<MeetMeeting | null> {
    try {
      return await this.meetingRepo.findOne({
        where: { meetingId, status: 'active' },
        order: { startedAt: 'DESC' },
      });
    } catch (err) {
      throw new PersistenceException({
        operation: 'findActiveByMeetingId',
        cause: (err as Error).message,
      });
    }
  }

  async findLatestByMeetingId(meetingId: string): Promise<MeetMeeting | null> {
    try {
      return await this.meetingRepo.findOne({
        where: { meetingId },
        order: { startedAt: 'DESC' },
      });
    } catch (err) {
      throw new PersistenceException({
        operation: 'findLatestByMeetingId',
        cause: (err as Error).message,
      });
    }
  }

  async findMeetingsByHostEmail(hostEmail: string, limit: number): Promise<MeetMeeting[]> {
    try {
      return await this.meetingRepo
        .createQueryBuilder('m')
        .where('LOWER(m.hostEmail) = LOWER(:hostEmail)', { hostEmail: hostEmail.trim() })
        .orderBy('m.startedAt', 'DESC')
        .take(limit)
        .getMany();
    } catch (err) {
      throw new PersistenceException({
        operation: 'findMeetingsByHostEmail',
        cause: (err as Error).message,
      });
    }
  }

  async saveAttendance(record: Partial<MeetAttendance>): Promise<MeetAttendance> {
    try {
      return await this.attendanceRepo.save(this.attendanceRepo.create(record));
    } catch (err) {
      throw new PersistenceException({
        operation: 'saveAttendance',
        cause: (err as Error).message,
      });
    }
  }

  async findOpenAttendance(
    meetingRecordId: string,
    participantEmail: string | null,
    sessionId: string | null,
  ): Promise<MeetAttendance | null> {
    try {
      const qb = this.attendanceRepo
        .createQueryBuilder('a')
        .where('a.meetingRecordId = :meetingRecordId', { meetingRecordId })
        .andWhere('a.leftAt IS NULL');

      if (participantEmail && sessionId) {
        qb.andWhere(
          '(LOWER(a.participantEmail) = LOWER(:email) OR a.sessionId = :sessionId)',
          { email: participantEmail.trim(), sessionId },
        );
      } else if (participantEmail) {
        qb.andWhere('LOWER(a.participantEmail) = LOWER(:email)', {
          email: participantEmail.trim(),
        });
      } else if (sessionId) {
        qb.andWhere('a.sessionId = :sessionId', { sessionId });
      } else {
        return null;
      }

      return await qb.orderBy('a.joinedAt', 'DESC').getOne();
    } catch (err) {
      throw new PersistenceException({
        operation: 'findOpenAttendance',
        cause: (err as Error).message,
      });
    }
  }

  async findAttendanceByMeetingRecordId(meetingRecordId: string): Promise<MeetAttendance[]> {
    try {
      return await this.attendanceRepo.find({
        where: { meetingRecordId },
        order: { joinedAt: 'ASC' },
      });
    } catch (err) {
      throw new PersistenceException({
        operation: 'findAttendanceByMeetingRecordId',
        cause: (err as Error).message,
      });
    }
  }

  async findAttendanceByMeetingRecordIds(meetingRecordIds: string[]): Promise<MeetAttendance[]> {
    if (meetingRecordIds.length === 0) return [];
    try {
      return await this.attendanceRepo.find({
        where: { meetingRecordId: In(meetingRecordIds) },
        order: { joinedAt: 'ASC' },
      });
    } catch (err) {
      throw new PersistenceException({
        operation: 'findAttendanceByMeetingRecordIds',
        cause: (err as Error).message,
      });
    }
  }

  async closeOpenAttendance(meetingRecordId: string, leftAt: Date, reason: string): Promise<void> {
    try {
      await this.attendanceRepo.update(
        { meetingRecordId, leftAt: IsNull() },
        { leftAt, leaveReason: reason },
      );
    } catch (err) {
      throw new PersistenceException({
        operation: 'closeOpenAttendance',
        cause: (err as Error).message,
      });
    }
  }
}
