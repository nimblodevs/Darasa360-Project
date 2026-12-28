export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const BRAND = {
  forest: '#228B22',
  forestDark: '#1B6E1B',
  pine: '#0f2918',
  orange: '#FF8C00',
  teal: '#00A8A8',
  tomato: '#FF6347',
  ink: '#0f172a',
  slate: '#475569',
  muted: '#64748b',
  border: '#e2e8f0',
  surface: '#f8fafc',
  card: '#ffffff',
};

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeHttpUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // fall through
  }
  return '#';
}

function getFirstName(fullName: string): string {
  const first = fullName.trim().split(/\s+/)[0];
  return first || 'there';
}

function renderBrandMark(): string {
  return `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
      <tr>
        <td style="padding-right:10px;vertical-align:middle;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;border-spacing:2px;">
            <tr>
              <td style="width:10px;height:10px;background-color:${BRAND.tomato};border-radius:3px 5px 5px 3px;font-size:0;line-height:0;">&nbsp;</td>
              <td style="width:10px;height:10px;background-color:${BRAND.orange};border-radius:5px 3px 3px 5px;font-size:0;line-height:0;">&nbsp;</td>
            </tr>
            <tr>
              <td style="width:10px;height:10px;background-color:${BRAND.forest};border-radius:3px 5px 5px 3px;font-size:0;line-height:0;">&nbsp;</td>
              <td style="width:10px;height:10px;background-color:${BRAND.teal};border-radius:5px 3px 3px 5px;font-size:0;line-height:0;">&nbsp;</td>
            </tr>
          </table>
        </td>
        <td style="vertical-align:middle;font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:20px;font-weight:700;letter-spacing:-0.02em;color:#ffffff;">
          Darasa<span style="color:#86efac;">360</span>
        </td>
      </tr>
    </table>
  `;
}

