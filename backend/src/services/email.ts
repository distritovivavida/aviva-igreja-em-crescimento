import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

export interface SentEmailRecord {
  to: string;
  subject: string;
  text: string;
  html: string;
  kind: 'verify-email' | 'password-reset' | 'email-change' | 'invitation' | 'reminder' | 'message-notice';
  actionUrl: string;
  sentAt: Date;
}

export const testEmailOutbox: SentEmailRecord[] = [];

export function clearTestEmailOutbox() {
  testEmailOutbox.length = 0;
}

const transporter = nodemailer.createTransport({
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  secure: env.SMTP_SECURE,
  ...(env.SMTP_USER
    ? {
        auth: {
          user: env.SMTP_USER,
          pass: env.SMTP_PASS,
        },
      }
    : {}),
});

async function dispatchEmail(record: Omit<SentEmailRecord, 'sentAt'>) {
  if (env.NODE_ENV === 'test') {
    testEmailOutbox.push({ ...record, sentAt: new Date() });
    return;
  }

  await transporter.sendMail({
    from: env.SMTP_FROM,
    to: record.to,
    subject: record.subject,
    text: record.text,
    html: record.html,
  });
}

function wrapHtml(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="pt-BR">
  <body style="margin:0;padding:24px;background:#F7F9FB;font-family:Inter,Arial,sans-serif;color:#16212E;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E1E7EE;border-radius:12px;overflow:hidden;">
      <tr>
        <td style="padding:24px 28px;background:#1F4E79;color:#FFFFFF;">
          <h1 style="margin:0;font-size:20px;font-weight:600;">${env.APP_NAME}</h1>
        </td>
      </tr>
      <tr>
        <td style="padding:28px;">
          <h2 style="margin:0 0 12px;font-size:18px;color:#16212E;">${title}</h2>
          ${bodyHtml}
          <p style="margin:24px 0 0;font-size:12px;color:#56667A;">
            Esta é uma mensagem automática do sistema ${env.APP_NAME}. Não compartilhe links de acesso ou redefinição com terceiros.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export async function sendVerificationEmail(params: {
  to: string;
  name: string;
  verifyUrl: string;
}) {
  const subject = `Confirme seu e-mail — ${env.APP_NAME}`;
  const text = [
    `Olá, ${params.name}!`,
    '',
    `Para ativar sua conta no ${env.APP_NAME}, confirme seu endereço de e-mail acessando o link abaixo (válido por 24 horas):`,
    params.verifyUrl,
    '',
    'Se você não solicitou este cadastro, ignore esta mensagem.',
  ].join('\n');

  const html = wrapHtml(
    'Confirme seu endereço de e-mail',
    `<p style="margin:0 0 16px;line-height:1.6;">Olá, <strong>${params.name}</strong>!</p>
     <p style="margin:0 0 20px;line-height:1.6;">Para concluir seu cadastro e acessar o sistema, confirme seu e-mail clicando no botão abaixo (link válido por 24 horas):</p>
     <p style="margin:0 0 20px;">
       <a href="${params.verifyUrl}" style="display:inline-block;padding:12px 20px;background:#1F4E79;color:#FFFFFF;text-decoration:none;border-radius:8px;font-weight:600;">Confirmar e-mail</a>
     </p>
     <p style="margin:0;font-size:13px;color:#56667A;word-break:break-all;">Se o botão não funcionar, copie e cole este endereço no navegador:<br>${params.verifyUrl}</p>`
  );

  await dispatchEmail({
    to: params.to,
    subject,
    text,
    html,
    kind: 'verify-email',
    actionUrl: params.verifyUrl,
  });
}

export async function sendPasswordResetEmail(params: {
  to: string;
  name: string;
  resetUrl: string;
}) {
  const subject = `Redefinição de senha — ${env.APP_NAME}`;
  const text = [
    `Olá, ${params.name}!`,
    '',
    `Recebemos uma solicitação para redefinir sua senha no ${env.APP_NAME}.`,
    'O link abaixo é de uso único e expira em 30 minutos:',
    params.resetUrl,
    '',
    'Ao redefinir a senha, todas as sessões ativas serão encerradas.',
    'Se você não solicitou a redefinição, ignore este e-mail.',
  ].join('\n');

  const html = wrapHtml(
    'Redefinição de senha',
    `<p style="margin:0 0 16px;line-height:1.6;">Olá, <strong>${params.name}</strong>!</p>
     <p style="margin:0 0 20px;line-height:1.6;">Recebemos um pedido para redefinir sua senha. Use o link abaixo — ele é de <strong>uso único</strong> e válido por <strong>30 minutos</strong>:</p>
     <p style="margin:0 0 20px;">
       <a href="${params.resetUrl}" style="display:inline-block;padding:12px 20px;background:#1F4E79;color:#FFFFFF;text-decoration:none;border-radius:8px;font-weight:600;">Redefinir minha senha</a>
     </p>
     <p style="margin:0 0 12px;font-size:13px;color:#56667A;">Por segurança, ao alterar sua senha todas as sessões ativas serão encerradas.</p>
     <p style="margin:0;font-size:13px;color:#56667A;word-break:break-all;">Link direto:<br>${params.resetUrl}</p>`
  );

  await dispatchEmail({
    to: params.to,
    subject,
    text,
    html,
    kind: 'password-reset',
    actionUrl: params.resetUrl,
  });
}

export async function sendEmailChangeConfirmation(params: {
  to: string;
  name: string;
  confirmUrl: string;
}) {
  const subject = `Confirme a alteração de e-mail — ${env.APP_NAME}`;
  const text = [
    `Olá, ${params.name}!`,
    '',
    `Você solicitou alterar seu e-mail de acesso no ${env.APP_NAME} para ${params.to}.`,
    'Para confirmar o novo endereço, acesse o link abaixo (válido por 60 minutos):',
    params.confirmUrl,
    '',
    'Se você não solicitou esta alteração, ignore esta mensagem.',
  ].join('\n');

  const html = wrapHtml(
    'Confirme seu novo e-mail',
    `<p style="margin:0 0 16px;line-height:1.6;">Olá, <strong>${params.name}</strong>!</p>
     <p style="margin:0 0 20px;line-height:1.6;">Para concluir a troca do seu e-mail de acesso para <strong>${params.to}</strong>, clique no botão abaixo (válido por 60 minutos):</p>
     <p style="margin:0 0 20px;">
       <a href="${params.confirmUrl}" style="display:inline-block;padding:12px 20px;background:#1F4E79;color:#FFFFFF;text-decoration:none;border-radius:8px;font-weight:600;">Confirmar novo e-mail</a>
     </p>
     <p style="margin:0;font-size:13px;color:#56667A;word-break:break-all;">Link direto:<br>${params.confirmUrl}</p>`
  );

  await dispatchEmail({
    to: params.to,
    subject,
    text,
    html,
    kind: 'email-change',
    actionUrl: params.confirmUrl,
  });
}

export async function sendInvitationEmail(params: {
  to: string;
  invitedByName: string;
  districtName: string;
  association: string;
  roleLabel: string;
  inviteUrl: string;
  isDistrictTransfer?: boolean;
}) {
  const subject = params.isDistrictTransfer
    ? `Passagem do distrito ${params.districtName} — ${env.APP_NAME}`
    : `Convite para o distrito ${params.districtName} — ${env.APP_NAME}`;

  const intro = params.isDistrictTransfer
    ? `${params.invitedByName} convidou você para assumir como pastor (Administrador principal) o distrito ${params.districtName} (${params.association}), recebendo o histórico completo do planejamento.`
    : `${params.invitedByName} convidou você para participar do distrito ${params.districtName} (${params.association}) com o perfil ${params.roleLabel}.`;

  const text = [
    'Olá!',
    '',
    intro,
    '',
    'Para aceitar o convite e criar sua senha exclusiva de acesso (link válido por 7 dias):',
    params.inviteUrl,
    '',
    'Se você não esperava este convite, pode ignorar esta mensagem.',
  ].join('\n');

  const html = wrapHtml(
    params.isDistrictTransfer ? 'Passagem de distrito' : 'Convite para participar do distrito',
    `<p style="margin:0 0 16px;line-height:1.6;">${intro}</p>
     <p style="margin:0 0 20px;line-height:1.6;">Clique no botão abaixo para aceitar o convite (válido por <strong>7 dias</strong>):</p>
     <p style="margin:0 0 20px;">
       <a href="${params.inviteUrl}" style="display:inline-block;padding:12px 20px;background:#1F4E79;color:#FFFFFF;text-decoration:none;border-radius:8px;font-weight:600;">Aceitar convite</a>
     </p>
     <p style="margin:0;font-size:13px;color:#56667A;word-break:break-all;">Link direto:<br>${params.inviteUrl}</p>`
  );

  await dispatchEmail({
    to: params.to,
    subject,
    text,
    html,
    kind: 'invitation',
    actionUrl: params.inviteUrl,
  });
}

export async function sendReminderEmail(params: {
  to: string;
  name: string;
  title: string;
  message: string;
  linkUrl: string;
}) {
  const subject = `Lembrete: ${params.title} — ${env.APP_NAME}`;
  const text = [
    `Olá, ${params.name}!`,
    '',
    params.title,
    params.message,
    '',
    `Acesse no sistema: ${params.linkUrl}`,
  ].join('\n');

  const html = wrapHtml(
    params.title,
    `<p style="margin:0 0 12px;line-height:1.6;">Olá, <strong>${params.name}</strong>!</p>
     <p style="margin:0 0 20px;line-height:1.6;">${params.message}</p>
     <p style="margin:0;">
       <a href="${params.linkUrl}" style="display:inline-block;padding:12px 20px;background:#1F4E79;color:#FFFFFF;text-decoration:none;border-radius:8px;font-weight:600;">Abrir no sistema</a>
     </p>`
  );

  await dispatchEmail({
    to: params.to,
    subject,
    text,
    html,
    kind: 'reminder',
    actionUrl: params.linkUrl,
  });
}

export async function sendNewMessageNoticeEmail(params: {
  to: string;
  name: string;
  contextLabel: string;
  linkUrl: string;
}) {
  // Privacy rule: email NEVER reveals private message content
  const subject = `Nova mensagem interna — ${env.APP_NAME}`;
  const text = [
    `Olá, ${params.name}!`,
    '',
    `Você recebeu uma nova mensagem interna em "${params.contextLabel}".`,
    'Por privacidade, o conteúdo da mensagem está disponível apenas dentro do sistema:',
    params.linkUrl,
  ].join('\n');

  const html = wrapHtml(
    'Nova mensagem interna',
    `<p style="margin:0 0 12px;line-height:1.6;">Olá, <strong>${params.name}</strong>!</p>
     <p style="margin:0 0 20px;line-height:1.6;">Há uma nova mensagem na conversa de <strong>${params.contextLabel}</strong>. Por privacidade, o conteúdo é exibido apenas dentro do sistema.</p>
     <p style="margin:0;">
       <a href="${params.linkUrl}" style="display:inline-block;padding:12px 20px;background:#1F4E79;color:#FFFFFF;text-decoration:none;border-radius:8px;font-weight:600;">Ler mensagem no sistema</a>
     </p>`
  );

  await dispatchEmail({
    to: params.to,
    subject,
    text,
    html,
    kind: 'message-notice',
    actionUrl: params.linkUrl,
  });
}
