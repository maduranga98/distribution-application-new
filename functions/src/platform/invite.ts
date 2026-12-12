import { escapeHtml } from './fields';

export type InviteMessage = { subject: string; text: string; html: string };

/** The invitation sent to a new owner: a link where they choose their own password. */
export function inviteMessage(input: {
  companyName: string;
  ownerName: string;
  link: string;
}): InviteMessage {
  const subject = `Your ${input.companyName} account is ready`;
  const text = [
    `Hello ${input.ownerName},`,
    '',
    `An account has been created for you as the owner of ${input.companyName}.`,
    'Open this link to choose your password and sign in:',
    input.link,
    '',
    'If you were not expecting this email you can ignore it.',
  ].join('\n');
  const html = [
    `<p>Hello ${escapeHtml(input.ownerName)},</p>`,
    `<p>An account has been created for you as the owner of <strong>${escapeHtml(
      input.companyName,
    )}</strong>.</p>`,
    `<p><a href="${escapeHtml(input.link)}">Choose your password and sign in</a></p>`,
    '<p>If you were not expecting this email you can ignore it.</p>',
  ].join('');
  return { subject, text, html };
}
