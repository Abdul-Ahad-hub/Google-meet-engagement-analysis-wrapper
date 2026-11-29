import { randomUUID } from 'crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  ENGAGEMENT_ENGINE_CLIENT,
  MEET_MEETING_REPOSITORY,
  MEET_SESSION_REPOSITORY,
} from '../common/constants/injection-tokens';
import {
  AgendaTopicDto,
  AttendanceJoinDto,
  AttendanceLeaveDto,
  ConcludeMeetingDto,
  StartMeetingDto,
  UpdateAgendaDto,
} from '../dtos/MeetMeetingDtos';
import { MeetAttendance } from '../entities/MeetAttendance';
import { AgendaTopic, MeetMeeting } from '../entities/MeetMeeting';
import { MeetSession } from '../entities/MeetSession';
import type { IMeetMeetingRepository } from '../interfaces/repository/IMeetMeetingRepository';
import type { IMeetSessionRepository } from '../interfaces/repository/IMeetSessionRepository';
import type {
  EngineWindowResult,
  IEngagementEngineClient,
} from '../interfaces/service/IEngagementEngineClient';

const ENGAGED_LEVELS = new Set(['1', 'engaged', 'high']);

export interface ParticipantAttendanceInterval {
  joinedAt: string;
  leftAt: string | null;
  leaveReason: string | null;
}

export interface MeetingParticipantReport {
  id: string;
  name: string;
  email: string | null;
  role: string;
  sessionId: string | null;
  engagementScore: number | null;
  engagedWindows: number;
  notEngagedWindows: number;
  noFaceWindows: number;
  faceVisibility: number | null;
  firstJoinedAt: string;
  lastLeftAt: string | null;
  rejoinCount: number;
  presentSeconds: number;
  attendancePercent: number;
  attendanceStatus: 'present' | 'late' | 'left-early' | 'partial';
  intervals: ParticipantAttendanceInterval[];
}

export interface MeetingTimelinePoint {
  minute: number;
  label: string;
  avgEngagement: number;
  participantCount: number;
  engagedCount: number;
  windowCount: number;
}

export interface MeetingTopicBreakdown {
  id: string;
  title: string;
  startMin: number;
  endMin: number;
  avgEngagement: number | null;
  engagedShare: number | null;
  windowCount: number;
  participantCount: number;
}

export interface MeetingInsights {
  overallEngagement: number | null;
  avgAttendance: number | null;
  mostEngaged: { name: string; email: string | null; score: number; attendancePercent: number } | null;
  mostUnengaged: { name: string; email: string | null; score: number; attendancePercent: number } | null;
  bestTopic: { title: string; startMin: number; endMin: number; avgEngagement: number } | null;
  lowestTopic: { title: string; startMin: number; endMin: number; avgEngagement: number } | null;
  biggestDrop: { fromLabel: string; toLabel: string; dropPoints: number } | null;
  attendanceAlerts: string[];
  cameraAlerts: string[];
  consistency: string | null;
}

export interface HostMeetingSummary {
  id: string;
  meetingId: string;
  meetingTitle: string | null;
  hostEmail: string | null;
  hostName: string | null;
  status: 'active' | 'concluded';
  startedAt: string;
  concludedAt: string | null;
  endedForEveryone: boolean;
  durationSeconds: number;
  participantCount: number;
  avgEngagement: number | null;
  avgAttendance: number | null;
  agendaCount: number;
}

export interface HostMeetingReport {
  meeting: {
    id: string;
    meetingId: string;
    meetingTitle: string | null;
    hostEmail: string | null;
    hostName: string | null;
    status: 'active' | 'concluded';
    startedAt: string;
    concludedAt: string | null;
    endedForEveryone: boolean;
    durationSeconds: number;
    agendaTopics: AgendaTopic[];
  };
  participants: MeetingParticipantReport[];
  timeline: MeetingTimelinePoint[];
  topicBreakdown: MeetingTopicBreakdown[];
  insights: MeetingInsights;
}

@Injectable()
export class MeetMeetingsService {
  private static readonly MAX_LISTED_MEETINGS = 200;
  private readonly logger = new Logger(MeetMeetingsService.name);

  constructor(
    @Inject(MEET_MEETING_REPOSITORY)
    private readonly meetingRepo: IMeetMeetingRepository,
    @Inject(MEET_SESSION_REPOSITORY)
    private readonly sessionRepo: IMeetSessionRepository,
    @Inject(ENGAGEMENT_ENGINE_CLIENT)
    private readonly engineClient: IEngagementEngineClient,
  ) {}

  private normalizeEmail(email: string | null | undefined): string | null {
    const v = email?.trim().toLowerCase();
    return v ? v : null;
  }

