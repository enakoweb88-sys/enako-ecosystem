import React, { useState } from 'react';
import { ChevronDown, ArrowRight } from 'lucide-react';
import { apiRequest } from '../lib/api/core';
import { EquipmentPicker } from './EquipmentPicker';

const labels = {
  brand: 'Manufacturer / brand',
  colour: 'Colour',
  condition: 'Physical condition',
  processor: 'Processor',
  ram: 'RAM',
  storage: 'Storage capacity',
  os: 'Operating system',
  osVersion: 'OS version',
  hostname: 'Hostname',
  macAddress: 'MAC address',
  ipAddress: 'IP address',
  imei: 'IMEI',
  printTechnology: 'Print technology',
  ports: 'Network ports',
  department: 'Department',
  purchaseDate: 'Purchase date',
  priceFcfa: 'Purchase price (FCFA)',
  supplier: 'Supplier',
  warrantyExpiry: 'Warranty expiry',
  assignedOn: 'Assignment date',
  returnDue: 'Expected return date',
  antivirus: 'Antivirus installed',
  encryption: 'Disk encryption',
  firewall: 'Firewall',
  inspectedOn: 'Last security inspection',
  nextInspection: 'Next inspection',
  observations: 'Security observations',
};
const fields: Record<string, (keyof typeof labels)[]> = {
  Identity: ["brand","colour","condition"],
  Technical: ["processor","ram","storage","os","osVersion","hostname","macAddress","ipAddress","imei","printTechnology","ports"],
  Acquisition: ["purchaseDate","priceFcfa","supplier","warrantyExpiry"],
  Assignment: ["department","assignedOn","returnDue"],
  Security: ["antivirus","encryption","firewall","inspectedOn","nextInspection","observations"],
};
const choices: Record<string, string[]> = {
  condition: ["New","Good","Fair","Damaged"],
  antivirus: ["Yes","No","Not applicable"],
  encryption: ["Enabled","Disabled","Not applicable"],
  firewall: ["Enabled","Disabled","Not applicable"],
};
const dates = new Set(["purchaseDate","warrantyExpiry","assignedOn","returnDue","inspectedOn","nextInspection"]);
const types = ['Laptop', 'Desktop', 'Phone', 'Smartphone', 'Tablet', 'Printer', 'Router', 'Switch', 'Monitor', 'Projector', 'Camera', 'Server', 'Scanner', 'UPS', 'Keyboard', 'Mouse'].map(name => ({ name, aliases: [] as string[] }));
type Question = { key: string; label: string; type: 'text' | 'number' | 'date' | 'select'; options?: string[] };
export type Category = { name: string; aliases: string[]; specs: Question[]; checks: Question[] };
const fileLabels = { photo: 'Device photograph', receipt: 'Purchase receipt', handover: 'Handover document' };
const input = 'mt-1 block w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900';
type Person = { id: string; fullName: string; email?: string; status?: string };
type Attachment = { id: string; fileName: string; scope: string; createdAt: string };
export type Equipment = Partial<Record<keyof typeof labels, string | null>> & {
  kind: string; model: string; serial: string | null; location: string; status: string;
  category?: Category; specifications?: Record<string, string>;
  holder: Person | null; attachments: Attachment[];
};

function relevant(kind: string, name: keyof typeof labels) {
  const mobile = /phone|tablet|mobile/i.test(kind);
  const computer = /laptop|desktop|computer|server|workstation|notebook|macbook/i.test(kind);
  const network = /router|switch|gateway|access point|firewall|modem/i.test(kind);
  const printer = /printer|scanner/i.test(kind);
  if (name === 'imei') return mobile;
  if (name === 'printTechnology') return printer;
  if (name === 'ports') return network;
  if (['hostname','ipAddress','macAddress'].includes(name)) return computer || mobile || network || printer || /camera/i.test(kind);
  if (['os','osVersion'].includes(name)) return computer || mobile || network;
  return computer || mobile;
}

const steps = ['Identity', 'Technical', 'Acquisition', 'Assignment', 'Security', 'Attachments'];
const titles = ['Identity', 'Technical specifications', 'Acquisition', 'Assignment', 'Security and inspections', 'Private attachments'];

