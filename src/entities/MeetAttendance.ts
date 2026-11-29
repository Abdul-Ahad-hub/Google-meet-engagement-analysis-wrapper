import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Tracks each join/leave interval for a participant (or host) in a Google Meet
 * analysis run so attendance percentage, late joins, early leaves, and rejoins
 * are calculated accurately.
 */
@Entity('meet_attendance')
export class MeetAttendance {
  @PrimaryColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'uuid' })
  meetingRecordId!: string;

  @Index()
  @Column({ type: 'varchar' })
  meetingId!: string;

  @Column({ type: 'uuid', nullable: true })
  sessionId!: string | null;

  @Index()
  @Column({ type: 'varchar', nullable: true })
  participantEmail!: string | null;

  @Column({ type: 'varchar', nullable: true })
  participantName!: string | null;

  @Column({ type: 'varchar', default: 'participant' })
  role!: string;

  @Column({ type: 'timestamptz' })
  joinedAt!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  leftAt!: Date | null;

  @Column({ type: 'varchar', nullable: true })
  leaveReason!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