  private sanitizeTopics(topics: AgendaTopicDto[] = []): AgendaTopic[] {
    const round1 = (n: number) => Math.round(n * 10) / 10;
    return topics
      .map((t) => ({
        id: t.id?.trim() || randomUUID(),
        title: t.title.trim(),
        startMin: round1(Math.max(0, Number(t.startMin))),
        endMin: round1(Math.max(0, Number(t.endMin))),
      }))
      .filter((t) => t.title.length > 0 && Number.isFinite(t.startMin) && Number.isFinite(t.endMin) && t.endMin > t.startMin)
      .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
  }

  private clamp01(n: number): number {
    return Math.min(1, Math.max(0, n));
  }

  private interpretWindow(r: EngineWindowResult): {
    state: 'engaged' | 'not-engaged' | 'no-face';
    value: number | null;
  } {
    if (r.status !== 'inferred') {
      return { state: 'no-face', value: null };
    }
    const engaged = ENGAGED_LEVELS.has(String(r.engagementLabel).trim().toLowerCase());
    const confidence = typeof r.engagementScore === 'number' ? this.clamp01(r.engagementScore) : null;
    const value =
      confidence === null ? (engaged ? 100 : 0) : (engaged ? confidence : 1 - confidence) * 100;
    return { state: engaged ? 'engaged' : 'not-engaged', value: Math.round(value) };
  }

  private sessionFallbackScore(s: MeetSession): number | null {
    if (s.avgEngagementScore === null || s.windowsInferred === 0) return null;
    const dominantEngaged = ENGAGED_LEVELS.has(String(s.dominantLabel ?? '').trim().toLowerCase());
    const v = dominantEngaged ? s.avgEngagementScore : 1 - s.avgEngagementScore;
    return Math.round(this.clamp01(v) * 100);
  }

  async startMeeting(dto: StartMeetingDto) {
    const hostEmail = this.normalizeEmail(dto.hostEmail);
    const hostName = dto.hostName?.trim() || null;
    const startedAt = dto.startedAt ? new Date(dto.startedAt) : new Date();
    const existing = await this.meetingRepo.findActiveByMeetingId(dto.meetingId);
    const effectiveStartedAt = existing && existing.hostEmail ? existing.startedAt : startedAt;

    const meeting = await this.meetingRepo.saveMeeting({
      id: existing?.id ?? randomUUID(),
      meetingId: dto.meetingId,
      meetingTitle: dto.meetingTitle?.trim() || existing?.meetingTitle || null,
      hostEmail: hostEmail ?? existing?.hostEmail ?? null,
      hostName: hostName ?? existing?.hostName ?? null,
      status: 'active',
      startedAt: effectiveStartedAt,
      concludedAt: null,
      endedForEveryone: false,
      agendaTopics:
        dto.agendaTopics !== undefined
          ? this.sanitizeTopics(dto.agendaTopics)
          : (existing?.agendaTopics ?? []),
    });

    if (hostEmail || dto.sessionId) {
      const open = await this.meetingRepo.findOpenAttendance(
        meeting.id,
        hostEmail,
        dto.sessionId ?? null,
      );
      if (!open) {
        await this.meetingRepo.saveAttendance({
          id: randomUUID(),
          meetingRecordId: meeting.id,
          meetingId: meeting.meetingId,
          sessionId: dto.sessionId ?? null,
          participantEmail: hostEmail,
          participantName: hostName,
          role: 'host',
          joinedAt: startedAt,
          leftAt: null,
          leaveReason: null,
        });
      }
    }

    this.logger.log(`Started meeting ${meeting.meetingId} (record=${meeting.id}, host=${hostEmail ?? 'unknown'})`);
    return { ok: true, meeting };
  }

  async getMeetingStatus(meetingId: string) {
    const active = await this.meetingRepo.findActiveByMeetingId(meetingId);
    const meeting = active ?? (await this.meetingRepo.findLatestByMeetingId(meetingId));
    return {
      active: meeting?.status === 'active',
      status: meeting?.status ?? 'idle',
      meetingRecordId: meeting?.id ?? null,
      meetingId,
      meetingTitle: meeting?.meetingTitle ?? null,
      hostEmail: meeting?.hostEmail ?? null,
      hostName: meeting?.hostName ?? null,
      startedAt: meeting?.startedAt?.toISOString() ?? null,
      concludedAt: meeting?.concludedAt?.toISOString() ?? null,
      agendaTopics: meeting?.agendaTopics ?? [],
    };
  }