function renderEmailShell(input: {
  preheader: string;
  eyebrow: string;
  heading: string;
  lead: string;
  bodyHtml: string;
  ctaLabel?: string;
  ctaUrl?: string;
  secondaryNoteHtml?: string;
  recipientEmail: string;
}): string {
  const year = new Date().getFullYear();
  const safePreheader = escapeHtml(input.preheader);
  const safeEyebrow = escapeHtml(input.eyebrow);
  const safeHeading = escapeHtml(input.heading);
  const safeLead = escapeHtml(input.lead);
  const safeEmail = escapeHtml(input.recipientEmail);
  const safeCtaUrl = input.ctaUrl ? escapeHtml(sanitizeHttpUrl(input.ctaUrl)) : '';
  const safeCtaLabel = input.ctaLabel ? escapeHtml(input.ctaLabel) : '';

  const ctaBlock =
    input.ctaLabel && input.ctaUrl
      ? `
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 24px 0;">
          <tr>
            <td align="center" bgcolor="${BRAND.forest}" style="border-radius:8px;background-color:${BRAND.forest};">
              <a href="${safeCtaUrl}" target="_blank" rel="noopener noreferrer"
                 style="display:inline-block;padding:13px 28px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;letter-spacing:0.01em;">
                ${safeCtaLabel} &nbsp;&rarr;
              </a>
            </td>
          </tr>
        </table>
      `
      : '';

  return `<!doctype html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1.0" />
    <meta name="x-apple-disable-message-reformatting" />
    <meta name="color-scheme" content="light dark" />
    <meta name="supported-color-schemes" content="light dark" />
    <title>${safeHeading} — Darasa360°</title>
    <style>
      @media only screen and (max-width: 620px) {
        .email-outer { padding: 16px 10px !important; }
        .email-header { padding: 28px 24px !important; }
        .email-body { padding: 28px 24px !important; }
        .email-footer { padding: 20px 24px !important; }
        .email-heading { font-size: 22px !important; }
      }
      @media (prefers-color-scheme: dark) {
        .dm-bg { background-color: #020617 !important; }
        .dm-card { background-color: #0f172a !important; border-color: #1e293b !important; }
        .dm-text { color: #f1f5f9 !important; }
        .dm-muted { color: #94a3b8 !important; }
        .dm-box { background-color: #1e293b !important; border-color: #334155 !important; }
      }
    </style>
  </head>
  <body class="dm-bg" style="margin:0;padding:0;background-color:${BRAND.surface};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;color:${BRAND.ink};">
    <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:transparent;opacity:0;">
      ${safePreheader}
    </div>

    <table role="presentation" class="dm-bg" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background-color:${BRAND.surface};border-collapse:collapse;">
      <tr>
        <td align="center" class="email-outer" style="padding:36px 16px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%;border-collapse:collapse;">
            <!-- Main Card -->
            <tr>
              <td class="dm-card" style="background-color:${BRAND.card};border:1px solid ${BRAND.border};border-radius:16px;overflow:hidden;">
                <!-- Brand Header -->
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
                  <tr>
                    <td class="email-header" style="background-color:${BRAND.pine};background-image:linear-gradient(135deg,#0f2918 0%,#143a22 55%,#0c2a2a 100%);padding:32px 40px;">
                      ${renderBrandMark()}
                      <p style="margin:22px 0 0 0;font-size:12px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#86efac;">
                        ${safeEyebrow}
                      </p>
                      <h1 class="email-heading" style="margin:8px 0 0 0;font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:26px;line-height:1.25;font-weight:700;letter-spacing:-0.02em;color:#ffffff;">
                        ${safeHeading}
                      </h1>
                    </td>
                  </tr>
                </table>

                <!-- Multi-accent hairline bar -->
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
                  <tr>
                    <td width="25%" style="height:3px;background-color:${BRAND.tomato};font-size:0;line-height:0;">&nbsp;</td>
                    <td width="25%" style="height:3px;background-color:${BRAND.orange};font-size:0;line-height:0;">&nbsp;</td>
                    <td width="25%" style="height:3px;background-color:${BRAND.forest};font-size:0;line-height:0;">&nbsp;</td>
                    <td width="25%" style="height:3px;background-color:${BRAND.teal};font-size:0;line-height:0;">&nbsp;</td>
                  </tr>
                </table>

                <!-- Content Body -->
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
                  <tr>
                    <td class="email-body" style="padding:36px 40px;">
                      <p class="dm-text" style="margin:0 0 20px 0;font-size:15px;line-height:1.65;color:${BRAND.slate};">
                        ${safeLead}
                      </p>

                      ${ctaBlock}

                      ${input.bodyHtml}

                      ${
                        input.secondaryNoteHtml
                          ? `<div style="margin-top:24px;padding-top:20px;border-top:1px solid ${BRAND.border};">${input.secondaryNoteHtml}</div>`
                          : ''
                      }
                    </td>
                  </tr>
                </table>

                <!-- Footer -->
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
                  <tr>
                    <td class="email-footer dm-box" style="background-color:${BRAND.surface};border-top:1px solid ${BRAND.border};padding:22px 40px;">
                      <p class="dm-muted" style="margin:0;font-size:12px;line-height:1.6;color:${BRAND.muted};">
                        This email was sent to <strong style="color:${BRAND.slate};">${safeEmail}</strong> for your Darasa360° account.
                      </p>
                      <p class="dm-muted" style="margin:8px 0 0 0;font-size:12px;line-height:1.6;color:${BRAND.muted};">
                        &copy; ${year} Darasa360° &nbsp;&middot;&nbsp; School Management Platform
                      </p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function buildVerifyEmailTemplate(input: {
  fullName: string;
  email: string;
  otp: string;
  expiresInMinutes: number;
  verifyPageUrl: string;
  isResend?: boolean;
}): RenderedEmail {
  const firstName = getFirstName(input.fullName);
  const safeOtp = escapeHtml(input.otp.trim());
  const spacedDigits = safeOtp.split('').map((d) => `<td align="center" style="width:44px;height:52px;background-color:#ffffff;border:1.5px solid #cbd5e1;border-radius:10px;font-family:'JetBrains Mono','SFMono-Regular',Menlo,Monaco,Consolas,monospace;font-size:24px;font-weight:700;color:${BRAND.pine};line-height:52px;">${d}</td>`).join('<td style="width:8px;font-size:0;line-height:0;">&nbsp;</td>');

  const subject = input.isResend
    ? `${input.otp} is your new Darasa360° verification code`
    : `${input.otp} is your Darasa360° verification code`;

  const bodyHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="dm-box" style="width:100%;border-collapse:collapse;background-color:${BRAND.surface};border:1px solid ${BRAND.border};border-radius:14px;margin:8px 0 24px 0;">
      <tr>
        <td align="center" style="padding:26px 20px;">
          <p class="dm-muted" style="margin:0 0 14px 0;font-size:11px;font-weight:600;letter-spacing:0.1em;text-transform:uppercase;color:${BRAND.muted};">
            One-time verification code
          </p>
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:0 auto;">
            <tr>
              ${spacedDigits}
            </tr>
          </table>
          <p class="dm-muted" style="margin:16px 0 0 0;font-size:12px;color:${BRAND.muted};">
            Expires in <strong style="color:${BRAND.ink};">${input.expiresInMinutes} minutes</strong> &nbsp;&middot;&nbsp; Do not share this code
          </p>
        </td>
      </tr>
    </table>

    <p class="dm-muted" style="margin:0;font-size:13px;line-height:1.6;color:${BRAND.slate};">
      Enter this 6-digit code on the verification screen to activate your account. Once verified, you can sign in and set up your school workspace.
    </p>
  `;

  const secondaryNoteHtml = `
    <p class="dm-muted" style="margin:0;font-size:12px;line-height:1.6;color:${BRAND.muted};">
      For your security, Darasa360° will never ask for this code over the phone or email. If you didn&rsquo;t create an account, you can safely ignore this message.
    </p>
  `;

  const html = renderEmailShell({
    preheader: `Use code ${input.otp} to verify your Darasa360° account. It expires in ${input.expiresInMinutes} minutes.`,
    eyebrow: input.isResend ? 'New verification code' : 'Email verification',
    heading: 'Verify your email address',
    lead: `Hello ${firstName}, thanks for signing up for Darasa360°. Enter the 6-digit code below to confirm your email address.`,
    ctaLabel: 'Open verification screen',
    ctaUrl: input.verifyPageUrl,
    bodyHtml,
    secondaryNoteHtml,
    recipientEmail: input.email,
  });

  const text = [
    `Hello ${firstName},`,
    '',
    'Your Darasa360° email verification code is:',
    '',
    `    ${input.otp}`,
    '',
    `This code expires in ${input.expiresInMinutes} minutes.`,
    '',
    `Enter it here: ${input.verifyPageUrl}`,
    '',
    'Do not share this code with anyone. If you did not create a Darasa360° account, you can safely ignore this email.',
  ].join('\n');

  return { subject, html, text };
}

