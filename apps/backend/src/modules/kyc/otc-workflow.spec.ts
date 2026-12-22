import { KycService } from './kyc.service';
import { CashKycController } from '../cash-collections/cash-kyc.controller';
import { CashMailService } from '../cash-collections/cash-mail.service';
import { CashAuthService } from '../cash-collections/cash-auth.service';

test('concurrent and delayed retries share one receipt and confirmation, different documents do not', async () => {
  const receipts = new Map();
  const db = {
    cashAuditLog: {
      findUnique: async ({ where }: any) => receipts.get(where.id),
      create: async ({ data }: any) => {
        if (receipts.has(data.id)) throw { code: 'P2002' };
        receipts.set(data.id, data);
      },
    },
    secureFile: { create: jest.fn() },
    kycSubmission: {
      create: jest.fn().mockResolvedValueOnce({ id: 'first' }).mockResolvedValueOnce({ id: 'race' }).mockResolvedValueOnce({ id: 'changed' }),
      findUnique: async ({ where }: any) => ({ id: where.id }),
    },
    $transaction: (fn: any) => fn(db),
  };
  const sendKycSubmissionReceived = jest.fn().mockResolvedValue({});
  const service = new KycService(db as any, { sendKycSubmissionReceived } as any);
  const body = { applicantType: 'individual', applicantName: 'Fixture', email: 'fixture@example.invalid', payload: {} };
  const submit = (sha256 = 'same') => service.submit(body, [{ documentType: 'identity', sha256 }]);
  const [one, two] = await Promise.all([submit(), submit()]);
  expect(one.id).toBe(two.id);
  expect((await submit()).id).toBe(one.id);
  expect(sendKycSubmissionReceived).toHaveBeenCalledTimes(1);
  expect((await submit('different')).id).not.toBe(one.id);
  expect(sendKycSubmissionReceived).toHaveBeenCalledTimes(2);
});

test('OTC approval creates a client, records the OTC reviewer and only sends one decision', async () => {
  const current = { status: 'PENDING', email: 'applicant@example.invalid', applicantName: 'Applicant' };
  const db = {
    kycSubmission: { findUnique: async () => ({ ...current }), updateMany: async ({ data }: any) => {
      current.status = data.status;
      return { count: 1 };
    } },
    cashClient: { upsert: jest.fn() }, cashAuditLog: { create: jest.fn() },
    $transaction: (fn: any) => fn(db),
  };
  const sendKycApproved = jest.fn().mockResolvedValue({});
  const controller = new CashKycController({ sendKycApproved } as any, db as any, null!, null!);
  const review = (email: string) => controller.reviewClient('fixture', { status: 'APPROVED' }, { sub: 'reviewer', email } as any);
  await expect(review(current.email)).rejects.toThrow('own KYC');
  await review('reviewer@example.invalid');
  await review('reviewer@example.invalid');
  expect(db.cashClient.upsert).toHaveBeenCalledTimes(1);
  expect(db.cashAuditLog.create.mock.calls[0][0].data.actorId).toBe('reviewer');
  expect(sendKycApproved).toHaveBeenCalledTimes(1);
});

test('login button and numeric code share one five-minute challenge', async () => {
  const mail = new CashMailService(null!);
  const send = jest.spyOn(mail as any, 'send').mockResolvedValue({});
  const account = { email: 'fixture+otc@example.invalid', id: 'fixture' };
  const create = jest.fn();
  const db = {
    cashUser: { findFirst: async () => account },
    $transaction: (fn: any) => fn({ cashOtpChallenge: { deleteMany: jest.fn(), create }, cashAuditLog: { create: jest.fn() } }),
  };
  const auth = new CashAuthService(db as any, { get: (key: string) => key === 'CASH_JWT_SECRET' ? 'x'.repeat(40) : undefined } as any, null!, { resolve: () => 'ceo' } as any, mail);
  const start = Date.now();
  await auth.requestLoginCode(account.email, account.email);
  const expires = create.mock.calls[0][0].data.expiresAt.getTime();
  expect(expires).toBeGreaterThanOrEqual(start + 300000);
  expect(expires).toBeLessThanOrEqual(Date.now() + 300000);
  const [, , text, html] = send.mock.calls[0] as string[];
  const code = text.match(/\b\d{6}\b/)![0];
  expect(html).toContain('https://enakootc.com/#otc-login=fixture%2Botc%40example.invalid&amp;code=' + code);
  expect(html).toContain('5 minutes');
});