  async updateAgendaByMeetingCode(meetingId: string, dto: UpdateAgendaDto) {
    const active = await this.meetingRepo.findActiveByMeetingId(meetingId);
    const latest = active ?? (await this.meetingRepo.findLatestByMeetingId(meetingId));
    const topics = this.sanitizeTopics(dto.agendaTopics);
    const hostEmail = this.normalizeEmail(dto.hostEmail);

    if (!latest) {
      return { ok: true, meeting: null, agendaTopics: topics };
    }

    latest.agendaTopics = topics;
    if (hostEmail && !latest.hostEmail) {
      latest.hostEmail = hostEmail;
    }

    const meeting = await this.meetingRepo.saveMeeting(latest);
    return { ok: true, meeting };
  }

  async updateAgendaById(id: string, hostEmail: string, rawTopics: AgendaTopicDto[]) {
    const meeting = await this.meetingRepo.findMeetingById(id);
    if (!meeting) return null;
    const owner = this.normalizeEmail(meeting.hostEmail);
    const requester = this.normalizeEmail(hostEmail);
    if (!owner || !requester || owner !== requester) return null;

    meeting.agendaTopics = this.sanitizeTopics(rawTopics);
    const saved = await this.meetingRepo.saveMeeting(meeting);
    return { ok: true, meeting: saved };
  }

  async recordJoin(meetingId: string, dto: AttendanceJoinDto) {
    const joinedAt = dto.joinedAt ? new Date(dto.joinedAt) : new Date();
    const email = this.normalizeEmail(dto.participantEmail);
    const name = dto.participantName?.trim() || null;

    let meeting = await this.meetingRepo.findActiveByMeetingId(meetingId);
    if (!meeting) {
      meeting = await this.meetingRepo.saveMeeting({
        id: randomUUID(),
        meetingId,
        meetingTitle: dto.meetingTitle?.trim() || null,
        hostEmail: null,
        hostName: null,
        status: 'active',
        startedAt: joinedAt,
        concludedAt: null,
        endedForEveryone: false,
        agendaTopics: [],
      });
    } else if (dto.meetingTitle?.trim() && !meeting.meetingTitle) {
      meeting.meetingTitle = dto.meetingTitle.trim();
      meeting = await this.meetingRepo.saveMeeting(meeting);
    }

    const existing = await this.meetingRepo.findOpenAttendance(
      meeting.id,
      email,
      dto.sessionId ?? null,
    );
    if (existing) {
      if ((dto.sessionId && !existing.sessionId) || (name && !existing.participantName)) {
        existing.sessionId = dto.sessionId ?? existing.sessionId;
        existing.participantName = name ?? existing.participantName;
        await this.meetingRepo.saveAttendance(existing);
      }
      return { ok: true, attendance: existing, meetingRecordId: meeting.id };
    }

    const created = await this.meetingRepo.saveAttendance({
      id: randomUUID(),
      meetingRecordId: meeting.id,
      meetingId,
      sessionId: dto.sessionId ?? null,
      participantEmail: email,
      participantName: name,
      role: dto.role || 'participant',
      joinedAt,
      leftAt: null,
      leaveReason: null,
    });

    return { ok: true, attendance: created, meetingRecordId: meeting.id };
  }

  async recordLeave(meetingId: string, dto: AttendanceLeaveDto) {
    const leftAt = dto.leftAt ? new Date(dto.leftAt) : new Date();
    const email = this.normalizeEmail(dto.participantEmail);
    const active = await this.meetingRepo.findActiveByMeetingId(meetingId);
    const meeting = active ?? (await this.meetingRepo.findLatestByMeetingId(meetingId));
    if (!meeting) return { ok: true, recorded: false };

    const open = await this.meetingRepo.findOpenAttendance(
      meeting.id,
      email,
      dto.sessionId ?? null,
    );
    if (!open) return { ok: true, recorded: false };

    open.leftAt = leftAt;
    open.leaveReason = dto.leaveReason || 'left-call';
    await this.meetingRepo.saveAttendance(open);
    return { ok: true, recorded: true, attendance: open };
  }

  async concludeMeeting(meetingId: string, dto: ConcludeMeetingDto) {
    const active = await this.meetingRepo.findActiveByMeetingId(meetingId);
    const meeting = active ?? (await this.meetingRepo.findLatestByMeetingId(meetingId));
    if (!meeting) return { ok: true, concluded: false };

    const concludedAt = dto.concludedAt ? new Date(dto.concludedAt) : new Date();
    meeting.status = 'concluded';
    meeting.concludedAt = concludedAt;
    meeting.endedForEveryone = dto.endedForEveryone ?? true;
    if (dto.hostEmail && !meeting.hostEmail) {
      meeting.hostEmail = this.normalizeEmail(dto.hostEmail);
    }
    const saved = await this.meetingRepo.saveMeeting(meeting);

    await this.meetingRepo.closeOpenAttendance(
      saved.id,
      concludedAt,
      saved.endedForEveryone ? 'host-ended-all' : 'meeting-concluded',
    );

    this.logger.log(`Concluded meeting ${meetingId} (record=${saved.id})`);
    return { ok: true, concluded: true, meeting: saved };
  }

