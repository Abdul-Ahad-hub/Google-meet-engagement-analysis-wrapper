import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

export interface AgendaTopic {
  id: string;
  title: string;
  startMin: number;
  endMin: number;
}

/**
 * One hosted Google Meet analysis run.
 * Links participants' attendance records and engagement sessions to a meeting,
 * along with its title, host, lifecycle status, and optional agenda topics.
 */
@Entity('meet_meetings')
export class MeetMeeting {
  @PrimaryColumn('uuid')
  id!: string;

  /** Google Meet code (e.g. abc-defg-hij). */
  @Index()
  @Column({ type: 'varchar' })
  meetingId!: string;

  @Column({ type: 'varchar', nullable: true })
  meetingTitle!: string | null;

  @Index()
  @Column({ type: 'varchar', nullable: true })
  hostEmail!: string | null;

  @Column({ type: 'varchar', nullable: true })
  hostName!: string | null;

  /** 'active' while host is running analysis, 'concluded' once ended for everyone. */
  @Column({ type: 'varchar', default: 'active' })
  status!: 'active' | 'concluded';

  @Column({ type: 'timestamptz' })
  startedAt!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  concludedAt!: Date | null;

  @Column({ type: 'boolean', default: false })
  endedForEveryone!: boolean;

  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  agendaTopics!: AgendaTopic[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
