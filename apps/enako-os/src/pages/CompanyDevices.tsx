import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { CheckCircle2, LoaderCircle, Plus } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { apiRequest } from '../lib/api/core';
import { useAuth } from '../lib/auth';
import { DeviceFields, PrivateDetails, type Equipment, type Category } from './DeviceDetails';
import './CompanyDevices.css';

type Person = { id: string; fullName: string; email?: string; status?: string };
type Device = {
  id: string; number: number; kind: string; brand?: string | null; model: string; serial: string | null; location: string;
  holder: Person | null; status: string; revision: number;
};
type Profile = Device & Equipment & { events: { id: number; actor: Person; createdAt: string; summary: string }[] };
type Register = { devices: Device[]; staff: Person[]; equipmentTypes?: Category[] };
const tag = (device: Device) => 'ENK-DEV-' + String(device.number).padStart(6, '0');
const primary = 'rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 hover:bg-teal-800';
const panel = 'rounded-2xl border border-slate-200 bg-white p-5 space-y-4';
const input = 'mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900';

function Label({ device }: { device: Device }) {
  return <div className="device-tag">
    <QRCodeSVG value={'https://backend-iw61.onrender.com/api/v1/public/devices/' + device.id} marginSize={4} level="M" size={180} />
    <div><b>ENAKO</b><strong>{tag(device)}</strong><span>{device.kind}</span>Do not remove</div>
  </div>;
}

function Labels({ devices }: { devices: Device[] }) {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(false);
    window.addEventListener('afterprint', done);
    const frame = requestAnimationFrame(() => window.print());
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('afterprint', done);
    };
  }, [printing]);
  return <>
    <button type="button" className={primary} disabled={!devices.length} onClick={() => setPrinting(true)}>
      Print {devices.length === 1 ? 'label' : devices.length + ' labels'} / PDF
    </button>
    {printing && createPortal(<div className="device-print">
      {devices.map(device => <Label key={device.id} device={device} />)}
    </div>, document.body)}
  </>;
}

export default function CompanyDevices({ creating = false }: { creating?: boolean }) {
  const { id } = useParams();
  return <DeviceView key={creating ? 'new' : id || 'list'} id={id} creating={creating} />;
}

