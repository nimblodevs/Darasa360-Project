export { MailService, type MailSendResult } from './mail.service.ts';
export {
  buildOrganizationReadyTemplate,
  buildSignInAlertTemplate,
  buildTwoFactorChangedTemplate,
  buildVerifyEmailTemplate,
  buildWelcomeOnboardingTemplate,
  type RenderedEmail,
} from './mail.templates.ts';

export const MAIL_CONTRACT = Symbol('MAIL_CONTRACT');
