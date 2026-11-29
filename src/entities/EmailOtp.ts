import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

/** One-time 6-digit email verification code sent via Brevo for dashboard sign-in. */
@Entity('email_otps')
export class EmailOtp {
  @PrimaryColumn('uuid')
  id!: string;

  @Index()
  @Column({ type: 'varchar' })
  email!: string;

  @Column({ type: 'varchar' })
  codeHash!: string;

  @Column({ type: 'varchar', nullable: true })
  name!: string | null;

  @Column({ type: 'timestamptz' })
  expiresAt!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  consumedAt!: Date | null;

  @Column({ type: 'int', default: 0 })
  attempts!: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