function FormSection({ name, active, select, children }: {
  name: string; active?: number; select: (index: number) => void; children: React.ReactNode;
}) {
  const index = steps.indexOf(name);
  if (active === undefined) return <fieldset className="min-w-0 border-t border-slate-200 pt-4">
    <legend className="pr-3 font-semibold text-base">{titles[index]}</legend>{children}
  </fieldset>;
  const open = active === index;
  return <section data-step={index} className={'scroll-mt-24 rounded-2xl border bg-white ' + (open ? 'border-teal-600 shadow-sm' : 'border-slate-200')}>
    <h2><button type="button" aria-expanded={open} aria-controls={'fields-' + index}
      className="flex w-full items-center gap-3 px-4 py-4 text-left text-base font-semibold" onClick={() => select(index)}>
      <span className={'grid size-8 shrink-0 place-items-center rounded-full text-sm ' + (open ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-600')}>{index + 1}</span>
      {titles[index]}<ChevronDown size={18} className={'ml-auto transition-transform ' + (open ? 'rotate-180' : '')} />
    </button></h2>
    <div hidden={!open} id={'fields-' + index} className="px-4 pb-5 sm:px-6">
      {children}
      {index < steps.length - 1 && <div className="mt-5 flex justify-end">
        <button type="button" className="inline-flex items-center gap-2 font-semibold text-teal-800" onClick={event => {
          const invalid = event.currentTarget.closest('section')?.querySelector<HTMLInputElement>('input:invalid, select:invalid, textarea:invalid');
          if (invalid) invalid.reportValidity();
          else select(index + 1);
        }}>Next · {titles[index + 1]} <ArrowRight size={16} /></button>
      </div>}
    </div>
  </section>;
}

export function DeviceFields({ device, staff, categories = [], active, select = () => {} }: {
  device?: Equipment; staff: Person[]; categories?: Category[]; active?: number; select?: (index: number) => void;
}) {
  const [kind, setKind] = useState(device?.kind ?? '');
  const [all, setAll] = useState(false);
  const [status, setStatus] = useState(device?.status || 'Available');
  const [holder, setHolder] = useState(device?.holder?.id || '');
  const assigning = device ? status === 'Assigned' : !!holder;
  const category = categories.find(c => [c.name, ...c.aliases].some(v => v.toLowerCase() === kind.trim().toLowerCase()));
  const options = [...types, ...categories].sort((a, b) => a.name.localeCompare(b.name));
  const facility = !!category;
  const table = category?.name === 'Table';
  const questions = (items: Question[]) => items.map(q => {
    const props = { name: 'spec.' + q.key, className: input,
      defaultValue: device?.category?.name === category?.name ? device?.specifications?.[q.key] ?? '' : '' };
    return <label key={category?.name + q.key}>{q.label}
      {q.type === 'select' ? <select {...props}><option value="">Unknown</option>
        {q.options?.map(option => <option key={option}>{option}</option>)}</select> :
        <input {...props} type={q.type} maxLength={160} min={q.type === 'number' ? 0 : undefined}
          step={q.type === 'number' ? '0.001' : undefined} />}
    </label>;
  });
  return <>
    {Object.entries(fields).map(([section, names]) => <FormSection key={section} name={section} active={active} select={select}>
      <div className="grid gap-4 sm:grid-cols-2">
        {section === 'Identity' && <>
          <EquipmentPicker options={options} value={kind} change={setKind} />
          <label>{table ? 'Table name or description' : facility ? 'Model or description' : 'Model'} *<input name="model" required maxLength={120} defaultValue={device?.model} className={input} /></label>
          <label>Manufacturer serial number {facility ? '(optional)' : '*'}<input name="serial" required={!facility} maxLength={100} defaultValue={device?.serial ?? ''} className={input} /></label>
          {facility && <p className="self-end text-slate-600">ENAKO assigns an asset number even when there is no serial number.</p>}
        </>}
        {category && section === 'Technical' && questions(category.specs)}
        {category && section === 'Security' && questions(category.checks)}
        {!facility && section === 'Technical' && <label className="sm:col-span-2 text-slate-600">
          <input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} /> Show all specifications
        </label>}
        {section === 'Assignment' && <>
          <label>Office location *<input className={input} name="location" required maxLength={120} defaultValue={device?.location} /></label>
          {device && <label>Status<select className={input} name="status" value={status} onChange={e => setStatus(e.target.value)}>
            {['Available', 'Assigned', 'Maintenance', 'Lost', 'Stolen', 'Retired'].map(s =>
              <option key={s} disabled={s === 'Assigned' && !['Available', 'Assigned'].includes(device.status)}>{s}</option>)}
          </select></label>}
          {(!device || assigning) && <label>Assigned employee<select className={input} name="holderId" required={!!device} value={holder} onChange={e => setHolder(e.target.value)}>
            <option value="">{device ? 'Choose an employee' : 'Unassigned'}</option>
            {staff.map(u => <option key={u.id} value={u.id}>{u.fullName} · {u.email}</option>)}
          </select></label>}
          {device?.holder && ['Available','Maintenance','Retired'].includes(status) && <p>This ends the current assignment.</p>}
          {status === 'Retired' && <p className="text-red-700">Retirement permanently archives this device.</p>}
        </>}
        {names.map(name => {
          if (facility && (section === 'Technical' || ['antivirus','encryption','firewall'].includes(name))) return null;
          const assignment = name === 'assignedOn' || name === 'returnDue';
          if (assignment && !assigning) return null;
          const date = dates.has(name);
          const value = assignment && device?.holder?.id !== holder ? '' : device?.[name] || '';
          const props = { name, className: input, defaultValue: date ? value.slice(0, 10) : value };
          const hidden = section === 'Technical' && !all && !relevant(kind, name) && !value;
          return <label hidden={hidden} key={assignment ? name + holder : name} className={name === 'observations' ? 'sm:col-span-2' : ''}>{facility ? labels[name].replace('security inspection', 'inspection').replace('Security observations', 'Safety and maintenance notes') : labels[name]}
            {choices[name] ? <select {...props}><option value="">Unknown</option>{choices[name].map(v => <option key={v}>{v}</option>)}</select>
              : name === 'observations' ? <textarea {...props} rows={3} maxLength={2000} />
              : <input {...props} disabled={hidden} type={date ? 'date' : name === 'priceFcfa' ? 'number' : 'text'}
                  maxLength={name === 'imei' ? 15 : 120} pattern={name === 'imei' ? '[0-9]{15}' : undefined}
                  min={name === 'priceFcfa' ? 0 : undefined} max={name === 'priceFcfa' ? '999999999999999' : undefined} />}
          </label>;
        })}
      </div>
    </FormSection>)}
    <FormSection name="Attachments" active={active} select={select}>
    <div className="space-y-3">
      <p className="text-slate-600">Up to 10 MB each. Uploads are added to the device history.</p>
      {Object.entries(fileLabels).map(([key, title]) => <label key={key} className="block">{title}
        <input className={input} type="file" name={key} accept={'image/png,image/jpeg,image/webp' + (key === 'photo' ? '' : ',application/pdf')} />
      </label>)}
    </div>
    </FormSection>
    {device && <label className="block">Reason for update *<input required maxLength={300} name="note" className={input} /></label>}
  </>;
}

export function PrivateDetails({ device }: { device: Equipment }) {
  const [error, setError] = useState('');
  async function download(file: Attachment) {
    setError('');
    try {
      const blob = await apiRequest<Blob>('/files/private/' + file.id, {}, 'blob', 60000);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = file.fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    } catch (e) { setError(e instanceof Error ? e.message : 'Download failed'); }
  }
  return <div className="space-y-4 text-sm">
    {device.category && <section>
      <h3 className="font-semibold text-teal-800">{device.category.name} specifications and checks</h3>
      <dl>{[...device.category.specs, ...device.category.checks].map(q => device.specifications?.[q.key] &&
        <div key={q.key} className="grid grid-cols-2 gap-3 border-b border-slate-100 py-2">
          <dt className="text-slate-500">{q.label}</dt><dd className="break-words">{device.specifications[q.key]}</dd>
        </div>)}</dl>
    </section>}
    {Object.entries(fields).map(([section, names]) => {
      const present = names.filter(name => device[name] != null && device[name] !== '');
      return present.length > 0 && <section key={section}>
        <h3 className="font-semibold text-teal-800">{section}</h3>
        <dl>{present.map(name => {
          const value = String(device[name]);
          return <div key={name} className="grid grid-cols-2 gap-3 border-b border-slate-100 py-2">
            <dt className="text-slate-500">{labels[name]}</dt>
            <dd className="whitespace-pre-wrap break-words">{dates.has(name) ? value.slice(0, 10) : name === 'priceFcfa' ? Number(value).toLocaleString() : value}</dd>
          </div>;
        })}</dl>
      </section>;
    })}
    {device.attachments?.map(file => <button className="block break-all text-left text-teal-800 underline" key={file.id} onClick={() => download(file)}>
      {fileLabels[file.scope.slice(7) as keyof typeof fileLabels]} · {file.fileName} · {new Date(file.createdAt).toLocaleDateString()}
    </button>)}
    {error && <p role="alert">{error}</p>}
  </div>;
}
