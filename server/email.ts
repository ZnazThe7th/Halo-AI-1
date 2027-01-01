import { Resend } from 'resend';

export interface Mail { to: string; subject: string; html: string }
export type SendMail = (mail: Mail) => Promise<void>;

/** Null when email isn't set up. Callers must then say so, never pretend a message was sent. */
export function mailerFromEnv(): SendMail | null {
  const { RESEND_API_KEY, EMAIL_FROM } = process.env;
  if (!RESEND_API_KEY || !EMAIL_FROM) return null;
  const resend = new Resend(RESEND_API_KEY);
  return async (mail) => {
    const { error } = await resend.emails.send({ from: EMAIL_FROM, ...mail });
    if (error) throw new Error(`Email was not accepted: ${error.message}`);
  };
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const layout = (body: string) =>
  `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.6;color:#18181b;max-width:480px;margin:0 auto;padding:24px">${body}</div>`;

export const resetEmail = (code: string) => ({
  subject: 'Your Halo password reset code',
  html: layout(`<p>Use this code to set a new password:</p><p style="font-size:28px;font-weight:bold;letter-spacing:4px">${code}</p><p>It works for 15 minutes. If you didn't ask for it, you can ignore this email.</p>`),
});

const button = (link: string, text: string) => `<p><a href="${escape(link)}" style="display:inline-block;background:#ea580c;color:#000;padding:12px 24px;font-weight:bold;text-decoration:none">${text}</a></p>
<p style="font-size:14px;color:#52525b">Or open this link: ${escape(link)}</p>`;

export const inviteEmail = (v: { owner: string; team: string; link: string }) => ({
  subject: `${v.owner} invited you to ${v.team} on Halo`.replace(/[\r\n]/g, ' '),
  html: layout(`<p>${escape(v.owner)} invited you to join ${escape(v.team)} on Halo, where you clock your tasks and expenses for the team.</p>
<p>You'll see exactly what is shared before you join. Anything you mark Personal stays private.</p>${button(v.link, 'See the invitation')}
<p style="font-size:14px;color:#52525b">The link works once, for 7 days. If you weren't expecting this, you can ignore it.</p>`),
});

export const ratingEmail = (v: { client: string; business: string; service: string; date: string; link: string }) => ({
  subject: `How was your visit to ${v.business}?`.replace(/[\r\n]/g, ' '),
  html: layout(`<p>Hi ${escape(v.client)},</p><p>Thanks for visiting ${escape(v.business)} for your ${escape(v.service)} on ${escape(v.date)}. How did it go?</p>${button(v.link, 'Rate your visit')}`),
});