  async listHostMeetings(hostEmail: string): Promise<HostMeetingSummary[]> {
    const email = this.normalizeEmail(hostEmail);
    if (!email) return [];

    const meetings = await this.meetingRepo.findMeetingsByHostEmail(
      email,
      MeetMeetingsService.MAX_LISTED_MEETINGS,
    );
    if (meetings.length === 0) return [];

    const ids = meetings.map((m) => m.id);
    const [allAttendance, allSessions] = await Promise.all([
      this.meetingRepo.findAttendanceByMeetingRecordIds(ids),
      this.sessionRepo.findSessionsByMeetingRecordIds(ids),
    ]);

    return meetings.map((m) => {
      const mAtt = allAttendance.filter((a) => a.meetingRecordId === m.id);
      const mSess = allSessions.filter((s) => s.meetingRecordId === m.id);
      const participants = this.computeParticipantSummaries(m, mAtt, mSess, new Map());
      const scored = participants
        .map((p) => p.engagementScore)
        .filter((v): v is number => v !== null);
      const effectiveEnd = m.concludedAt ?? new Date();
      const durationSeconds = Math.max(
        0,
        Math.round((effectiveEnd.getTime() - m.startedAt.getTime()) / 1000),
      );

      return {
        id: m.id,
        meetingId: m.meetingId,
        meetingTitle: m.meetingTitle,
        hostEmail: m.hostEmail,
        hostName: m.hostName,
        status: m.status,
        startedAt: m.startedAt.toISOString(),
        concludedAt: m.concludedAt?.toISOString() ?? null,
        endedForEveryone: m.endedForEveryone,
        durationSeconds,
        participantCount: participants.length,
        avgEngagement: scored.length
          ? Math.round(scored.reduce((a, b) => a + b, 0) / scored.length)
          : null,
        avgAttendance: participants.length
          ? Math.round(
              participants.reduce((a, p) => a + p.attendancePercent, 0) / participants.length,
            )
          : null,
        agendaCount: (m.agendaTopics ?? []).length,
      };
    });
  }

  async getHostMeetingReport(id: string, hostEmail: string): Promise<HostMeetingReport | null> {
    const meeting = await this.meetingRepo.findMeetingById(id);
    if (!meeting) return null;

    const owner = this.normalizeEmail(meeting.hostEmail);
    const requester = this.normalizeEmail(hostEmail);
    if (!owner || !requester || owner !== requester) return null;

    const windowStart = new Date(meeting.startedAt.getTime() - 10 * 60_000);
    const windowEnd = new Date((meeting.concludedAt ?? new Date()).getTime() + 30 * 60_000);

    const [attendanceRows, linkedSessions, codeSessions] = await Promise.all([
      this.meetingRepo.findAttendanceByMeetingRecordId(meeting.id),
      this.sessionRepo.findSessionsByMeetingRecordId(meeting.id),
      this.sessionRepo.findSessionsByMeetingCode(meeting.meetingId, windowStart, windowEnd),
    ]);

    const sessionsById = new Map<string, MeetSession>();
    for (const s of linkedSessions) sessionsById.set(s.sessionId, s);
    for (const s of codeSessions) {
      if (!s.meetingRecordId || s.meetingRecordId === meeting.id) {
        if (!sessionsById.has(s.sessionId)) sessionsById.set(s.sessionId, s);
      }
    }
    const sessions = [...sessionsById.values()];

    const sessionIds = new Set<string>();
    for (const s of sessions) sessionIds.add(s.sessionId);
    for (const a of attendanceRows) {
      if (a.sessionId) sessionIds.add(a.sessionId);
    }

    const recordsBySession = new Map<string, EngineWindowResult[]>();
    const settled = await Promise.allSettled(
      [...sessionIds].map(async (sid) => {
        const report = await this.engineClient.getSessionReport(sid);
        return { sid, records: report.records ?? [] };
      }),
    );
    for (const item of settled) {
      if (item.status === 'fulfilled') {
        recordsBySession.set(item.value.sid, item.value.records);
      }
    }

    const participants = this.computeParticipantSummaries(
      meeting,
      attendanceRows,
      sessions,
      recordsBySession,
    );

    const timeline = this.computeTimeline(meeting, sessions, attendanceRows, recordsBySession);
    const topicBreakdown = this.computeTopicBreakdown(
      meeting,
      sessions,
      attendanceRows,
      recordsBySession,
    );
    const insights = this.computeInsights(
      meeting,
      participants,
      timeline,
      topicBreakdown,
    );

    const effectiveEnd = meeting.concludedAt ?? new Date();
    const durationSeconds = Math.max(
      0,
      Math.round((effectiveEnd.getTime() - meeting.startedAt.getTime()) / 1000),
    );

    return {
      meeting: {
        id: meeting.id,
        meetingId: meeting.meetingId,
        meetingTitle: meeting.meetingTitle,
        hostEmail: meeting.hostEmail,
        hostName: meeting.hostName,
        status: meeting.status,
        startedAt: meeting.startedAt.toISOString(),
        concludedAt: meeting.concludedAt?.toISOString() ?? null,
        endedForEveryone: meeting.endedForEveryone,
        durationSeconds,
        agendaTopics: meeting.agendaTopics ?? [],
      },
      participants,
      timeline,
      topicBreakdown,
      insights,
    };
  }

