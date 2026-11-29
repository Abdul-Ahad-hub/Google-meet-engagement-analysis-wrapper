import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { MeetSession } from '../entities/MeetSession';
import { IMeetSessionRepository } from '../interfaces/repository/IMeetSessionRepository';
import { PersistenceException } from '../common/exceptions/Exceptions';

@Injectable()
export class MeetSessionRepository implements IMeetSessionRepository {
  constructor(
    @InjectRepository(MeetSession)
    private readonly sessionRepository: Repository<MeetSession>,
  ) {}

  async upsertSession(session: Partial<MeetSession>): Promise<MeetSession> {
    try {
      return await this.sessionRepository.save(this.sessionRepository.create(session));
    } catch (err) {
      throw new PersistenceException({ operation: 'upsertSession', cause: (err as Error).message });
    }
  }

  async findSession(sessionId: string): Promise<MeetSession | null> {
    try {
      return await this.sessionRepository.findOne({ where: { sessionId } });
    } catch (err) {
      throw new PersistenceException({ operation: 'findSession', cause: (err as Error).message });
    }
  }

  async findSessionsByUserEmail(userEmail: string, limit: number): Promise<MeetSession[]> {
    try {
      return await this.sessionRepository
        .createQueryBuilder('s')
        .where('LOWER(s.userEmail) = LOWER(:userEmail)', { userEmail: userEmail.trim() })
        .orderBy('s.savedAt', 'DESC')
        .take(limit)
        .getMany();
    } catch (err) {
      throw new PersistenceException({
        operation: 'findSessionsByUserEmail',
        cause: (err as Error).message,
      });
    }
  }

  async findSessionsByMeetingRecordId(meetingRecordId: string): Promise<MeetSession[]> {
    try {
      return await this.sessionRepository.find({
        where: { meetingRecordId },
        order: { savedAt: 'DESC' },
      });
    } catch (err) {
      throw new PersistenceException({
        operation: 'findSessionsByMeetingRecordId',
        cause: (err as Error).message,
      });
    }
  }

  async findSessionsByMeetingRecordIds(meetingRecordIds: string[]): Promise<MeetSession[]> {
    if (meetingRecordIds.length === 0) return [];
    try {
      return await this.sessionRepository.find({
        where: { meetingRecordId: In(meetingRecordIds) },
        order: { savedAt: 'DESC' },
      });
    } catch (err) {
      throw new PersistenceException({
        operation: 'findSessionsByMeetingRecordIds',
        cause: (err as Error).message,
      });
    }
  }

  async findSessionsByMeetingCode(
    meetingId: string,
    after?: Date,
    before?: Date,
  ): Promise<MeetSession[]> {
    try {
      const qb = this.sessionRepository
        .createQueryBuilder('s')
        .where('s.meetingId = :meetingId', { meetingId });
      if (after) qb.andWhere('s.savedAt >= :after', { after });
      if (before) qb.andWhere('s.savedAt <= :before', { before });
      return await qb.orderBy('s.savedAt', 'DESC').getMany();
    } catch (err) {
      throw new PersistenceException({
        operation: 'findSessionsByMeetingCode',
        cause: (err as Error).message,
      });
    }
  }
}
