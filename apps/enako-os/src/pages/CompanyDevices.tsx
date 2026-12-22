import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { apiRequest } from '../lib/api/core';
import { useAuth } from '../lib/auth';
import './CompanyDevices.css';

type Person = { id: string; fullName: string; email?: string; status?: string };
type Device = {
  id: string; number: number; kind: string; model: string; serial: string; location: string;
  holder: Person | null; status: string; revision: number;
};
type Profile = Device & { events: { id: number; actor: Person; createdAt: string; summary: string }[] };
type Register = { devices: Device[]; staff: Person[] };
const tag = (device: Device) => 'ENK-DEV-' + String(device.number).padStart(6, '0');
const statuses = ['Available', 'Assigned', 'Maintenance', 'Lost', 'Stolen', 'Retired'];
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

export default function CompanyDevices() {
  const { id } = useParams();
  return <DeviceView key={id || 'list'} id={id} />;
}

function DeviceView({ id }: { id?: string }) {
  const canManage = useAuth().user?.role === 'CTO';
  const navigate = useNavigate();
  const [register, setRegister] = useState<Register>();
  const [device, setDevice] = useState<Profile>();
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    Promise.all([apiRequest<Register>('/devices'), id ? apiRequest<Profile>('/devices/' + encodeURIComponent(id)) : undefined])
      .then(([list, profile]) => {
        if (!active) return;
        setRegister(list);
        setDevice(profile);
        setStatus(profile?.status || '');
      }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [id]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try {
      const saved = await apiRequest<Profile>(device ? '/devices/' + device.id : '/devices', {
        method: device ? 'PATCH' : 'POST',
        body: JSON.stringify({ ...values, revision: device?.revision }),
      });
      if (device) {
        setDevice(saved);
        setStatus(saved.status);
      } else navigate('/app/devices/' + saved.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to save device');
    } finally { setBusy(false); }
  }

  const visible = register?.devices.filter(d =>
    [tag(d), d.kind, d.model, d.serial, d.location, d.holder?.fullName, d.status]
      .join(' ').toLowerCase().includes(search.trim().toLowerCase())) || [];
  return <div className="space-y-5 text-slate-900">
    {id && <Link className="text-sm font-semibold text-teal-700" to="/app/devices">← Company Devices</Link>}
    <h1 className="text-2xl font-bold">{device ? tag(device) : 'Company Devices'}</h1>
    {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-800">{error} <button className="underline" onClick={() => window.location.reload()}>Reload</button></p>}
    {!register && !error && <p>Loading equipment…</p>}
    {register && !id && <>
      {canManage && <details className={panel}>
        <summary className="cursor-pointer font-semibold text-teal-800">Register a device</summary>
        <form onSubmit={save} className="grid gap-4 text-sm sm:grid-cols-2">
          {([
            ['kind', 'Equipment type', 'Laptop', 60], ['model', 'Make and model', 'Dell Latitude 5450', 120],
            ['serial', 'Manufacturer serial number', 'Serial on the device', 100], ['location', 'Location', 'Office or storage room', 120],
          ] as const).map(([name, title, hint, limit]) => <label key={name}>{title}
            <input required name={name} className={input} maxLength={limit} placeholder={hint} />
          </label>)}
          <button className={primary} disabled={busy}>{busy ? 'Registering…' : 'Register and generate QR'}</button>
        </form>
      </details>}
      <section className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">Equipment register · {visible.length} of {register.devices.length}</h2>
          <Labels devices={visible} />
        </div>
        <input className={input} type="search" aria-label="Search equipment" placeholder="Search number, serial, employee, status or location" value={search} onChange={e => setSearch(e.target.value)} />
        {!visible.length && <p className="text-sm text-slate-500">{register.devices.length ? 'No matching devices.' : 'No devices registered yet.'}</p>}
        {visible.map(d => <Link key={d.id} to={'/app/devices/' + d.id} className="grid gap-2 border-t border-slate-100 py-3 text-sm hover:bg-slate-50 sm:grid-cols-3">
          <div><strong className="text-teal-800">{tag(d)}</strong><p>{d.kind} · {d.model}</p></div>
          <div>{d.serial}<p className="text-slate-500">{d.location}</p></div>
          <div><strong>{d.status}</strong><p>{d.holder?.fullName}</p></div>
        </Link>)}
      </section>
    </>}
    {register && device && <div className="grid gap-5 xl:grid-cols-2">
      <section className={panel}>
        <h2 className="text-lg font-semibold">{device.kind} · {device.model}</h2>
        <p>Serial {device.serial} · {device.location}</p>
        <p><strong>{device.status}</strong> {device.holder && ' · ' + device.holder.fullName + ' (' + device.holder.status + ')'}</p>
        <Label device={device} />
        <Labels devices={[device]} />
        <p className="text-sm text-slate-500">Print at 100% on A4. Anyone can scan to contact ENAKO. Full details require CEO or CTO sign-in.</p>
      </section>
      {canManage && device.status !== 'Retired' && <form key={device.revision} onSubmit={save} className={panel + ' text-sm'}>
        <h2 className="font-semibold">Update custody or condition</h2>
        <label className="block">Status<select className={input} name="status" value={status} onChange={e => setStatus(e.target.value)}>
          {statuses.map(s => <option key={s} disabled={s === 'Assigned' && !['Available', 'Assigned'].includes(device.status)}>{s}</option>)}
        </select></label>
        {status === 'Assigned' && <label className="block">Employee<select className={input} required name="holderId" defaultValue={device.holder?.id || ''}>
          <option value="">Select employee</option>
          {register.staff.map(u => <option key={u.id} value={u.id}>{u.fullName} · {u.email}</option>)}
        </select></label>}
        <label className="block">Location<input className={input} required name="location" maxLength={120} defaultValue={device.location} /></label>
        <label className="block">Reason or handover reference<input name="note" required maxLength={300} className={input} /></label>
        {device.holder && ['Available', 'Maintenance', 'Retired'].includes(status) && <p>This ends the current assignment.</p>}
        {status === 'Retired' && <p className="text-red-700">Retirement permanently archives this device.</p>}
        <button disabled={busy} className={primary}>{busy ? 'Saving…' : 'Save update'}</button>
      </form>}
      <section className={panel + ' xl:col-span-2'}>
        <h2 className="font-semibold">Device history</h2>
        {device.events.map(e => <div key={e.id} className="border-t border-slate-100 pt-3 text-sm break-words">
          <p>{e.summary}</p><span className="text-slate-500">{e.actor.fullName} · {new Date(e.createdAt).toLocaleString()}</span>
        </div>)}
      </section>
    </div>}
  </div>;
}