  private computeParticipantSummaries(
    meeting: MeetMeeting,
    attendanceRows: MeetAttendance[],
    sessions: MeetSession[],
    recordsBySession: Map<string, EngineWindowResult[]>,
  ): MeetingParticipantReport[] {
    interface Bucket {
      key: string;
      name: string | null;
      email: string | null;
      role: string;
      attendance: MeetAttendance[];
      sessions: MeetSession[];
    }

    const buckets = new Map<string, Bucket>();
    const sessionToKey = new Map<string, string>();

    const keyFor = (email: string | null, sessionId: string | null, name: string | null, fallbackId: string) => {
      if (email) return `email:${email}`;
      if (sessionId && sessionToKey.has(sessionId)) return sessionToKey.get(sessionId)!;
      if (sessionId) return `session:${sessionId}`;
      if (name) return `name:${name.trim().toLowerCase()}`;
      return `id:${fallbackId}`;
    };

    for (const a of attendanceRows) {
      const email = this.normalizeEmail(a.participantEmail);
      const key = keyFor(email, a.sessionId, a.participantName, a.id);
      if (a.sessionId) sessionToKey.set(a.sessionId, key);
      const b = buckets.get(key) ?? {
        key,
        name: null,
        email,
        role: a.role || 'participant',
        attendance: [],
        sessions: [],
      };
      b.name = b.name || a.participantName;
      b.email = b.email || email;
      if (a.role === 'host') b.role = 'host';
      b.attendance.push(a);
      buckets.set(key, b);
    }

    for (const s of sessions) {
      const email = this.normalizeEmail(s.userEmail);
      const key = keyFor(email, s.sessionId, s.userName, s.sessionId);
      sessionToKey.set(s.sessionId, key);
      const b = buckets.get(key) ?? {
        key,
        name: null,
        email,
        role: s.role || 'participant',
        attendance: [],
        sessions: [],
      };
      b.name = b.name || s.userName;
      b.email = b.email || email;
      if (s.role === 'host' || s.role === 'admin') b.role = 'host';
      b.sessions.push(s);
      buckets.set(key, b);
    }

    const meetingStartMs = meeting.startedAt.getTime();
    const effectiveEndMs = Math.max(
      meetingStartMs + 1000,
      (meeting.concludedAt ?? new Date()).getTime(),
    );
    const meetingDurationSec = (effectiveEndMs - meetingStartMs) / 1000;

    return [...buckets.values()]
      .map((b) => {
        const rawIntervals =
          b.attendance.length > 0
            ? b.attendance.map((a) => ({
                startMs: a.joinedAt.getTime(),
                endMs: a.leftAt ? a.leftAt.getTime() : effectiveEndMs,
                joinedAt: a.joinedAt.toISOString(),
                leftAt: a.leftAt?.toISOString() ?? null,
                leaveReason: a.leaveReason,
              }))
            : b.sessions.map((s) => ({
                startMs: (s.startedAt ?? meeting.startedAt).getTime(),
                endMs: s.savedAt.getTime(),
                joinedAt: (s.startedAt ?? meeting.startedAt).toISOString(),
                leftAt: s.savedAt.toISOString(),
                leaveReason: s.endReason,
              }));

        const clipped = rawIntervals
          .map((iv) => ({
            s: Math.max(meetingStartMs, iv.startMs),
            e: Math.min(effectiveEndMs, Math.max(iv.startMs, iv.endMs)),
          }))
          .filter((iv) => iv.e >= iv.s)
          .sort((a, b2) => a.s - b2.s);

        const merged: { s: number; e: number }[] = [];
        for (const iv of clipped) {
          const prev = merged[merged.length - 1];
          if (prev && iv.s <= prev.e) prev.e = Math.max(prev.e, iv.e);
          else merged.push({ ...iv });
        }

        const presentSeconds = Math.round(
          merged.reduce((acc, iv) => acc + (iv.e - iv.s) / 1000, 0),
        );
        const attendancePercent = Math.min(
          100,
          Math.max(0, Math.round((presentSeconds / Math.max(1, meetingDurationSec)) * 100)),
        );

        const firstJoinedMs = Math.min(...rawIntervals.map((iv) => iv.startMs));
        const hasOpen = rawIntervals.some((iv) => iv.leftAt === null);
        const lastLeftMs = hasOpen ? null : Math.max(...rawIntervals.map((iv) => iv.endMs));

        const late =
          meetingDurationSec > 180 && firstJoinedMs - meetingStartMs > 120_000;
        const leftEarly =
          lastLeftMs !== null &&
          meeting.concludedAt !== null &&
          meeting.concludedAt.getTime() - lastLeftMs > 120_000;

        let attendanceStatus: MeetingParticipantReport['attendanceStatus'] = 'partial';
        if (attendancePercent >= 85 && !late && !leftEarly) attendanceStatus = 'present';
        else if (late && attendancePercent >= 50) attendanceStatus = 'late';
        else if (leftEarly && attendancePercent >= 50) attendanceStatus = 'left-early';
        else if (attendancePercent >= 85) attendanceStatus = 'present';

        const allSessionIds = new Set<string>();
        b.sessions.forEach((s) => allSessionIds.add(s.sessionId));
        b.attendance.forEach((a) => {
          if (a.sessionId) allSessionIds.add(a.sessionId);
        });

        let engagedWindows = 0;
        let notEngagedWindows = 0;
        let noFaceWindows = 0;
        const windowScores: number[] = [];
        let winFrames = 0;
        let winFaces = 0;

        for (const sid of allSessionIds) {
          const recs = recordsBySession.get(sid) ?? [];
          for (const r of recs) {
            winFrames += r.framesFilled ?? 0;
            winFaces += r.faceFrames ?? 0;
            const parsed = this.interpretWindow(r);
            if (parsed.state === 'engaged') {
              engagedWindows += 1;
              if (parsed.value !== null) windowScores.push(parsed.value);
            } else if (parsed.state === 'not-engaged') {
              notEngagedWindows += 1;
              if (parsed.value !== null) windowScores.push(parsed.value);
            } else {
              noFaceWindows += 1;
            }
          }
        }

        let engagementScore: number | null = windowScores.length
          ? Math.round(windowScores.reduce((a, v) => a + v, 0) / windowScores.length)
          : null;

        if (engagementScore === null) {
          const fallbackScores = b.sessions
            .map((s) => this.sessionFallbackScore(s))
            .filter((v): v is number => v !== null);
          if (fallbackScores.length) {
            engagementScore = Math.round(
              fallbackScores.reduce((a, v) => a + v, 0) / fallbackScores.length,
            );
          }
        }

        const totalCaptured = b.sessions.reduce((sum, s) => sum + (s.framesCaptured ?? 0), 0);
        const totalFaces = b.sessions.reduce((sum, s) => sum + (s.framesWithFace ?? 0), 0);
        const faceVisibility =
          totalCaptured > 0
            ? Math.round((totalFaces / totalCaptured) * 100)
            : winFrames > 0
              ? Math.round((winFaces / winFrames) * 100)
              : null;

        const primarySession = [...b.sessions].sort(
          (x, y) => y.savedAt.getTime() - x.savedAt.getTime(),
        )[0];

        return {
          id: b.key,
          name: b.name || b.email?.split('@')[0] || 'Participant',
          email: b.email,
          role: b.role,
          sessionId: primarySession?.sessionId ?? b.attendance.find((a) => a.sessionId)?.sessionId ?? null,
          engagementScore,
          engagedWindows,
          notEngagedWindows,
          noFaceWindows,
          faceVisibility,
          firstJoinedAt: new Date(firstJoinedMs).toISOString(),
          lastLeftAt: lastLeftMs !== null ? new Date(lastLeftMs).toISOString() : null,
          rejoinCount: rawIntervals.length,
          presentSeconds,
          attendancePercent,
          attendanceStatus,
          intervals: rawIntervals.map((iv) => ({
            joinedAt: iv.joinedAt,
            leftAt: iv.leftAt,
            leaveReason: iv.leaveReason,
          })),
        };
      })
      .sort((a, b) => {
        if (a.role === 'host' && b.role !== 'host') return -1;
        if (b.role === 'host' && a.role !== 'host') return 1;
        return (b.engagementScore ?? -1) - (a.engagementScore ?? -1);
      });
  }

