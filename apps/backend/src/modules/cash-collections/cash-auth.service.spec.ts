import * as bcrypt from 'bcryptjs';
import { CashAuthService } from './cash-auth.service';
import { CashAccessGuard } from './cash-access.guard';

it('resets, signs in, changes only the signed-in account password and invalidates sessions', async () => {
  const user = { id: 'one', email: 'one@example.org', passwordHash: bcrypt.hashSync('original password', 4) };
  let challenge: any;
  let code = '';
  const db: any = {
    cashUser: {
      findFirst: async () => user, findMany: async () => [user],
      update: async ({ data }: any) => Object.assign(user, data),
      updateMany: async ({ where, data }: any) => {
        expect(where).toMatchObject({ id: user.id, passwordHash: user.passwordHash });
        Object.assign(user, data);
        return { count: 1 };
      },
    },
    cashOtpChallenge: {
      create: async ({ data }: any) => { challenge = data; },
      findFirst: async () => challenge, deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    cashAuditLog: { create: jest.fn() },
    cashSession: { create: jest.fn(), updateMany: jest.fn() },
    $transaction: (fn: any) => fn(db),
  };
  const auth = new CashAuthService(db, { get: (key: string) => key === 'CASH_JWT_SECRET' ? 's'.repeat(32) : undefined } as any,
    { signAsync: async () => 'token' } as any,
    { grants: () => ({ one: 'ceo' }), resolve: () => 'ceo', require: () => 'ceo' } as any,
    { sendPasswordResetCode: async (_: string, value: string) => { code = value; } } as any);
  await auth.requestPasswordResetCode(user.email);
  await auth.resetPassword(user.email, code, 'reset password');
  await expect(auth.login(user.email, 'reset password')).resolves.toHaveProperty('accessToken');
  const principal = { sub: user.id } as any;
  await expect(auth.changePassword(principal, 'wrong', 'changed password')).rejects.toThrow('incorrect');
  await auth.changePassword(principal, 'reset password', 'changed password');
  expect(db.cashSession.updateMany).toHaveBeenCalledTimes(2);
  expect(db.cashOtpChallenge.deleteMany).toHaveBeenLastCalledWith({ where: { cashUserId: user.id } });
  await expect(auth.login(user.email, 'reset password')).rejects.toThrow();
  await expect(auth.login(user.email, 'changed password')).resolves.toHaveProperty('accessToken');
});

it('checks the authenticated role on follow-up requests through the support gateway', async () => {
  const guard = new CashAccessGuard({} as any, { require: jest.fn() } as any, { getAllAndOverride: () => 'session' } as any);
  const request = { headers: { authorization: 'Bearer token' }, gatewayIdentity: { email: 'support@enako.cm' },
    cashPrincipal: { email: 'one@example.org', cashLevel: 'ceo' } };
  const context: any = { switchToHttp: () => ({ getRequest: () => request }), getHandler: jest.fn(), getClass: jest.fn() };
  await expect(guard.canActivate(context)).resolves.toBe(true);
  request.cashPrincipal.cashLevel = 'operator';
  await expect(guard.canActivate(context)).rejects.toThrow('Gateway');
});
