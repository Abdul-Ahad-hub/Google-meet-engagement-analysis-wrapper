import { createHash, createHmac, randomInt, randomUUID, timingSafeEqual } from 'crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EmailOtp } from '../entities/EmailOtp';
import { BrevoMailService } from './BrevoMailService';

export interface SignedTokenUser {
  email: string;
  name: string | null;
  sub: string;
}

interface TokenClaims {
  email: string;
  name: string | null;
  sub: string;
  iat: number;
  exp: number;
}

@Injectable()
export class AuthService {
  private static readonly OTP_TTL_MS = 10 * 60 * 1000;
  private static readonly TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  private static readonly MAX_ATTEMPTS = 5;

  constructor(
    @InjectRepository(EmailOtp)
    private readonly otpRepository: Repository<EmailOtp>,
    private readonly brevoMail: BrevoMailService,
    private readonly config: ConfigService,
  ) {}

  private normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
  }

  private hashCode(code: string): string {
    return createHash('sha256').update(code.trim()).digest('hex');
  }

  private getSigningSecret(): string {
    const explicit = this.config.get<string>('AUTH_SECRET')?.trim();
    if (explicit) return explicit;
    const seed =
      this.config.get<string>('BREVO_API_KEY')?.trim() ||
      this.config.get<string>('DATABASE_URL')?.trim() ||
      'dev-meet-engagement-secret';
    return createHash('sha256').update(`meet-engagement:${seed}`).digest('hex');
  }

  private signToken(claims: TokenClaims): string {
    const body = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
    const sig = createHmac('sha256', this.getSigningSecret()).update(body).digest('base64url');
    return `v1.${body}.${sig}`;
  }

  verifyToken(token: string): SignedTokenUser | null {
    if (!token.startsWith('v1.')) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const [, body, suppliedSig] = parts;
    const expectedSig = createHmac('sha256', this.getSigningSecret())
      .update(body)
      .digest('base64url');

    const a = Buffer.from(suppliedSig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

    try {
      const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as TokenClaims;
      if (!parsed.email || typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) {
        return null;
      }
      return {
        email: parsed.email,
        name: parsed.name ?? null,
        sub: parsed.sub || parsed.email,
      };
    } catch {
      return null;
    }
  }

  async requestOtp(rawEmail: string, rawName?: string | null) {
    const email = this.normalizeEmail(rawEmail);
    const name = rawName?.trim() || null;
    const code = String(randomInt(100000, 1000000));
    const expiresAt = new Date(Date.now() + AuthService.OTP_TTL_MS);

    const record = this.otpRepository.create({
      id: randomUUID(),
      email,
      codeHash: this.hashCode(code),
      name,
      expiresAt,
      consumedAt: null,
      attempts: 0,
    });
    await this.otpRepository.save(record);

    const delivery = await this.brevoMail.sendOtp(email, code, name);
    return {
      ok: true,
      email,
      expiresInSeconds: AuthService.OTP_TTL_MS / 1000,
      ...(delivery.devCode ? { devCode: delivery.devCode } : {}),
    };
  }

  async verifyOtp(rawEmail: string, rawCode: string) {
    const email = this.normalizeEmail(rawEmail);
    const code = rawCode.trim();

    const latest = await this.otpRepository
      .createQueryBuilder('o')
      .where('LOWER(o.email) = LOWER(:email)', { email })
      .andWhere('o.consumedAt IS NULL')
      .orderBy('o.createdAt', 'DESC')
      .getOne();

    if (!latest) {
      throw new UnauthorizedException('No active verification code found. Request a new code.');
    }
    if (latest.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException('Verification code has expired. Request a new code.');
    }
    if (latest.attempts >= AuthService.MAX_ATTEMPTS) {
      throw new UnauthorizedException('Too many failed attempts. Request a new code.');
    }

    const suppliedHash = Buffer.from(this.hashCode(code));
    const expectedHash = Buffer.from(latest.codeHash);
    const valid =
      suppliedHash.length === expectedHash.length && timingSafeEqual(suppliedHash, expectedHash);

    if (!valid) {
      latest.attempts += 1;
      await this.otpRepository.save(latest);
      throw new UnauthorizedException('Incorrect verification code.');
    }

    latest.consumedAt = new Date();
    await this.otpRepository.save(latest);

    const now = Date.now();
    const expiresAt = now + AuthService.TOKEN_TTL_MS;
    const displayName = latest.name || email.split('@')[0];
    const token = this.signToken({
      email,
      name: displayName,
      sub: email,
      iat: now,
      exp: expiresAt,
    });

    return {
      ok: true,
      token,
      expiresAt,
      user: {
        email,
        name: displayName,
      },
    };
  }
}
