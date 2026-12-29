import React, { useEffect, useState } from 'react';
import { FolderKey, Lock, ShieldCheck } from 'lucide-react';
import { ApiError, apiRequest } from '../lib/api/core';
import { useAuth } from '../lib/auth';

import { useSecretsSession, type Access } from '../lib/SecretsSession';

type Account = { name: string; email?: string; phone?: string; verification: 'none' | 'email' | 'sms' | 'authenticator' | 'other' };
const types = ['API key', 'Password', 'Environment variable', 'Database URL', 'Access token', 'Client ID', 'Client secret'];
type Group = { id: string; name: string; version: number };
type Entry = { account?: Account; key: string; type: string; value: string; explanation: string; instructions: string };
type OpenGroup = Group & { entries: Entry[] };
const button = 'rounded-xl bg-teal-700 px-4 py-2.5 font-semibold text-white hover:bg-teal-800 disabled:opacity-50';
const secondary = 'rounded-xl border border-slate-300 px-3 py-2 font-semibold hover:bg-slate-100 disabled:opacity-50';
const field = 'mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2.5 font-normal text-slate-900 focus:outline-teal-600';
const card = 'space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm';
const errorText = (e: unknown) => e instanceof Error ? e.message : 'Please try again.';

export default function Secrets() {
  const { user } = useAuth();
  const { access, setAccess } = useSecretsSession();
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now);
  const [retry, setRetry] = useState(0);
  const remaining = access ? Math.ceil((Date.parse(access.expiresAt) - now) / 1000) : 0;

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = window.setInterval(tick, 1000);
    window.addEventListener('focus', tick);
    window.addEventListener('pageshow', tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', tick);
      window.removeEventListener('pageshow', tick);
    };
  }, []);


  function lock() {
    setAccess(undefined);
    setError('');
    void apiRequest('/secrets/lock', { method: 'POST' }).catch(() => {
      setError('Closed locally. Server lock could not be confirmed. Sign out to end the session.');
    });
  }

  async function authenticate(code?: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (code) {
        const result = await apiRequest<Access>('/secrets/verify', { method: 'POST', body: JSON.stringify({ code }) });
        setNow(Date.now());
        setAccess(result);
        setSent(false);
      } else {
        await apiRequest('/secrets/request-code', { method: 'POST' });
        setSent(true);
        setRetry(Date.now() + 60000);
      }
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }

  return <main className="space-y-5 text-sm text-slate-900" data-sentry-block>
    <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-slate-900 p-5 text-white">
      <div className="flex items-center gap-3"><FolderKey size={30} />
        <div><h1 className="text-2xl font-bold">Secrets</h1><p className="text-slate-300">Private credential groups</p></div>
      </div>
      {access && remaining > 0 && <div className="flex items-center gap-4">
        <span className="text-sm text-teal-100">Unlocked during this active OS session</span>
        <button className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 font-semibold text-slate-900" onClick={lock}><Lock size={16} />Lock now</button>
      </div>}
    </header>
    {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-800">{error}</p>}
    {access && remaining > 0 ? <Groups access={access} lock={lock} /> :
      <section className={card + ' mx-auto max-w-md'}>
        <ShieldCheck className="text-teal-700" size={32} />
        <h2 className="text-xl font-semibold">Verify your email</h2>
        <p className="text-slate-600">{sent ? 'We sent a six-digit code to ' : 'Send a one-time code to '}<strong>{user?.email}</strong>. The code expires in five minutes.</p>
        {sent && <form className="space-y-3" onSubmit={e => {
          e.preventDefault();
          void authenticate(String(new FormData(e.currentTarget).get('code')));
          e.currentTarget.reset();
        }}>
          <label>Verification code<input name="code" className={field + ' text-center text-xl tracking-widest'} required autoComplete="one-time-code" inputMode="numeric" maxLength={6} pattern="[0-9]{6}" /></label>
          <button className={button + ' w-full'} disabled={busy}>Unlock Secrets</button>
        </form>}
        <button className={(sent ? secondary : button) + ' w-full'} disabled={busy || now < retry} onClick={() => authenticate()}>
          {now < retry ? 'Request again in ' + Math.ceil((retry - now) / 1000) + 's' : sent ? 'Resend code' : 'Email me a code'}
        </button>
      </section>}
  </main>;
}

