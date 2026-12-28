import React, { useState } from 'react';
import { ShieldCheck, AlertCircle, Eye, EyeOff, Building, Phone, User, Mail, Lock, Key } from 'lucide-react';
import { CollectorUser } from '../types';
import { getCashLoginHint, requestCashLoginCode, requestCashPasswordResetCode, resetCashPassword } from '../api/cashApi';

interface LoginViewProps {
  changedEmail?: string;
  onLogin: (credentials: { emailOrPhone: string; password?: string; role?: string; remember: boolean }) => Promise<{ success: boolean; error?: string }>;
  onOtpLogin: (email: string, code: string) => Promise<{ success: boolean; error?: string }>;
  onSignUp: (userData: { firstName: string; lastName: string; email: string; phone?: string; branch: string; role: string; password?: string }) => { success: boolean; error?: string };
  currentUser: CollectorUser;
}

export const LoginView: React.FC<LoginViewProps> = ({ changedEmail, onLogin, onOtpLogin, onSignUp, currentUser }) => {
  type LoginRole = '' | 'CEO' | 'COO' | 'ADMIN' | 'OPERATIONS' | 'ACCOUNTANT' | 'SENIOR' | 'COLLECTOR';
  const [loginRole, setLoginRole] = useState<LoginRole>('');

  // Credentials are intentionally blank. Never expose privileged credentials in the UI.
  const [email, setEmail] = useState(changedEmail || '');
  const [password, setPassword] = useState('');

  // Collector Credentials Defaults (Phone & PIN)
  const [phoneOrTerminal, setPhoneOrTerminal] = useState('');
  const [pinCode, setPinCode] = useState('');
  const [otpMode, setOtpMode] = useState(false);
  const [passwordResetMode, setPasswordResetMode] = useState(false);
  const [otpEmail, setOtpEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpNotice, setOtpNotice] = useState<string | null>(changedEmail ? 'Password changed. Sign in with your new password for ' + changedEmail : null);
  const [newPassword, setNewPassword] = useState('');

  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const usesEmail = !!loginRole && !['SENIOR', 'COLLECTOR'].includes(loginRole);
  React.useEffect(() => {
    if (loginRole || otpMode || passwordResetMode) return;
    const controller = new AbortController();
    getCashLoginHint(controller.signal).then(hint => {
      if (!hint || controller.signal.aborted) return;
      const roles = { ceo: 'CEO', coo: 'COO', administrator: 'ADMIN', operations: 'OPERATIONS', accountant: 'ACCOUNTANT', operator: 'COLLECTOR' } as const;
      if (!Object.prototype.hasOwnProperty.call(roles, hint.cashLevel)) return;
      const role = roles[hint.cashLevel];
      setLoginRole(role);
      if (role === 'COLLECTOR') setPhoneOrTerminal(hint.email);
      else setEmail(changedEmail || hint.email);
    }).catch(() => { /* Manual sign-in remains available without a verified hint. */ });
    return () => controller.abort();
  }, [loginRole, otpMode, passwordResetMode]);
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading || (!loginRole && !otpMode)) return;
    setErrorMsg(null);
    setIsLoading(true);

    setTimeout(async () => {
      if (passwordResetMode) {
        const normalizedEmail = otpEmail.trim().toLowerCase();
        if (!normalizedEmail) { setErrorMsg('Enter the OTC Cash CEO account email.'); setIsLoading(false); return; }
        if (!otpSent) {
          const result = await requestCashPasswordResetCode(normalizedEmail);
          if (!result.success) setErrorMsg(result.error || 'Could not request a password reset code.');
          else { setOtpSent(true); setOtpNotice('If this account is eligible, a reset code will arrive by email.'); }
          setIsLoading(false); return;
        }
        if (new TextEncoder().encode(newPassword).length > 72 || Array.from(newPassword).length < 12) {
          setErrorMsg('Use at least 12 characters and at most 72 bytes.'); setIsLoading(false); return;
        }
        const result = await resetCashPassword(normalizedEmail, otpCode.trim(), newPassword);
        if (!result.success) setErrorMsg(result.error || 'Could not reset the Cash password.');
        else { setPasswordResetMode(false); setOtpSent(false); setOtpCode(''); setNewPassword(''); setOtpNotice('Password reset for ' + normalizedEmail + '. Use this email and your new password to sign in.'); setEmail(normalizedEmail); setPassword(''); }
        setIsLoading(false); return;
      }
      if (otpMode) {
        const normalizedEmail = otpEmail.trim().toLowerCase();
        if (!normalizedEmail) { setErrorMsg('Enter your Cash account email address.'); setIsLoading(false); return; }
        if (!otpSent) {
          const result = await requestCashLoginCode(normalizedEmail);
          if (!result.success) setErrorMsg(result.error || 'Could not request a sign-in code.');
          else { setOtpSent(true); setErrorMsg(null); setOtpNotice('If that email has an active Cash account, a one-time code has been sent. Check your inbox.'); }
          setIsLoading(false);
          return;
        }
        const result = await onOtpLogin(normalizedEmail, otpCode.trim());
        if (!result.success) setErrorMsg(result.error || 'Invalid or expired sign-in code.');
        setIsLoading(false);
        return;
      }
      if (usesEmail) {
        const trimmedEmail = email.trim().toLowerCase();
        const res = await onLogin({
          emailOrPhone: trimmedEmail,
          password,
          role: loginRole,
          remember: true,
        });
        if (!res.success) {
          setErrorMsg(res.error || 'Invalid account credentials.');
        }
      } else {
        // Collector / Senior Cash Officer Login (Phone/Terminal ID/Email + PIN)
        if (!phoneOrTerminal.trim()) {
          setErrorMsg('Please enter your Phone Number, Terminal ID, or Email.');
          setIsLoading(false);
          return;
        }

        if (!pinCode.trim()) {
          setErrorMsg('Please enter your Account password.');
          setIsLoading(false);
          return;
        }

        const res = await onLogin({
          emailOrPhone: phoneOrTerminal.trim(),
          password: pinCode,
          role: loginRole === 'SENIOR' ? 'Senior Cash Officer' : 'Field Cash Collector',
          remember: true,
        });

        if (!res.success) {
          setErrorMsg(res.error || 'Collector account not found or password invalid.');
        }
      }
      setIsLoading(false);
    }, 300);
  };

  return (
    <div className="min-h-screen w-full bg-[#f9f9f9] text-[#1a1c1c] flex flex-col items-center justify-center p-4 selection:bg-[#0891b2] selection:text-white font-sans">
      <main className="w-full max-w-md relative z-10">
        {/* Auth Card */}
        <div className="bg-[#ffffff] border border-[#e5e5e5] shadow-sm p-8 flex flex-col gap-6">
          {/* Header */}
          <div className="flex flex-col items-center text-center space-y-1.5">
            <img src="/logo.svg" alt="Company Logo" className="h-16 w-auto object-contain mb-2" />
            <h1 className="text-2xl font-bold text-[#1a1c1c] tracking-tight">
              ENAKO OTC
            </h1>
            <p className="text-xs text-[#5f5e5e]">
              Sign in to your role-based OTC operations dashboard or collector terminal.
            </p>
          </div>

          {/* Validation Error Notice */}
          {errorMsg && (
            <div className="p-3.5 bg-[#ffdad6] border border-[#ffb4ab] text-[#93000a] text-xs rounded flex items-start gap-2.5 animate-in fade-in">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
          {otpNotice && <div role="status" className="p-3.5 bg-[#e6f5f3] border border-[#a6d9d3] text-[#075c58] text-xs rounded">{otpNotice}</div>}

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            {(otpMode || passwordResetMode) ? (
              <>
                <p className="text-sm text-[#5f5e5e]">{passwordResetMode ? 'Reset your password with a code sent to your Cash account email. Codes expire after 10 minutes.' : 'Enter the code or click Log in in your ENAKO OTC email. Both expire after 5 minutes.'}</p>
                <div className="space-y-1.5">
                  <label htmlFor="otp-email" className="block text-[11px] font-bold tracking-wider text-[#4a4a4a] uppercase">Cash account email *</label>
                  <input id="otp-email" autoComplete="username" type="email" required value={otpEmail} onChange={e => setOtpEmail(e.target.value)} disabled={otpSent} placeholder="name@example.com" className="block w-full h-12 px-3 border border-[#e5e5e5] bg-white text-sm focus:border-[#0891b2] focus:outline-none" />
                </div>
                {otpSent && (
                  <div className="space-y-1.5">
                    <label htmlFor="otp-code" className="block text-[11px] font-bold tracking-wider text-[#4a4a4a] uppercase">One-time code *</label>
                    <input id="otp-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={otpCode} onChange={e => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="6-digit code" className="block w-full h-12 px-3 border border-[#e5e5e5] bg-white font-mono text-sm tracking-[0.3em] focus:border-[#0891b2] focus:outline-none" />
                  </div>
                )}
                {passwordResetMode && otpSent && <div className="space-y-1.5"><label htmlFor="new-cash-password" className="block text-[11px] font-bold tracking-wider text-[#4a4a4a] uppercase">New password *</label><input id="new-cash-password" type="password" minLength={12} maxLength={72} autoComplete="new-password" required value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="At least 12 characters" className="block w-full h-12 px-3 border border-[#e5e5e5] bg-white text-sm focus:border-[#0891b2] focus:outline-none" /></div>}
              </>
            ) : (
            <>
            {/* Role Selection Dropdown */}
            <div className="space-y-1.5">
              <label htmlFor="login-role" className="block text-[11px] font-bold tracking-wider text-[#0891b2] uppercase">
                Account type *
              </label>
              <select
                id="login-role"
                value={loginRole}
                onChange={(e) => {
                  setLoginRole(e.target.value as LoginRole);
                  setErrorMsg(null);
                  setOtpNotice(null);
                  setEmail('');
                  setPassword('');
                  setShowPassword(false);
                  setPhoneOrTerminal('');
                  setPinCode('');
                  setOtpEmail('');
                  setOtpCode('');
                  setNewPassword('');
                }}
                required
                disabled={isLoading}
                className="block w-full h-12 px-3 border border-[#0891b2] bg-[#ecfeff] text-[#0891b2] text-xs font-bold uppercase focus:outline-none focus:ring-1 focus:ring-[#0891b2] cursor-pointer"
              >
                <option value="">Select your account type</option>
                <option value="CEO">Chief Executive Officer</option>
                <option value="COO">Chief Operating Officer</option>
                <option value="ADMIN">Cash Administrator</option>
                <option value="OPERATIONS">Operations Officer</option>
                <option value="ACCOUNTANT">Accountant</option>
                <option value="SENIOR">Senior Cash Officer</option>
                <option value="COLLECTOR">Field Cash Collector</option>
              </select>
            </div>

            {/* Fields for CEO / Executive Manager */}
            {!loginRole ? null : usesEmail ? (
              <>
                <div className="space-y-1.5">
                  <label htmlFor="email" className="block text-[11px] font-bold tracking-wider text-[#4a4a4a] uppercase">
                    {loginRole + " email"} *
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#5f5e5e]" />
                    <input
                      id="email" autoComplete="username"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      className="block w-full h-12 pl-10 pr-3.5 border border-[#e5e5e5] bg-[#ffffff] text-[#1a1c1c] text-sm focus:border-[#0891b2] focus:outline-none focus:ring-1 focus:ring-[#0891b2]"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="password" className="block text-[11px] font-bold tracking-wider text-[#4a4a4a] uppercase">
                    Password *
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#5f5e5e]" />
                    <input
                      id="password" autoComplete="current-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="block w-full h-12 pl-10 pr-11 border border-[#e5e5e5] bg-[#ffffff] text-[#1a1c1c] font-mono text-sm focus:border-[#0891b2] focus:outline-none focus:ring-1 focus:ring-[#0891b2]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5f5e5e] hover:text-[#0891b2] p-1 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </>
            ) : (
              /* Fields for Cash Collector / Senior Cash Officer (Phone + password) */
              <>
                <div className="space-y-1.5">
                  <label htmlFor="phone-terminal" className="block text-[11px] font-bold tracking-wider text-[#4a4a4a] uppercase">
                    Phone Number, Terminal ID, or Email *
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#5f5e5e]" />
                    <input
                      id="phone-terminal"
                      type="text"
                      required
                      value={phoneOrTerminal}
                      onChange={(e) => setPhoneOrTerminal(e.target.value)}
                      placeholder="e.g. +237 6XX XX XX XX, TRM-3364, or email"
                      className="block w-full h-12 pl-10 pr-3.5 border border-[#e5e5e5] bg-[#ffffff] text-[#1a1c1c] text-sm focus:border-[#0891b2] focus:outline-none focus:ring-1 focus:ring-[#0891b2]"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="pin-code" className="block text-[11px] font-bold tracking-wider text-[#4a4a4a] uppercase">
                    Account password *
                  </label>
                  <div className="relative">
                    <Key className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#5f5e5e]" />
                    <input
                      id="pin-code"
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={pinCode}
                      onChange={(e) => setPinCode(e.target.value)}
                      placeholder="Enter account password or password"
                      className="block w-full h-12 pl-10 pr-11 border border-[#e5e5e5] bg-[#ffffff] text-[#1a1c1c] font-mono text-sm focus:border-[#0891b2] focus:outline-none focus:ring-1 focus:ring-[#0891b2]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5f5e5e] hover:text-[#0891b2] p-1 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </>
            )}
            </>
            )}

            {(loginRole || otpMode) && <button
              type="submit"
              disabled={isLoading}
              className="w-full h-12 bg-[#0891b2] hover:bg-[#0e7490] active:scale-[0.99] text-white font-bold text-xs uppercase tracking-widest transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 mt-4"
            >
              {isLoading ? (
                <span>Authenticating...</span>
              ) : (
                <span>{passwordResetMode ? (otpSent ? 'Reset Cash Password' : 'Send Reset Code') : otpMode ? (otpSent ? 'Verify Code and Sign In' : 'Send One-Time Code') : 'Sign In to Terminal'}</span>
              )}
            </button>}
          </form>
          {!passwordResetMode && <button type="button" disabled={isLoading} onClick={() => { setOtpMode(!otpMode); setPasswordResetMode(false); setNewPassword(''); setOtpSent(false); setOtpCode(''); setErrorMsg(null); setOtpNotice(null); if (!otpMode) setOtpEmail(usesEmail ? email : phoneOrTerminal.includes('@') ? phoneOrTerminal : ''); }} className="w-full text-xs font-bold text-[#087f98] hover:underline">
            {otpMode ? 'Back to sign-in' : 'Sign in with a one-time email code'}
          </button>}
          {!otpMode && !passwordResetMode && loginRole === 'CEO' && <button type="button" disabled={isLoading} onClick={() => { setPasswordResetMode(true); setOtpSent(false); setOtpCode(''); setErrorMsg(null); setOtpNotice(null); setOtpEmail(email); }} className="w-full text-xs font-bold text-[#087f98] hover:underline">Forgot password?</button>}
          {passwordResetMode && <button type="button" disabled={isLoading} onClick={() => { setPasswordResetMode(false); setOtpSent(false); setOtpCode(''); setErrorMsg(null); setOtpNotice(null); }} className="w-full text-xs font-bold text-[#087f98] hover:underline">Back to password sign-in</button>}

          {/* Footer Guarantee */}
          <div className="pt-4 border-t border-[#e5e5e5] flex items-center justify-center gap-2 text-[#5f5e5e] text-[11px]">
            <ShieldCheck className="w-4 h-4 text-[#0891b2]" />
            <span>256-Bit Encrypted Terminal Connection</span>
          </div>
        </div>
      </main>
    </div>
  );
};  
