import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';

// Shared mail-provider infrastructure is allowed; company contacts, roles,
// templates and OS audit tables are never consulted for Cash messages.
@Injectable()
export class CashMailService {
  constructor(private readonly config: ConfigService) {}
  private async send(to: string, subject: string, text: string, html?: string) {
    const key = this.config.get<string>('CASH_RESEND_API_KEY') || this.config.get<string>('RESEND_API_KEY');
    const from = this.config.get<string>('CASH_MAIL_FROM') || this.config.get<string>('SMTP_FROM');
    const replyTo = this.config.get<string>('CASH_MAIL_REPLY_TO') || this.config.get<string>('SMTP_FROM');
    if (!key || !from || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from) || !replyTo || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(replyTo)) throw new ServiceUnavailableException('Cash mail delivery is not configured');
    try {
      const result = await new Resend(key).emails.send({ to, from, replyTo, subject, text, html });
      if (result.error || !result.data?.id) throw Error();
      return { success: true, messageId: result.data.id };
    } catch { throw new ServiceUnavailableException('Cash email delivery failed; no delivery confirmation is available'); }
  }
  sendCollectionReceiptAlert(input: { toEmail: string; clientName: string; collectionId: string; amount: number; currency: string; collectorName: string; location: string; status: string }) {
    return this.send(input.toEmail, 'Cash collection ' + input.collectionId, ['Cash collection record', 'Reference: ' + input.collectionId, 'Client: ' + input.clientName, 'Amount: ' + input.amount + ' ' + input.currency, 'Status: ' + input.status, 'Collector: ' + input.collectorName, 'Location: ' + input.location].join('\n'));
  }
  sendLoginCode(toEmail: string, code: string) {
    const link = 'https://enakootc.com/#otc-login=' + encodeURIComponent(toEmail) + '&code=' + code;
    const text = 'Your ENAKO OTC login code is ' + code + '. It expires in 5 minutes or when you request a new code. Log in: ' + link + ' If you did not request this, ignore this email.';
    const html = `<div style="background:#f5f6f8;padding:28px 12px;font:16px Arial,sans-serif;color:#142437">
      <div style="max-width:560px;margin:auto;background:white;border-top:8px solid #f87c24;padding:32px">
        <strong style="font-size:24px;letter-spacing:2px">ENAKO <span style="color:#087f98">OTC</span></strong>
        <h2 style="margin-top:36px;font-size:19px">Your ENAKO OTC login code</h2>
        <div style="font-size:32px;letter-spacing:6px;font-weight:bold">${code}</div>
        <p>This code and login link expire in 5 minutes or when you request a new code. You can use either one once.</p>
        <h3 style="margin-top:28px;font-size:17px">Prefer to skip typing the code?</h3>
        <a href="${link.replace('&', '&amp;')}" style="display:inline-block;background:#076b80;color:white;padding:13px 28px;border-radius:8px;text-decoration:none;font-weight:bold">Log in to ENAKO OTC</a>
        <p style="font-size:13px;color:#536477;margin-top:28px">Never share this code or link. If you did not request it, ignore this email.</p>
      </div></div>`;
    return this.send(toEmail, 'Your ENAKO OTC login code', text, html);
  }
  sendPasswordResetCode(toEmail: string, code: string) {
    return this.send(toEmail, 'Reset your ENAKO Cash password', `Your ENAKO Cash password reset code is ${code}. It expires in 10 minutes and can be used once. If you did not request a password reset, ignore this message.`);
  }
}
