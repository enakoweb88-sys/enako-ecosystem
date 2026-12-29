import { SecretsController } from './secrets.controller';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';

const user = { sub: 'owner', sid: 'session', email: 'owner@example.invalid', role: 'CTO' } as any;
function fixture() {
  let row: any;
  let ciphertext = '';
  const matches = (w: any) => row.userId === w.userId && row.sessionId === w.sessionId &&
    row.tokenHash === w.tokenHash && row.expiresAt > w.expiresAt.gt;
  const db: any = {
    $transaction: (fn: any) => fn(db), $queryRaw: jest.fn(),
    auditLog: { create: jest.fn() },
    secretAccess: {
      upsert: ({ create }: any) => { row = create; },
      findUnique: () => row,
      findFirst: ({ where }: any) => matches(where) ? row : null,
      update: ({ data }: any) => Object.assign(row, data),
      updateMany: ({ where, data }: any) => {
        if (where.tokenHash && !matches(where)) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
    },
    secretGroup: {
      updateMany: ({ data }: any) => { ciphertext = data.ciphertext; return { count: 1 }; },
      findFirst: () => ({ id: 'group', ciphertext }),
    },
  };
  let code = '';
  const controller = new SecretsController(db, { get: () => 'ab'.repeat(32) } as any, {
    sendEmail: async ({ text }: any) => { code = text.match(/\d{6}/)[0]; return { success: true }; },
  } as any);
  return { controller, getCode: () => code, ciphertext: () => ciphertext };
}

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

it('keeps codes short-lived and renews only a valid unlocked OS session', async () => {
  const { controller, getCode } = fixture();
  await controller.request(user);
  jest.advanceTimersByTime(300000);
  await expect(controller.verify(user, { code: getCode() })).rejects.toThrow();
  await controller.request(user);
  const { token } = await controller.verify(user, { code: getCode() });
  jest.advanceTimersByTime(10 * 60000);
  await expect(controller.activity({ ...user, sid: 'other' }, token)).rejects.toThrow();
  await expect(controller.activity(user, '0'.repeat(64))).rejects.toThrow();
  await controller.activity(user, token);
  jest.advanceTimersByTime(10 * 60000);
  await controller.activity(user, token);
  jest.advanceTimersByTime(15 * 60000);
  await expect(controller.activity(user, token)).rejects.toThrow();
});

it('encrypts and reloads mixed credentials and refuses renewal after manual lock', async () => {
  const { controller, getCode, ciphertext } = fixture();
  await controller.request(user);
  const { token } = await controller.verify(user, { code: getCode() });
  const entries = [
    { key: 'ACCOUNT_1', type: 'Password', value: 'fixture-password', explanation: '', instructions: 'Check phone',
      account: { name: 'Work login', email: 'work@example.invalid', phone: '+237600000000', verification: 'authenticator' } },
    { key: 'API_TOKEN', type: 'API key', value: 'fixture-api', explanation: '', instructions: '' },
    { key: 'HOST', type: 'Environment variable', value: 'fixture-host', explanation: '', instructions: '' },
  ];
  const dto = Reflect.getMetadata('design:paramtypes', SecretsController.prototype, 'save')[3];
  const payload: any = plainToInstance(dto, { version: 1, entries });
  expect(await validate(payload, { whitelist: true })).toHaveLength(0);
  await controller.save(user, token, 'group', payload);
  expect(ciphertext()).not.toContain('fixture-password');
  expect(ciphertext()).not.toContain('work@example.invalid');
  expect((await controller.read(user, token, 'group')).entries).toEqual(entries);
  payload.entries[0].account.email = 'invalid';
  expect(await validate(payload)).not.toHaveLength(0);
  await controller.lock(user);
  await expect(controller.activity(user, token)).rejects.toThrow();
});