function Groups({ access, lock }: { access: Access; lock: () => void }) {
  const [groups, setGroups] = useState<Group[]>([]);
  const [current, setCurrent] = useState<OpenGroup>();
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [name, setName] = useState('');
  const [visible, setVisible] = useState(-1);

  function request<T>(path = '', method = 'GET', data?: unknown) {
    return apiRequest<T>('/secrets/groups' + path, {
      method, headers: { 'x-vault-token': access.token }, body: JSON.stringify(data),
    });
  }
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setNotice('');
    setError('');
    setVisible(-1);
    try { await action(); }
    catch (e) {
      if (e instanceof ApiError && e.status === 403) lock();
      else setError(errorText(e));
    } finally { setBusy(false); }
  }
  useEffect(() => {
    void run(async () => setGroups(await request<Group[]>()));
    const hide = () => setVisible(-1);
    window.addEventListener('blur', hide);
    return () => window.removeEventListener('blur', hide);
  }, []);
  const discard = () => !dirty || window.confirm('Discard unsaved changes?');
  function change(entries: Entry[]) {
    if (current) setCurrent({ ...current, entries });
    setDirty(true);
    setNotice('');
  }

  return <>
    {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">{error}</p>}
    {notice && <p role="status" className="rounded-xl bg-teal-50 p-3 text-teal-800">{notice}</p>}
    <div className="grid items-start gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
      <aside className={card}>
        <h2 className="text-lg font-semibold">Groups</h2>
        <form className="space-y-3" onSubmit={e => {
          e.preventDefault();
          if (!discard()) return;
          void run(async () => {
            const group = await request<Group>('', 'POST', { name });
            setGroups([...groups, group]);
            setCurrent({ ...group, entries: [] });
            setName('');
            setDirty(false);
          });
        }}>
          <label>Group name<input className={field} value={name} autoComplete="off" disabled={busy} onChange={e => setName(e.target.value)} required maxLength={100} /></label>
          <p className="text-xs text-slate-500">Use a label only. Group names are stored in plain text.</p>
          <button className={button + ' w-full'} disabled={busy || !name.trim()}>Create group</button>
        </form>
        <div className="space-y-1">{groups.map(g => <button key={g.id} disabled={busy} className={'block w-full break-words rounded-xl p-3 text-left ' + (current?.id === g.id ? 'bg-teal-50 font-semibold text-teal-800' : 'hover:bg-slate-100')}
          onClick={() => discard() && run(async () => {
            setCurrent(await request<OpenGroup>('/' + g.id));
            setDirty(false);
          })}>{g.name}</button>)}</div>
      </aside>
      {!current ? <section className={card}>
        <h2 className="text-lg font-semibold">{busy ? 'Loading…' : groups.length ? 'Select a group' : 'Create your first group'}</h2>
        <p>Organize credentials by provider, application or environment. Save changes before Secrets locks.</p>
      </section> : <form key={current.id} className={card} autoComplete="off" onSubmit={e => {
        e.preventDefault();
        void run(async () => {
          if (!access.accountFields && current.entries.some(row => row.account)) {
            throw new Error('Account fields require the updated server. Lock and verify again after the update.');
          }
          const { version } = await request<{ version: number }>('/' + current.id, 'PUT', { version: current.version, entries: current.entries });
          setCurrent({ ...current, version });
          setDirty(false);
          setNotice('Credentials saved and encrypted.');
        });
      }}>
        <h2 className="break-words text-xl font-semibold">{current.name}</h2>
        <p className="text-slate-600">Locks after 15 minutes of inactivity or when you sign out. Save before leaving this page.</p>
        <fieldset disabled={busy} className="min-w-0 space-y-5">
          {current.entries.map((row, i) => {
            const update = (patch: Partial<Entry>) => change(current.entries.map((item, index) => index === i ? { ...item, ...patch } : item));
            const account = row.type === 'Password' ? row.account ?? { name: row.key, verification: 'none' as const } : undefined;
            function updateAccount(patch: Partial<Account>) {
              if (!account) return;
              update({ account: { ...account, ...patch }, key: row.key || 'ACCOUNT_' + crypto.randomUUID() });
            }
            const changeType = (type: string) => {
              if (row.account && type !== 'Password' && !window.confirm('Changing type removes account details. Keep the password as the new value?')) return;
              setVisible(-1);
              update({ type, account: undefined, key: row.account && row.key.startsWith('ACCOUNT_') ? '' : row.key });
            };
            return <section key={i} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="grid gap-3 md:grid-cols-2">
                <label>Credential type
                  <select className={field} value={types.includes(row.type) ? row.type : 'custom'} onChange={e => changeType(e.target.value === 'custom' ? '' : e.target.value)}>
                    {types.map(t => <option key={t} value={t}>{t === 'Password' ? 'Account password' : t}</option>)}
                    <option value="custom">Custom type</option>
                  </select>
                </label>
                {account ? <label>Account name
                  <input required autoComplete="off" className={field} maxLength={200} value={account.name} placeholder="e.g. Company email" onChange={e => updateAccount({ name: e.target.value })} />
                </label> : <label>{row.type === 'Environment variable' ? 'Variable name' : 'Key name'}
                  <input required className={field + ' font-mono'} maxLength={128} pattern="[A-Za-z_][A-Za-z0-9_.\-]*" value={row.key} onChange={e => update({ key: e.target.value })} />
                </label>}
                {!types.includes(row.type) && <label>Custom type<input required className={field} maxLength={80} value={row.type} onChange={e => update({ type: e.target.value })} /></label>}
                {account && <>
                  <label>Email address<input type="email" autoComplete="off" className={field} maxLength={254} value={account.email || ''} onChange={e => updateAccount({ email: e.target.value || undefined })} /></label>
                  <label>Phone number (optional)<input type="tel" autoComplete="off" className={field} maxLength={40} value={account.phone || ''} onChange={e => updateAccount({ phone: e.target.value || undefined })} /></label>
                </>}
              </div>
              <label className="block">{account ? 'Password' : row.type === 'API key' ? 'API key value' : row.type === 'Environment variable' ? 'Variable value' : 'Value'}
                <span className="flex items-center gap-2">
                  <input required type={visible === i ? 'text' : 'password'} autoComplete="new-password" spellCheck={false} className={field + ' min-w-0 font-mono'} maxLength={16384} value={row.value} onChange={e => update({ value: e.target.value })} />
                  <button type="button" className={secondary} onClick={() => setVisible(visible === i ? -1 : i)}>{visible === i ? 'Hide' : 'Show'}</button>
                </span>
              </label>
              {account && <label className="block">Two-step verification
                <select className={field} value={account.verification} onChange={e => updateAccount({ verification: e.target.value as Account['verification'] })}>
                  <option value="none">None</option>
                  <option value="email">Email code (OTP)</option>
                  <option value="sms">SMS code (OTP)</option>
                  <option value="authenticator">Authenticator app</option>
                  <option value="other">Other method</option>
                </select>
              </label>}
              {(!account || row.explanation) && <label className="block">Explanation<textarea className={field} maxLength={2000} value={row.explanation} onChange={e => update({ explanation: e.target.value })} /></label>}
              <label className="block">{account ? 'Sign-in and verification instructions' : 'Provider setup instructions'}<textarea placeholder={account ? 'Describe where to get the code or which authenticator app to use. Do not enter a temporary code.' : undefined} className={field} maxLength={4000} value={row.instructions} onChange={e => update({ instructions: e.target.value })} /></label>
              <button type="button" className="font-semibold text-red-700" onClick={() => {
                setVisible(-1);
                change(current.entries.filter((_, index) => index !== i));
              }}>Remove credential</button>
            </section>;
          })}

          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={secondary} disabled={current.entries.length >= 100} onClick={() => change([...current.entries, { key: '', type: 'API key', value: '', explanation: '', instructions: '' }])}>+ Add credential</button>
            <button className={button} disabled={!dirty}>Save changes</button>
            <button type="button" className="ml-auto text-red-700" onClick={() => {
              if (window.confirm('Permanently delete this group and all its credentials?')) void run(async () => {
                await request('/' + current.id, 'DELETE', { version: current.version });
                setGroups(groups.filter(g => g.id !== current.id));
                setCurrent(undefined);
                setDirty(false);
              });
            }}>Delete group</button>
          </div>
        </fieldset>
      </form>}
    </div>
  </>;
}