  private collectParticipantWindows(
    sessions: MeetSession[],
    attendanceRows: MeetAttendance[],
    recordsBySession: Map<string, EngineWindowResult[]>,
  ) {
    const ownerBySession = new Map<string, string>();
    for (const a of attendanceRows) {
      if (a.sessionId) {
        ownerBySession.set(
          a.sessionId,
          this.normalizeEmail(a.participantEmail) ?? a.sessionId,
        );
      }
    }
    for (const s of sessions) {
      ownerBySession.set(
        s.sessionId,
        this.normalizeEmail(s.userEmail) ?? s.sessionId,
      );
    }

    const all: Array<{
      participantKey: string;
      midMs: number;
      state: 'engaged' | 'not-engaged' | 'no-face';
      value: number;
    }> = [];

    for (const [sid, recs] of recordsBySession.entries()) {
      const participantKey = ownerBySession.get(sid) ?? sid;
      for (const r of recs) {
        const parsed = this.interpretWindow(r);
        if (parsed.value === null) continue;
        const sMs = Date.parse(r.startTime);
        const eMs = Date.parse(r.endTime);
        const midMs = Number.isFinite(sMs) && Number.isFinite(eMs) ? (sMs + eMs) / 2 : sMs;
        if (!Number.isFinite(midMs)) continue;
        all.push({
          participantKey,
          midMs,
          state: parsed.state,
          value: parsed.value,
        });
      }
    }
    return all;
  }

