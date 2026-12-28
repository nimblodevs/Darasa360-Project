import nodemailer, { type Transporter } from 'nodemailer';
import type { ConfigService } from '../../config/config.service.ts';
import {
  buildAccountCreatedTemplate,
  buildOrganizationReadyTemplate,
  buildSchoolEmailOtpTemplate,
  buildSignInAlertTemplate,
  buildTwoFactorChangedTemplate,
  buildTwoFactorEmailOtpTemplate,
  buildVerifyEmailTemplate,
  buildWelcomeOnboardingTemplate,
  type RenderedEmail,
} from './mail.templates.ts';

export interface MailSendResult {
  sent: boolean;
  reason?: 'not_configured' | 'invalid_recipient' | 'send_failed';
}

const VALID_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const NON_ROUTABLE_DOMAIN_RE = /\.(local|localhost|invalid)$/i;

function isDeliverableEmail(address: string): boolean {
  const trimmed = address.trim();
  if (!VALID_EMAIL_RE.test(trimmed)) return false;
  const domain = trimmed.slice(trimmed.lastIndexOf('@') + 1);
  return !NON_ROUTABLE_DOMAIN_RE.test(domain);
}

export class MailService {
  private transporter: Transporter | null = null;

  constructor(private readonly config: ConfigService) {}

  public isConfigured(): boolean {
    return this.config.get().smtp.configured;
  }