function DeviceView({ id, creating }: { id?: string; creating: boolean }) {
  const canManage = useAuth().user?.role === 'CTO';
  const navigate = useNavigate();
  const location = useLocation();
  const registered = !!id && location.state?.registered === id;
  const [step, setStep] = useState(0);
  const heading = React.useRef<HTMLHeadingElement>(null);
  function selectStep(index: number) {
    setStep(index);
    requestAnimationFrame(() => document.querySelector('[data-step="' + index + '"]')?.scrollIntoView({ block: 'start' }));
  }
  const [register, setRegister] = useState<Register>();
  const [device, setDevice] = useState<Profile>();
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    heading.current?.focus();
    heading.current?.scrollIntoView({ block: 'start' });
    Promise.all([registered ? { devices: [], staff: [] } : apiRequest<Register>('/devices'), id ? apiRequest<Profile>('/devices/' + encodeURIComponent(id)) : undefined])
      .then(([list, profile]) => {
        if (!active) return;
        setRegister(list);
        setDevice(profile);
      }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [id, registered]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (creating) {
      const invalid = event.currentTarget.querySelector<HTMLInputElement>('input:invalid, select:invalid, textarea:invalid');
      if (invalid) {
        selectStep(Number(invalid.closest('section')?.dataset.step));
        requestAnimationFrame(() => invalid.reportValidity());
        return;
      }
    }
    const values = new FormData(event.currentTarget);
    const specifications: Record<string, string> = {};
    for (const [key, value] of Array.from(values.entries())) {
      if (key.startsWith('spec.') && typeof value === 'string') {
        specifications[key.slice(5)] = value;
        values.delete(key);
      }
      if (value instanceof File && !value.name) values.delete(key);
      if (value instanceof File && value.size > 10 * 1024 * 1024) {
        if (creating) selectStep(5);
        setError('Each attachment must be 10 MB or smaller.');
        return;
      }
    }
    if (register?.equipmentTypes) values.set('specifications', JSON.stringify(specifications));
    if (device) values.set('revision', String(device.revision));
    setBusy(true);
    setError('');
    try {
      const saved = await apiRequest<Profile>(device ? '/devices/' + device.id : '/devices', {
        method: device ? 'PATCH' : 'POST',
        body: values,
      }, 'json', 90000);
      if (device) setDevice(saved);
      else navigate('/app/devices/' + saved.id, { replace: true, state: { registered: saved.id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to save device');
    } finally { setBusy(false); }
  }

  const visible = register?.devices.filter(d =>
    [tag(d), d.kind, d.brand, d.model, d.serial, d.location, d.holder?.fullName, d.status]
      .join(' ').toLowerCase().includes(search.trim().toLowerCase())) || [];
  return <div className="space-y-5 text-slate-900">
    {(id || creating) && !busy && <Link className="text-sm font-semibold text-teal-700" to="/app/devices">← Company Devices</Link>}
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 ref={heading} tabIndex={-1} className="scroll-mt-28 text-2xl font-bold outline-none">{creating ? 'Add new device' : device ? tag(device) : id ? 'Device details' : 'Company Devices'}</h1>
      {canManage && !creating && !id && <Link className={primary + ' inline-flex items-center gap-2'} to="/app/devices/new"><Plus size={18} />Add new device</Link>}
    </header>
    {registered && <div role="status" className="flex items-center gap-3 rounded-xl border border-teal-200 bg-teal-50 p-4 font-semibold text-teal-900">
      <CheckCircle2 size={22} />Device registered successfully
    </div>}
    {error && (!creating || !register) && <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-800">{error} <button className="underline" onClick={() => window.location.reload()}>Reload</button></p>}
    {!register && !error && <p>Loading equipment…</p>}
    {register && creating && canManage && <form onSubmit={save} noValidate aria-busy={busy} className="space-y-4 text-sm">
      <p className="text-slate-600">Fields marked * are required. You can reopen any section before registering.</p>
      <fieldset disabled={busy} className="min-w-0 space-y-3">
        <DeviceFields staff={register.staff} categories={register.equipmentTypes} active={step} select={selectStep} />
      </fieldset>
      {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-800">{error}</p>}
      <div className="flex items-center justify-end gap-5">
        {!busy && <Link to="/app/devices" className="font-semibold text-slate-600">Cancel</Link>}
        <button type="submit" className={primary + ' inline-flex items-center gap-2'} disabled={busy}>
          {busy && <LoaderCircle className="animate-spin" size={18} aria-hidden="true" />}
          <span aria-live="polite">{busy ? 'Registering device…' : 'Register and generate QR'}</span>
        </button>
      </div>
    </form>}
    {register && !id && !creating && <>
      <section className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">Equipment register · {visible.length} of {register.devices.length}</h2>
          <Labels devices={visible} />
        </div>
        <input className={input} type="search" aria-label="Search equipment" placeholder="Search number, serial, employee, status or location" value={search} onChange={e => setSearch(e.target.value)} />
        {!visible.length && <p className="text-sm text-slate-500">{register.devices.length ? 'No matching devices.' : 'No devices registered yet.'}</p>}
        {visible.map(d => <Link key={d.id} to={'/app/devices/' + d.id} className="grid gap-2 border-t border-slate-100 py-3 text-sm hover:bg-slate-50 sm:grid-cols-3">
          <div><strong className="text-teal-800">{tag(d)}</strong><p>{d.kind} · {d.brand} {d.model}</p></div>
          <div>{d.serial || 'No manufacturer serial'}<p className="text-slate-500">{d.location}</p></div>
          <div><strong>{d.status}</strong><p>{d.holder?.fullName}</p></div>
        </Link>)}
      </section>
    </>}
    {register && device && <div className="grid gap-5 xl:grid-cols-2">
      <section className={panel + (registered ? ' xl:col-span-2' : '')}>
        <h2 className="text-lg font-semibold">{device.kind} · {device.brand} {device.model}</h2>
        <p>{device.serial ? 'Serial ' + device.serial : 'No manufacturer serial'} · {device.location}</p>
        <p><strong>{device.status}</strong> {device.holder && ' · ' + device.holder.fullName + ' (' + device.holder.status + ')'}</p>
        {device.events.length > 0 && <p className="text-sm text-slate-600">Registered by {device.events[device.events.length - 1].actor.fullName} · {new Date(device.events[device.events.length - 1].createdAt).toLocaleString()}</p>}
        <PrivateDetails device={device} />
        <Label device={device} />
        <Labels devices={[device]} />
        <p className="text-sm text-slate-500">Print at 100% on A4. Anyone can scan to contact ENAKO. Full details require CEO or CTO sign-in.</p>
      </section>
      {!registered && canManage && device.status !== 'Retired' && <details key={device.revision} className={panel + ' self-start'}>
        <summary className="cursor-pointer font-semibold text-teal-800">Edit details, assignment or status</summary>
        <form onSubmit={save} className="space-y-5 text-sm">
          <DeviceFields device={device} staff={register.staff} categories={register.equipmentTypes} />
          <button disabled={busy} className={primary}>{busy ? 'Saving…' : 'Save update'}</button>
        </form>
      </details>}
      <section className={panel + ' xl:col-span-2'}>
        <h2 className="font-semibold">Device history</h2>
        {device.events.map(e => <div key={e.id} className="border-t border-slate-100 pt-3 text-sm break-words">
          <p>{e.summary}</p><span className="text-slate-500">{e.actor.fullName} · {new Date(e.createdAt).toLocaleString()}</span>
        </div>)}
      </section>
      {registered && <div className="flex justify-end xl:col-span-2"><Link replace to="/app/devices" className={primary}>Back to Company Devices</Link></div>}
    </div>}
  </div>;
}