export function buildWelcomeOnboardingTemplate(input: {
  fullName: string;
  email: string;
  signInUrl: string;
}): RenderedEmail {
  const firstName = getFirstName(input.fullName);

  const steps = [
    {
      num: '01',
      title: 'Sign in securely',
      detail: 'Use your confirmed email and password. Enable two-factor authentication anytime from Account Settings.',
    },
    {
      num: '02',
      title: 'Create your organization',
      detail: 'Set up your school group or standalone institution, brand logo, and initial campus structure.',
    },
    {
      num: '03',
      title: 'Launch academics & directories',
      detail: 'Configure curricula, academic years, classes, staff assignments, and student enrollment records.',
    },
  ];

  const stepsHtml = steps
    .map(
      (step, idx) => `
      <tr>
        <td style="padding:${idx === 0 ? '0' : '14px'} 0 ${idx === steps.length - 1 ? '0' : '14px'} 0;${
          idx < steps.length - 1 ? `border-bottom:1px solid ${BRAND.border};` : ''
        }vertical-align:top;width:36px;">
          <span style="display:inline-block;width:26px;height:26px;line-height:26px;text-align:center;border-radius:6px;background-color:#eaf5ea;color:${BRAND.forestDark};font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:700;">
            ${step.num}
          </span>
        </td>
        <td style="padding:${idx === 0 ? '0' : '14px'} 0 ${idx === steps.length - 1 ? '0' : '14px'} 12px;${
          idx < steps.length - 1 ? `border-bottom:1px solid ${BRAND.border};` : ''
        }vertical-align:top;">
          <p class="dm-text" style="margin:0;font-size:14px;font-weight:600;color:${BRAND.ink};">${escapeHtml(step.title)}</p>
          <p class="dm-muted" style="margin:3px 0 0 0;font-size:13px;line-height:1.5;color:${BRAND.muted};">${escapeHtml(step.detail)}</p>
        </td>
      </tr>`
    )
    .join('');

  const bodyHtml = `
    <p class="dm-text" style="margin:0 0 14px 0;font-size:13px;font-weight:600;color:${BRAND.ink};">
      Your first three steps
    </p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
      ${stepsHtml}
    </table>
  `;

  const secondaryNoteHtml = `
    <p class="dm-muted" style="margin:0;font-size:12px;line-height:1.6;color:${BRAND.muted};">
      One Darasa360° identity gives you seamless, strictly isolated access to every school and campus you manage.
    </p>
  `;

  const html = renderEmailShell({
    preheader: 'Your email is confirmed. Sign in to create your first Darasa360° organization.',
    eyebrow: 'Welcome aboard',
    heading: `You’re all set, ${firstName}`,
    lead: 'Your email address has been confirmed and your Darasa360° identity is active. Sign in now to create your organization or access your authorized school workspaces.',
    ctaLabel: 'Sign in to Darasa360°',
    ctaUrl: input.signInUrl,
    bodyHtml,
    secondaryNoteHtml,
    recipientEmail: input.email,
  });

  const text = [
    `Hello ${firstName},`,
    '',
    'Your email address has been confirmed and your Darasa360° account is active.',
    '',
    'Sign in to get started:',
    input.signInUrl,
    '',
    'Your first three steps:',
    '01. Sign in securely (and optionally enable 2FA in Account Settings).',
    '02. Create your organization and school structure.',
    '03. Configure academics, staff, and student records.',
  ].join('\n');

  return {
    subject: 'Welcome to Darasa360° — your email is confirmed',
    html,
    text,
  };
}