  private getTransporter(): Transporter | null {
    const smtp = this.config.get().smtp;
    if (!smtp.configured) return null;
    if (!this.transporter) {
      this.transporter = nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.secure,
        auth: {
          user: smtp.user,
          pass: smtp.appPassword,
        },
        pool: true,
        maxConnections: 3,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 15_000,
      });
    }
    return this.transporter;
  }

  private resolveFromAddress(): string {
    const smtp = this.config.get().smtp;
    const safeName = smtp.fromName.replace(/["\r\n]/g, '').trim() || 'Darasa360°';
    const email = smtp.fromEmail || smtp.user;
    return `"${safeName}" <${email}>`;
  }

  public getBaseUrl(overrideOrigin?: string | null): string {
    const configured = this.config.get().appUrl;
    if (overrideOrigin) {
      try {
        const parsed = new URL(overrideOrigin);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          return parsed.origin;
        }
      } catch {
        // fallback to configured API_URL
      }
    }
    return configured;
  }

  private async send(to: string, rendered: RenderedEmail): Promise<MailSendResult> {
    const recipient = typeof to === 'string' ? to.trim() : '';
    if (!isDeliverableEmail(recipient)) {
      return { sent: false, reason: 'invalid_recipient' };
    }

    const transporter = this.getTransporter();
    if (!transporter) {
      return { sent: false, reason: 'not_configured' };
    }

    try {
      await transporter.sendMail({
        from: this.resolveFromAddress(),
        to: recipient,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      });
      return { sent: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown SMTP error';
      console.error(`[mail] Failed to send "${rendered.subject}" via SMTP: ${message}`);
      return { sent: false, reason: 'send_failed' };
    }
  }

  public sendVerificationEmail(input: {
    to: string;
    fullName: string;
    otp: string;
    expiresInMinutes: number;
    isResend?: boolean;
    baseUrl?: string | null;
  }): Promise<MailSendResult> {
    const origin = this.getBaseUrl(input.baseUrl);
    const verifyPageUrl = `${origin}/verify-email`;
    const rendered = buildVerifyEmailTemplate({
      fullName: input.fullName,
      email: input.to,
      otp: input.otp,
      expiresInMinutes: input.expiresInMinutes,
      verifyPageUrl,
      isResend: input.isResend,
    });
    return this.send(input.to, rendered);
  }

  public sendWelcomeEmail(input: {
    to: string;
    fullName: string;
    baseUrl?: string | null;
  }): Promise<MailSendResult> {
    const origin = this.getBaseUrl(input.baseUrl);
    const signInUrl = `${origin}/login`;
    const rendered = buildWelcomeOnboardingTemplate({
      fullName: input.fullName,
      email: input.to,
      signInUrl,
    });
    return this.send(input.to, rendered);
  }

  public sendOrganizationReadyEmail(input: {
    to: string;
    fullName: string;
    organizationName: string;
    organizationSlug: string;
    schoolStructure: 'SINGLE' | 'MULTIPLE';
    schoolCount: number;
    baseUrl?: string | null;
  }): Promise<MailSendResult> {
    const origin = this.getBaseUrl(input.baseUrl);
    const dashboardUrl = `${origin}/app/dashboard`;
    const rendered = buildOrganizationReadyTemplate({
      fullName: input.fullName,
      email: input.to,
      organizationName: input.organizationName,
      organizationSlug: input.organizationSlug,
      schoolStructure: input.schoolStructure,
      schoolCount: input.schoolCount,
      dashboardUrl,
    });
    return this.send(input.to, rendered);
  }

  public sendSignInAlertEmail(input: {
    to: string;
    fullName: string;
    ip?: string | null;
    userAgent?: string | null;
    twoFactorVerified: boolean;
    baseUrl?: string | null;
  }): Promise<MailSendResult> {
    const origin = this.getBaseUrl(input.baseUrl);
    const accountUrl = `${origin}/app/account`;
    const rendered = buildSignInAlertTemplate({
      fullName: input.fullName,
      email: input.to,
      timestampIso: new Date().toISOString(),
      ip: input.ip,
      userAgent: input.userAgent,
      twoFactorVerified: input.twoFactorVerified,
      accountUrl,
    });
    return this.send(input.to, rendered);
  }

  public sendTwoFactorOtpEmail(input: {
    to: string;
    fullName: string;
    otp: string;
    expiresInMinutes: number;
    purpose: 'setup' | 'login';
  }): Promise<MailSendResult> {
    const rendered = buildTwoFactorEmailOtpTemplate({
      fullName: input.fullName,
      email: input.to,
      otp: input.otp,
      expiresInMinutes: input.expiresInMinutes,
      purpose: input.purpose,
    });
    return this.send(input.to, rendered);
  }

  public sendTwoFactorChangedEmail(input: {
    to: string;
    fullName: string;
    enabled: boolean;
    method?: 'TOTP' | 'EMAIL_OTP';
    baseUrl?: string | null;
  }): Promise<MailSendResult> {
    const origin = this.getBaseUrl(input.baseUrl);
    const accountUrl = `${origin}/app/account`;
    const rendered = buildTwoFactorChangedTemplate({
      fullName: input.fullName,
      email: input.to,
      enabled: input.enabled,
      method: input.method,
      timestampIso: new Date().toISOString(),
      accountUrl,
    });
    return this.send(input.to, rendered);
  }

  public sendSchoolEmailOtp(input: {
    to: string;
    recipientName: string;
    schoolName?: string;
    otp: string;
    expiresInMinutes: number;
  }): Promise<MailSendResult> {
    const rendered = buildSchoolEmailOtpTemplate({
      recipientName: input.recipientName,
      email: input.to,
      schoolName: input.schoolName,
      otp: input.otp,
      expiresInMinutes: input.expiresInMinutes,
    });
    return this.send(input.to, rendered);
  }

  public sendAccountCreatedEmail(input: {
    to: string;
    fullName: string;
    userCode: string;
    temporaryPassword: string;
    workspaceLabel?: string | null;
    roleLabel?: string | null;
    baseUrl?: string | null;
  }): Promise<MailSendResult> {
    const origin = this.getBaseUrl(input.baseUrl);
    const signInUrl = `${origin}/login`;
    const rendered = buildAccountCreatedTemplate({
      fullName: input.fullName,
      email: input.to,
      userCode: input.userCode,
      temporaryPassword: input.temporaryPassword,
      signInUrl,
      workspaceLabel: input.workspaceLabel,
      roleLabel: input.roleLabel,
    });
    return this.send(input.to, rendered);
  }
}
