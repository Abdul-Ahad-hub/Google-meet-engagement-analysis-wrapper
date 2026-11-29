import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface SendOtpResult {
  delivered: boolean;
  devCode?: string;
}

/**
 * Transactional email sender backed by Brevo's SMTP REST API.
 * Used to send 6-digit email verification codes for dashboard sign-in.
 */
@Injectable()
export class BrevoMailService {
  private readonly logger = new Logger(BrevoMailService.name);
  private cachedSenderEmail: string | null = null;

  constructor(private readonly config: ConfigService) {}

  private async resolveSenderEmail(apiKey: string): Promise<string> {
    const configured = this.config.get<string>('BREVO_SENDER_EMAIL')?.trim();
    if (configured) return configured;
    if (this.cachedSenderEmail) return this.cachedSenderEmail;

    try {
      const res = await fetch('https://api.brevo.com/v3/senders', {
        headers: { 'api-key': apiKey, accept: 'application/json' },
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          senders?: Array<{ email?: string; active?: boolean }>;
        };
        const active =
          data.senders?.find((s) => s.active && s.email)?.email ??
          data.senders?.find((s) => s.email)?.email;
        if (active) {
          this.cachedSenderEmail = active;
          return active;
        }
      }
    } catch (err) {
      this.logger.warn(`Could not query Brevo senders: ${(err as Error).message}`);
    }

    this.cachedSenderEmail = 'abdulahadtayyab07@gmail.com';
    return this.cachedSenderEmail;
  }

  async sendOtp(email: string, code: string, name?: string | null): Promise<SendOtpResult> {
    const apiKey = this.config.get<string>('BREVO_API_KEY')?.trim() ?? '';
    const senderName = this.config.get<string>('BREVO_SENDER_NAME')?.trim() || 'Meet Engagement';

    if (!apiKey) {
      if (this.config.get<string>('NODE_ENV') === 'production') {
        throw new ServiceUnavailableException('Email verification service is not configured.');
      }
      this.logger.warn(`BREVO_API_KEY not configured; OTP for ${email}: ${code}`);
      return { delivered: false, devCode: code };
    }

    const senderEmail = await this.resolveSenderEmail(apiKey);
    const greeting = name?.trim() ? `Hi ${name.trim()},` : 'Hi,';

    const payload = {
      sender: { name: senderName, email: senderEmail },
      to: [{ email, ...(name?.trim() ? { name: name.trim() } : {}) }],
      subject: `${code} is your Meet Engagement verification code`,
      textContent:
        `${greeting}\n\n` +
        `Your Meet Engagement dashboard verification code is: ${code}\n\n` +
        `This code expires in 10 minutes. If you didn't request it, you can ignore this email.\n`,
      htmlContent:
        `<div style="font-family: 'Google Sans', Roboto, Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; color: #202124;">` +
        `<h2 style="margin: 0 0 12px; font-weight: 500; color: #1a73e8;">Meet Engagement</h2>` +
        `<p style="margin: 0 0 16px; font-size: 14px; color: #5f6368;">${greeting}</p>` +
        `<p style="margin: 0 0 16px; font-size: 14px;">Enter this verification code to sign in to your host analytics dashboard:</p>` +
        `<div style="background: #f8fafd; border: 1px solid #e8eaed; border-radius: 16px; padding: 18px; text-align: center; font-size: 28px; font-weight: 600; letter-spacing: 6px; color: #202124;">${code}</div>` +
        `<p style="margin: 16px 0 0; font-size: 12px; color: #80868b;">This code expires in 10 minutes.</p>` +
        `</div>`,
    };

    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      this.logger.error(`Brevo send failed (${res.status}): ${detail.slice(0, 300)}`);
      throw new ServiceUnavailableException('Failed to send verification email. Please try again.');
    }

    this.logger.log(`Verification code sent via Brevo to ${email}`);
    return { delivered: true };
  }
}