export function buildOrganizationReadyTemplate(input: {
  fullName: string;
  email: string;
  organizationName: string;
  organizationSlug: string;
  schoolStructure: 'SINGLE' | 'MULTIPLE';
  schoolCount: number;
  dashboardUrl: string;
}): RenderedEmail {
  const firstName = getFirstName(input.fullName);
  const structureLabel =
    input.schoolStructure === 'SINGLE' ? 'Single-school organization' : 'Multi-school organization';

  const bodyHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="dm-box" style="width:100%;border-collapse:collapse;background-color:${BRAND.surface};border:1px solid ${BRAND.border};border-radius:10px;">
      <tr>
        <td style="padding:18px 20px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
            <tr>
              <td style="padding:4px 0;font-size:13px;color:${BRAND.muted};">Organization</td>
              <td align="right" style="padding:4px 0;font-size:13px;font-weight:600;color:${BRAND.ink};">${escapeHtml(input.organizationName)}</td>
            </tr>
            <tr>
              <td style="padding:4px 0;font-size:13px;color:${BRAND.muted};">Workspace slug</td>
              <td align="right" style="padding:4px 0;font-family:'JetBrains Mono',monospace;font-size:12px;color:${BRAND.slate};">${escapeHtml(input.organizationSlug)}</td>
            </tr>
            <tr>
              <td style="padding:4px 0;font-size:13px;color:${BRAND.muted};">Structure</td>
              <td align="right" style="padding:4px 0;font-size:13px;color:${BRAND.slate};">${escapeHtml(structureLabel)}</td>
            </tr>
            <tr>
              <td style="padding:4px 0;font-size:13px;color:${BRAND.muted};">Initial schools</td>
              <td align="right" style="padding:4px 0;font-family:'JetBrains Mono',monospace;font-size:12px;color:${BRAND.ink};">${input.schoolCount}</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  `;

  const html = renderEmailShell({
    preheader: `${input.organizationName} is live on Darasa360°.`,
    eyebrow: 'Workspace ready',
    heading: `${input.organizationName} is ready`,
    lead: `Great work, ${firstName}. Your new organization workspace has been provisioned with organization isolation, scoped roles, and audit logging enabled from day one.`,
    ctaLabel: 'Open dashboard',
    ctaUrl: input.dashboardUrl,
    bodyHtml,
    recipientEmail: input.email,
  });

  const text = [
    `Hello ${firstName},`,
    '',
    `Your Darasa360° organization "${input.organizationName}" (${input.organizationSlug}) is ready.`,
    `Structure: ${structureLabel}`,
    `Initial schools: ${input.schoolCount}`,
    '',
    `Open your dashboard: ${input.dashboardUrl}`,
  ].join('\n');

  return {
    subject: `${input.organizationName} is ready on Darasa360°`,
    html,
    text,
  };
}

export function buildSignInAlertTemplate(input: {
  fullName: string;
  email: string;
  timestampIso: string;
  ip?: string | null;
  userAgent?: string | null;
  twoFactorVerified: boolean;
  accountUrl: string;
}): RenderedEmail {
  const firstName = getFirstName(input.fullName);
  const formattedTime = new Date(input.timestampIso).toUTCString();
  const deviceSummary = (input.userAgent || 'Unknown browser or device').slice(0, 120);

  const bodyHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="dm-box" style="width:100%;border-collapse:collapse;background-color:${BRAND.surface};border:1px solid ${BRAND.border};border-radius:10px;">
      <tr>
        <td style="padding:18px 20px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
            <tr>
              <td style="padding:4px 0;font-size:13px;color:${BRAND.muted};">Time (UTC)</td>
              <td align="right" style="padding:4px 0;font-size:13px;color:${BRAND.ink};font-weight:600;">${escapeHtml(formattedTime)}</td>
            </tr>
            <tr>
              <td style="padding:4px 0;font-size:13px;color:${BRAND.muted};">IP address</td>
              <td align="right" style="padding:4px 0;font-family:'JetBrains Mono',monospace;font-size:12px;color:${BRAND.slate};">${escapeHtml(input.ip || 'Unavailable')}</td>
            </tr>
            <tr>
              <td style="padding:4px 0;font-size:13px;color:${BRAND.muted};">Two-factor auth</td>
              <td align="right" style="padding:4px 0;font-size:13px;color:${input.twoFactorVerified ? BRAND.forestDark : BRAND.slate};font-weight:600;">${input.twoFactorVerified ? 'Verified' : 'Not enabled'}</td>
            </tr>
            <tr>
              <td style="padding:4px 0;font-size:13px;color:${BRAND.muted};vertical-align:top;">Device</td>
              <td align="right" style="padding:4px 0 4px 16px;font-size:12px;color:${BRAND.muted};word-break:break-word;">${escapeHtml(deviceSummary)}</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  `;

  const secondaryNoteHtml = `
    <p class="dm-muted" style="margin:0;font-size:12px;line-height:1.6;color:${BRAND.muted};">
      If this wasn&rsquo;t you, revoke the active session immediately from Account Settings and enable two-factor authentication.
    </p>
  `;

  const html = renderEmailShell({
    preheader: `New sign-in to your Darasa360° account at ${formattedTime}.`,
    eyebrow: 'Security notice',
    heading: 'New sign-in to your account',
    lead: `Hello ${firstName}, we detected a new sign-in to your Darasa360° account. If this was you, no action is needed.`,
    ctaLabel: 'Review active sessions',
    ctaUrl: input.accountUrl,
    bodyHtml,
    secondaryNoteHtml,
    recipientEmail: input.email,
  });

  const text = [
    `Hello ${firstName},`,
    '',
    'We detected a new sign-in to your Darasa360° account.',
    `Time: ${formattedTime}`,
    `IP address: ${input.ip || 'Unavailable'}`,
    `Two-factor auth: ${input.twoFactorVerified ? 'Verified' : 'Not enabled'}`,
    `Device: ${deviceSummary}`,
    '',
    `If this wasn't you, review and revoke active sessions here: ${input.accountUrl}`,
  ].join('\n');

  return {
    subject: 'New sign-in to your Darasa360° account',
    html,
    text,
  };
}