  private computeTimeline(
    meeting: MeetMeeting,
    sessions: MeetSession[],
    attendanceRows: MeetAttendance[],
    recordsBySession: Map<string, EngineWindowResult[]>,
  ): MeetingTimelinePoint[] {
    const windows = this.collectParticipantWindows(sessions, attendanceRows, recordsBySession);
    if (windows.length === 0) return [];

    const startMs = meeting.startedAt.getTime();
    const buckets = new Map<
      number,
      { values: number[]; participants: Set<string>; engagedCount: number }
    >();

    for (const w of windows) {
      const minute = Math.max(0, Math.floor((w.midMs - startMs) / 60_000));
      const b = buckets.get(minute) ?? {
        values: [],
        participants: new Set<string>(),
        engagedCount: 0,
      };
      b.values.push(w.value);
      b.participants.add(w.participantKey);
      if (w.state === 'engaged') b.engagedCount += 1;
      buckets.set(minute, b);
    }

    return [...buckets.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([minute, b]) => ({
        minute,
        label: `${minute}m`,
        avgEngagement: Math.round(b.values.reduce((s, v) => s + v, 0) / b.values.length),
        participantCount: b.participants.size,
        engagedCount: b.engagedCount,
        windowCount: b.values.length,
      }));
  }

  private computeTopicBreakdown(
    meeting: MeetMeeting,
    sessions: MeetSession[],
    attendanceRows: MeetAttendance[],
    recordsBySession: Map<string, EngineWindowResult[]>,
  ): MeetingTopicBreakdown[] {
    const topics = meeting.agendaTopics ?? [];
    if (topics.length === 0) return [];

    const windows = this.collectParticipantWindows(sessions, attendanceRows, recordsBySession);
    const startMs = meeting.startedAt.getTime();

    return topics.map((t, idx) => {
      const isLast = idx === topics.length - 1;
      const matching = windows.filter((w) => {
        const offsetMin = (w.midMs - startMs) / 60_000;
        return isLast
          ? offsetMin >= t.startMin && offsetMin <= t.endMin
          : offsetMin >= t.startMin && offsetMin < t.endMin;
      });
      const participants = new Set(matching.map((w) => w.participantKey));
      const engagedCount = matching.filter((w) => w.state === 'engaged').length;

      return {
        id: t.id,
        title: t.title,
        startMin: t.startMin,
        endMin: t.endMin,
        avgEngagement: matching.length
          ? Math.round(matching.reduce((s, w) => s + w.value, 0) / matching.length)
          : null,
        engagedShare: matching.length
          ? Math.round((engagedCount / matching.length) * 100)
          : null,
        windowCount: matching.length,
        participantCount: participants.size,
      };
    });
  }