export function buildTwoFactorEmailOtpTemplate(input: {
  fullName: string;
  email: string;
  otp: string;
  expiresInMinutes: number;
  purpose: 'setup' | 'login';
}): RenderedEmail {
  const firstName = getFirstName(input.fullName);
  const safeOtp = escapeHtml(input.otp.trim());
  const spacedDigits = safeOtp
    .split('')
    .map(
      (d) =>
        `<td align="center" style="width:44px;height:52px;background-color:#ffffff;border:1.5px solid #cbd5e1;border-radius:10px;font-family:'JetBrains Mono','SFMono-Regular',Menlo,Monaco,Consolas,monospace;font-size:24px;font-weight:700;color:${BRAND.pine};line-height:52px;">${d}</td>`
    )
    .join('<td style="width:8px;font-size:0;line-height:0;">&nbsp;</td>');

  const isSetup = input.purpose === 'setup';
  const subject = isSetup
    ? `${input.otp} is your Darasa360° 2FA setup code`
    : `${input.otp} is your Darasa360° sign-in code`;

  const bodyHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="dm-box" style="width:100%;border-collapse:collapse;background-color:${BRAND.surface};border:1px solid ${BRAND.border};border-radius:14px;margin:8px 0 24px 0;">
      <tr>
        <td align="center" style="padding:26px 20px;">
          <p class="dm-muted" style="margin:0 0 14px 0;font-size:11px;font-weight:600;letter-spacing:0.1em;text-transform:uppercase;color:${BRAND.muted};">
            ${isSetup ? '2FA setup code' : 'One-time sign-in code'}
          </p>
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:0 auto;">
            <tr>
              ${spacedDigits}
            </tr>
          </table>
          <p class="dm-muted" style="margin:16px 0 0 0;font-size:12px;color:${BRAND.muted};">
            Expires in <strong style="color:${BRAND.ink};">${input.expiresInMinutes} minutes</strong> &nbsp;&middot;&nbsp; Do not share this code
          </p>
        </td>
      </tr>
    </table>
  `;

  const html = renderEmailShell({
    preheader: isSetup
      ? `Your Darasa360° two-factor setup code is ${input.otp}.`
      : `Your Darasa360° sign-in code is ${input.otp}.`,
    eyebrow: 'Two-factor authentication',
    heading: isSetup ? 'Verify your email for 2FA' : 'Confirm your sign-in',
    lead: isSetup
      ? `Hello ${firstName}, enter the 6-digit code below on your Darasa360° Account page to enable email-based two-factor authentication.`
      : `Hello ${firstName}, enter the 6-digit code below to finish signing in to your Darasa360° account.`,
    bodyHtml,
    secondaryNoteHtml: `<p class="dm-muted" style="margin:0;font-size:12px;line-height:1.6;color:${BRAND.muted};">If you didn&rsquo;t request this code, you can safely ignore this email and consider updating your password.</p>`,
    recipientEmail: input.email,
  });

  const text = [
    `Hello ${firstName},`,
    '',
    isSetup
      ? `Enter this 6-digit code to enable two-factor authentication via email:`
      : `Enter this 6-digit code to finish signing in to Darasa360°:`,
    '',
    input.otp,
    '',
    `This code expires in ${input.expiresInMinutes} minutes. Do not share it with anyone.`,
  ].join('\n');

  return { subject, html, text };
}

export function buildTwoFactorChangedTemplate(input: {
  fullName: string;
  email: string;
  enabled: boolean;
  method?: 'TOTP' | 'EMAIL_OTP';
  timestampIso: string;
  accountUrl: string;
}): RenderedEmail {
  const firstName = getFirstName(input.fullName);
  const formattedTime = new Date(input.timestampIso).toUTCString();
  const methodNote =
    input.method === 'EMAIL_OTP'
      ? 'Future sign-ins will require a 6-digit code sent to your registered email address or one of your saved recovery codes. Store your recovery codes somewhere safe offline.'
      : 'Future sign-ins will require a 6-digit code from your authenticator app or one of your saved recovery codes. Store your recovery codes somewhere safe offline.';

  const bodyHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="dm-box" style="width:100%;border-collapse:collapse;background-color:${BRAND.surface};border:1px solid ${BRAND.border};border-radius:10px;">
      <tr>
        <td style="padding:18px 20px;">
          <p class="dm-text" style="margin:0;font-size:14px;line-height:1.6;color:${BRAND.slate};">
            ${
              input.enabled
                ? methodNote
                : 'Future sign-ins will only require your email and password until you re-enable two-factor authentication.'
            }
          </p>
          <p class="dm-muted" style="margin:10px 0 0 0;font-size:12px;color:${BRAND.muted};">
            Changed at: ${escapeHtml(formattedTime)}
          </p>
        </td>
      </tr>
    </table>
  `;

  const html = renderEmailShell({
    preheader: input.enabled
      ? 'Two-factor authentication is now enabled on your Darasa360° account.'
      : 'Two-factor authentication was disabled on your Darasa360° account.',
    eyebrow: 'Account security',
    heading: input.enabled
      ? 'Two-factor authentication enabled'
      : 'Two-factor authentication disabled',
    lead: `Hello ${firstName}, the two-factor authentication setting on your Darasa360° account was updated.`,
    ctaLabel: 'Open security settings',
    ctaUrl: input.accountUrl,
    bodyHtml,
    recipientEmail: input.email,
  });

  const text = [
    `Hello ${firstName},`,
    '',
    `Two-factor authentication was ${input.enabled ? 'enabled' : 'disabled'} on your Darasa360° account at ${formattedTime}.`,
    '',
    `Review account security settings: ${input.accountUrl}`,
  ].join('\n');

  return {
    subject: input.enabled
      ? 'Two-factor authentication enabled — Darasa360°'
      : 'Two-factor authentication disabled — Darasa360°',
    html,
    text,
  };
}