  private computeInsights(
    meeting: MeetMeeting,
    participants: MeetingParticipantReport[],
    timeline: MeetingTimelinePoint[],
    topicBreakdown: MeetingTopicBreakdown[],
  ): MeetingInsights {
    const scored = participants
      .filter((p): p is MeetingParticipantReport & { engagementScore: number } => p.engagementScore !== null)
      .sort((a, b) => b.engagementScore - a.engagementScore || b.attendancePercent - a.attendancePercent);

    const overallEngagement = scored.length
      ? Math.round(scored.reduce((s, p) => s + p.engagementScore, 0) / scored.length)
      : timeline.length
        ? Math.round(timeline.reduce((s, t) => s + t.avgEngagement, 0) / timeline.length)
        : null;

    const avgAttendance = participants.length
      ? Math.round(
          participants.reduce((s, p) => s + p.attendancePercent, 0) / participants.length,
        )
      : null;

    const mostEngaged = scored.length
      ? {
          name: scored[0].name,
          email: scored[0].email,
          score: scored[0].engagementScore,
          attendancePercent: scored[0].attendancePercent,
        }
      : null;

    const lowest = scored.length ? scored[scored.length - 1] : null;
    const mostUnengaged =
      lowest && (scored.length >= 2 || lowest.engagementScore < 65)
        ? {
            name: lowest.name,
            email: lowest.email,
            score: lowest.engagementScore,
            attendancePercent: lowest.attendancePercent,
          }
        : null;

    const scoredTopics = topicBreakdown.filter(
      (t): t is MeetingTopicBreakdown & { avgEngagement: number } => t.avgEngagement !== null,
    );
    const bestT = scoredTopics.length
      ? [...scoredTopics].sort((a, b) => b.avgEngagement - a.avgEngagement)[0]
      : null;
    const lowT = scoredTopics.length
      ? [...scoredTopics].sort((a, b) => a.avgEngagement - b.avgEngagement)[0]
      : null;

    let biggestDrop: MeetingInsights['biggestDrop'] = null;
    if (scoredTopics.length >= 2) {
      for (let i = 1; i < scoredTopics.length; i++) {
        const drop = scoredTopics[i - 1].avgEngagement - scoredTopics[i].avgEngagement;
        if (drop >= 8 && (!biggestDrop || drop > biggestDrop.dropPoints)) {
          biggestDrop = {
            fromLabel: scoredTopics[i - 1].title,
            toLabel: scoredTopics[i].title,
            dropPoints: drop,
          };
        }
      }
    } else if (timeline.length >= 2) {
      for (let i = 1; i < timeline.length; i++) {
        const drop = timeline[i - 1].avgEngagement - timeline[i].avgEngagement;
        if (drop >= 10 && (!biggestDrop || drop > biggestDrop.dropPoints)) {
          biggestDrop = {
            fromLabel: timeline[i - 1].label,
            toLabel: timeline[i].label,
            dropPoints: drop,
          };
        }
      }
    }

    const startMs = meeting.startedAt.getTime();
    const concludedMs = meeting.concludedAt?.getTime() ?? null;
    const attendanceAlerts: string[] = [];
    for (const p of participants) {
      if (p.role === 'host') continue;
      if (p.attendanceStatus === 'late') {
        const lateMins = Math.max(1, Math.round((Date.parse(p.firstJoinedAt) - startMs) / 60_000));
        attendanceAlerts.push(`${p.name} joined ${lateMins} min late (${p.attendancePercent}% attendance).`);
      } else if (p.attendanceStatus === 'left-early' && p.lastLeftAt && concludedMs) {
        const earlyMins = Math.max(1, Math.round((concludedMs - Date.parse(p.lastLeftAt)) / 60_000));
        attendanceAlerts.push(`${p.name} left ${earlyMins} min early (${p.attendancePercent}% attendance).`);
      } else if (p.attendanceStatus === 'partial') {
        attendanceAlerts.push(`${p.name} was present for ${p.attendancePercent}% of the meeting.`);
      }
      if (p.rejoinCount >= 2) {
        attendanceAlerts.push(`${p.name} left and rejoined ${p.rejoinCount - 1} time${p.rejoinCount > 2 ? 's' : ''}.`);
      }
    }

    const cameraAlerts = participants
      .filter((p) => p.faceVisibility !== null && p.faceVisibility < 60)
      .map(
        (p) =>
          `${p.name}'s face was visible in only ${p.faceVisibility}% of frames — scores may be incomplete.`,
      );

    let consistency: string | null = null;
    if (scored.length >= 2) {
      const spread = scored[0].engagementScore - scored[scored.length - 1].engagementScore;
      consistency =
        spread <= 15
          ? `Consistent focus across participants (only ${spread}-pt spread).`
          : `Wide ${spread}-point engagement gap between highest and lowest participants.`;
    }

    return {
      overallEngagement,
      avgAttendance,
      mostEngaged,
      mostUnengaged,
      bestTopic: bestT
        ? {
            title: bestT.title,
            startMin: bestT.startMin,
            endMin: bestT.endMin,
            avgEngagement: bestT.avgEngagement,
          }
        : null,
      lowestTopic:
        lowT && (!bestT || lowT.id !== bestT.id)
          ? {
              title: lowT.title,
              startMin: lowT.startMin,
              endMin: lowT.endMin,
              avgEngagement: lowT.avgEngagement,
            }
          : null,
      biggestDrop,
      attendanceAlerts: attendanceAlerts.slice(0, 6),
      cameraAlerts: cameraAlerts.slice(0, 4),
      consistency,
    };
  }
}