export function buildSchoolEmailOtpTemplate(input: {
  recipientName: string;
  email: string;
  schoolName?: string;
  otp: string;
  expiresInMinutes: number;
}): RenderedEmail {
  const firstName = getFirstName(input.recipientName);
  const safeOtp = escapeHtml(input.otp.trim());
  const schoolLabel = input.schoolName?.trim() || 'your school';
  const spacedDigits = safeOtp
    .split('')
    .map(
      (d) =>
        `<td align="center" style="width:44px;height:52px;background-color:#ffffff;border:1.5px solid #cbd5e1;border-radius:10px;font-family:'JetBrains Mono','SFMono-Regular',Menlo,Monaco,Consolas,monospace;font-size:24px;font-weight:700;color:${BRAND.pine};line-height:52px;">${d}</td>`
    )
    .join('<td style="width:8px;font-size:0;line-height:0;">&nbsp;</td>');

  const bodyHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="dm-box" style="width:100%;border-collapse:collapse;background-color:${BRAND.surface};border:1px solid ${BRAND.border};border-radius:14px;margin:8px 0 24px 0;">
      <tr>
        <td align="center" style="padding:26px 20px;">
          <p class="dm-muted" style="margin:0 0 14px 0;font-size:11px;font-weight:600;letter-spacing:0.1em;text-transform:uppercase;color:${BRAND.muted};">
            School email verification code
          </p>
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin:0 auto;">
            <tr>
              ${spacedDigits}
            </tr>
          </table>
          <p class="dm-muted" style="margin:16px 0 0 0;font-size:12px;color:${BRAND.muted};">
            Expires in <strong style="color:${BRAND.ink};">${input.expiresInMinutes} minutes</strong> &nbsp;&middot;&nbsp; Do not share this code
          </p>
        </td>
      </tr>
    </table>
    <p class="dm-muted" style="margin:0;font-size:13px;line-height:1.6;color:${BRAND.slate};">
      Enter this 6-digit code in the organization setup form to confirm that <strong>${escapeHtml(input.email)}</strong> can receive official communications for ${escapeHtml(schoolLabel)}.
    </p>
  `;

  const html = renderEmailShell({
    preheader: `Use code ${input.otp} to verify ${input.email} for ${schoolLabel}.`,
    eyebrow: 'School email verification',
    heading: 'Verify your school email',
    lead: `Hello ${firstName}, use the 6-digit code below to verify this email address for ${schoolLabel} on Darasa360°.`,
    bodyHtml,
    secondaryNoteHtml: `<p class="dm-muted" style="margin:0;font-size:12px;line-height:1.6;color:${BRAND.muted};">If you didn&rsquo;t request this verification code, you can safely ignore this message.</p>`,
    recipientEmail: input.email,
  });

  const text = [
    `Hello ${firstName},`,
    '',
    `Your Darasa360° verification code for ${schoolLabel} (${input.email}) is:`,
    '',
    `    ${input.otp}`,
    '',
    `This code expires in ${input.expiresInMinutes} minutes. Do not share it with anyone.`,
  ].join('\n');

  return {
    subject: `${input.otp} is your Darasa360° school email verification code`,
    html,
    text,
  };
}

export function buildAccountCreatedTemplate(input: {
  fullName: string;
  email: string;
  userCode: string;
  temporaryPassword: string;
  signInUrl: string;
  workspaceLabel?: string | null;
  roleLabel?: string | null;
}): RenderedEmail {
  const firstName = getFirstName(input.fullName);
  const safeUserCode = escapeHtml(input.userCode.trim());
  const safeEmail = escapeHtml(input.email.trim());
  const safeTempPassword = escapeHtml(input.temporaryPassword);
  const safeWorkspace = input.workspaceLabel?.trim() ? escapeHtml(input.workspaceLabel.trim()) : null;
  const safeRole = input.roleLabel?.trim() ? escapeHtml(input.roleLabel.trim()) : null;

  const accessRows = [
    safeWorkspace
      ? `
            <tr>
              <td style="padding:6px 0;font-size:13px;color:${BRAND.muted};border-top:1px solid ${BRAND.border};">Workspace</td>
              <td align="right" style="padding:6px 0;font-size:13px;font-weight:600;color:${BRAND.ink};border-top:1px solid ${BRAND.border};">${safeWorkspace}</td>
            </tr>`
      : '',
    safeRole
      ? `
            <tr>
              <td style="padding:6px 0;font-size:13px;color:${BRAND.muted};border-top:1px solid ${BRAND.border};">Assigned role</td>
              <td align="right" style="padding:6px 0;font-size:13px;font-weight:600;color:${BRAND.ink};border-top:1px solid ${BRAND.border};">${safeRole}</td>
            </tr>`
      : '',
  ].join('');

  const bodyHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="dm-box" style="width:100%;border-collapse:collapse;background-color:${BRAND.surface};border:1px solid ${BRAND.border};border-radius:12px;margin:8px 0 20px 0;">
      <tr>
        <td style="padding:20px 22px;">
          <p class="dm-muted" style="margin:0 0 12px 0;font-size:11px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:${BRAND.muted};">
            Your account credentials
          </p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
            <tr>
              <td style="padding:6px 0;font-size:13px;color:${BRAND.muted};">User ID</td>
              <td align="right" style="padding:6px 0;font-family:'JetBrains Mono','SFMono-Regular',Menlo,Monaco,Consolas,monospace;font-size:14px;font-weight:700;color:${BRAND.forestDark};">${safeUserCode}</td>
            </tr>
            <tr>
              <td style="padding:6px 0;font-size:13px;color:${BRAND.muted};border-top:1px solid ${BRAND.border};">Sign-in email</td>
              <td align="right" style="padding:6px 0;font-size:13px;font-weight:600;color:${BRAND.ink};border-top:1px solid ${BRAND.border};">${safeEmail}</td>
            </tr>
            <tr>
              <td style="padding:6px 0;font-size:13px;color:${BRAND.muted};border-top:1px solid ${BRAND.border};">Temporary password</td>
              <td align="right" style="padding:6px 0;border-top:1px solid ${BRAND.border};">
                <span style="display:inline-block;padding:4px 10px;border-radius:6px;background-color:#ffffff;border:1px solid #cbd5e1;font-family:'JetBrains Mono','SFMono-Regular',Menlo,Monaco,Consolas,monospace;font-size:13px;font-weight:700;color:${BRAND.pine};letter-spacing:0.02em;">
                  ${safeTempPassword}
                </span>
              </td>
            </tr>
            ${accessRows}
          </table>
        </td>
      </tr>
    </table>

    <p class="dm-muted" style="margin:0;font-size:13px;line-height:1.6;color:${BRAND.slate};">
      For your security, you will be prompted to replace this temporary password with a private password the first time you sign in.
    </p>
  `;

  const secondaryNoteHtml = `
    <p class="dm-muted" style="margin:0;font-size:12px;line-height:1.6;color:${BRAND.muted};">
      Keep your User ID (<strong style="font-family:'JetBrains Mono',monospace;color:${BRAND.slate};">${safeUserCode}</strong>) for future reference. Do not share your password with anyone. If you weren&rsquo;t expecting this account, contact your school or platform administrator.
    </p>
  `;

  const html = renderEmailShell({
    preheader: `Your Darasa360° account is ready. User ID: ${input.userCode}. Sign in with your temporary password.`,
    eyebrow: 'Account created',
    heading: `Welcome to Darasa360°, ${firstName}`,
    lead: 'An administrator has created a Darasa360° account for you. Use your email address and temporary password below to sign in and complete setup.',
    ctaLabel: 'Sign in to Darasa360°',
    ctaUrl: input.signInUrl,
    bodyHtml,
    secondaryNoteHtml,
    recipientEmail: input.email,
  });

  const textLines = [
    `Hello ${firstName},`,
    '',
    'An administrator has created a Darasa360° account for you.',
    '',
    `User ID: ${input.userCode.trim()}`,
    `Sign-in email: ${input.email.trim()}`,
    `Temporary password: ${input.temporaryPassword}`,
  ];
  if (input.workspaceLabel?.trim()) {
    textLines.push(`Workspace: ${input.workspaceLabel.trim()}`);
  }
  if (input.roleLabel?.trim()) {
    textLines.push(`Assigned role: ${input.roleLabel.trim()}`);
  }
  textLines.push(
    '',
    `Sign in here: ${input.signInUrl}`,
    '',
    'You will be required to change this temporary password on your first sign-in.',
    'Do not share your credentials with anyone.'
  );

  return {
    subject: `Your Darasa360° account (${input.userCode.trim()}) is ready`,
    html,
    text: textLines.join('\n'),
  };
}

