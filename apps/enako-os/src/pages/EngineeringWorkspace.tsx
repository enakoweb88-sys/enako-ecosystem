import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api/core';

export const engineeringSections = {
  systems: { title: 'Systems & Deployments', item: 'system', statuses: ['Active', 'Maintenance', 'Retired'], details: 'Service notes and recovery instructions', date: 'Next maintenance', link: 'Hosting dashboard', reference: 'Render service ID or version reference' },
  incidents: { title: 'Incidents', item: 'incident', statuses: ['Open', 'Investigating', 'Monitoring', 'Resolved'], details: 'Impact, recovery steps and follow-up', date: 'Follow-up due', link: 'Incident reference', reference: 'Incident reference ID' },
  roadmap: { title: 'Engineering Roadmap', item: 'milestone', statuses: ['Planned', 'In progress', 'Blocked', 'Shipped'], details: 'Scope, blockers and release criteria', date: 'Target release', link: 'Project or ticket URL', reference: 'Release or milestone' },
  integrations: { title: 'Integrations', item: 'integration', statuses: ['Unverified', 'Operational', 'Degraded', 'Disconnected'], details: 'Purpose, dependencies and verification notes', date: 'Next review', link: 'Provider dashboard', reference: 'Account or project reference' },
} as const;

export type EngineeringSection = keyof typeof engineeringSections;
export type WorkspacePerson = { id: string; fullName: string; role?: { name: string } };
const button = 'rounded-lg border border-[var(--border-color)] px-3 py-2 text-sm hover:bg-[var(--bg-hover)] disabled:opacity-50';
const input = 'w-full rounded-lg border border-[var(--border-color)] bg-transparent px-3 py-2';
const panel = 'rounded-xl border border-[var(--border-color)] p-4';
export const workspaceStyles = { button, input, panel };
export const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'The request could not be completed.';

export function PersonPicker({ endpoint, selected, onPick }: {
  endpoint: string; selected?: WorkspacePerson | null; onPick: (person: WorkspacePerson | null) => void;
}) {
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<WorkspacePerson[]>([]);
  const [status, setStatus] = useState('');
  useEffect(() => {
    if (search.trim().length < 2) { setResults([]); setStatus(''); return; }
    let active = true;
    setResults([]);
    setStatus('Searching…');
    const timer = window.setTimeout(() => {
      apiRequest<WorkspacePerson[]>(endpoint + '?q=' + encodeURIComponent(search.trim()))
        .then(people => { if (active) { setResults(people); setStatus(people.length ? '' : 'No active employees found.'); } })
        .catch(error => { if (active) setStatus(errorMessage(error)); });
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [endpoint, search]);
  return <div className="space-y-2">
    {selected ? <div className="flex items-center gap-3"><span>{selected.fullName}</span><button type="button" className={button} onClick={() => onPick(null)}>Clear selection</button></div> :
      <label className="block">Find an employee<input className={input} value={search} onChange={event => setSearch(event.target.value)} maxLength={160} placeholder="Search by name or full email" /></label>}
    {!selected && status && <p role="status">{status}</p>}
    {!selected && results.map(person => <button type="button" key={person.id} className={button + ' mr-2'} onClick={() => { onPick(person); setSearch(''); }}>{person.fullName}{person.role ? ' · ' + person.role.name : ''}</button>)}
  </div>;
}

export function ListControls({ search, onSearch, page, onPage, more, onRefresh }: {
  search: string; onSearch: (value: string) => void; page: number; onPage: (value: number) => void; more: boolean; onRefresh: () => void;
}) {
  return <div className="flex flex-wrap items-end gap-2">
    <label>Search by title<input type="search" className={input} maxLength={160} value={search} onChange={event => onSearch(event.target.value)} /></label>
    <button className={button} onClick={onRefresh}>Refresh</button>
    <button className={button} disabled={!page} onClick={() => onPage(page - 1)}>Previous</button>
    <button className={button} disabled={!more} onClick={() => onPage(page + 1)}>Next</button>
  </div>;
}

type Draft = { title: string; details: string; status: string; priority: number; owner: WorkspacePerson | null; targetDate: string; url: string; logsUrl: string; healthUrl: string; provider: string; reference: string };
type RecordRow = Omit<Draft, 'targetDate' | 'url' | 'logsUrl' | 'healthUrl' | 'provider' | 'reference'> & {
  id: string; targetDate: string | null; url: string | null; logsUrl: string | null; healthUrl: string | null; provider: string | null; reference: string | null;
};
type Deploy = { id: string; status: string; createdAt: string; commit?: string };
type Deployments = { live: Deploy | null; recent: Deploy[] };

function newRecord(status: string, row?: RecordRow): Draft {
  return {
    title: row?.title || '', details: row?.details || '', status: row?.status || status, priority: row?.priority ?? 2, owner: row?.owner || null,
    targetDate: row?.targetDate?.slice(0, 10) || '', url: row?.url || '', logsUrl: row?.logsUrl || '',
    healthUrl: row?.healthUrl || '', provider: row?.provider || '', reference: row?.reference || '',
  };
}

function DeploymentsPanel({ id }: { id: string }) {
  const [result, setResult] = useState<Deployments | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  async function refresh() {
    setBusy(true);
    setStatus('');
    try { setResult(await apiRequest<Deployments>('/engineering/systems/' + id + '/deployments')); }
    catch (error) { setResult(null); setStatus(errorMessage(error)); }
    finally { setBusy(false); }
  }
  return <div className="space-y-2">
    <button className={button} onClick={refresh} disabled={busy}>{busy ? 'Checking…' : 'Check live deploys'}</button>
    {status && <p role="status">{status}</p>}
    {result && <div>
      <p>{result.live ? 'Live deployment: ' + (result.live.commit || result.live.id) : 'Render reports no live deployment.'}</p>
      <ul>{result.recent.map(deploy => <li key={deploy.id}>{new Date(deploy.createdAt).toLocaleString()} · {deploy.status} · {deploy.commit || deploy.id}</li>)}</ul>
    </div>}
  </div>;
}

function HealthCheck({ endpoint, id }: { endpoint: string; id: string }) {
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  async function check() {
    setBusy(true);
    setStatus('');
    try {
      const result = await apiRequest<{ reachable: boolean; healthy: boolean; status: number | null }>(endpoint + '/' + id + '/health');
      setStatus(result.reachable ? (result.healthy ? 'Healthy' : 'Health check failed') + ' · HTTP ' + result.status : 'Service did not respond');
    } catch (error) { setStatus(errorMessage(error)); }
    finally { setBusy(false); }
  }
  return <div className="flex flex-wrap items-center gap-2">
    <button className={button} onClick={check} disabled={busy}>{busy ? 'Checking…' : 'Check service health'}</button>
    {status && <span role="status">{status}</span>}
  </div>;
}

export default function EngineeringWorkspace({ section }: { section: EngineeringSection }) {
  const spec = engineeringSections[section];
  const usesPriority = section === 'incidents' || section === 'roadmap';
  const endpoint = '/engineering/' + section;
  const [records, setRecords] = useState<RecordRow[]>([]);
  const [editor, setEditor] = useState<{ id?: string; draft: Draft } | null>(null);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [listError, setListError] = useState('');
  useEffect(() => {
    let active = true;
    setLoading(true);
    setListError('');
    apiRequest<RecordRow[]>(endpoint + '?' + new URLSearchParams({ q: search, page: String(page) }))
      .then(rows => { if (active) setRecords(rows); })
      .catch(error => { if (active) { setRecords([]); setListError(errorMessage(error)); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [endpoint, search, page, refresh]);

  function change<K extends keyof Draft>(key: K, value: Draft[K]) {
    setEditor(current => current && ({ ...current, draft: { ...current.draft, [key]: value } }));
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!editor) return;
    const { owner, ...values } = editor.draft;
    await mutate(async () => {
      await apiRequest(endpoint + (editor.id ? '/' + editor.id : ''), {
        method: editor.id ? 'PUT' : 'POST', body: JSON.stringify({ ...values, ownerId: owner?.id }),
      });
      setEditor(null);
      setPage(0);
    }, 'Saved.');
  }
  async function mutate(action: () => Promise<void>, message: string) {
    setBusy(true); setError(''); setNotice('');
    try { await action(); setNotice(message); setRefresh(value => value + 1); }
    catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }

  return <main className="space-y-5 p-2">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-semibold">{spec.title}</h1>
      <button className={button} disabled={busy} onClick={() => { setError(''); setEditor({ draft: newRecord(spec.statuses[0]) }); }}>{'Add ' + spec.item}</button>
    </header>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert" className="text-red-500">{error}</p>}
    {editor && <form className={panel + ' space-y-3'} onSubmit={save}>
      <h2 className="font-semibold">{editor.id ? 'Edit ' + spec.item : 'New ' + spec.item}</h2>
      <fieldset disabled={busy} className="grid gap-3 md:grid-cols-2">
        <label>Name<input className={input} value={editor.draft.title} onChange={event => change('title', event.target.value)} required maxLength={160} /></label>
        <label>{section === 'systems' || section === 'integrations' ? 'Recorded status' : 'Status'}<select className={input} value={editor.draft.status} onChange={event => change('status', event.target.value)}>{spec.statuses.map(status => <option key={status}>{status}</option>)}</select></label>
        {usesPriority && <label>Priority<select className={input} value={editor.draft.priority} onChange={event => change('priority', Number(event.target.value))}>
          <option value={1}>High</option><option value={2}>Normal</option><option value={3}>Low</option>
        </select></label>}
        <div><span>Owner</span><PersonPicker endpoint="/engineering/people" selected={editor.draft.owner} onPick={person => change('owner', person)} /></div>
        <label>{spec.date}<input className={input} type="date" value={editor.draft.targetDate} onChange={event => change('targetDate', event.target.value)} /></label>
        <label>{spec.link}<input className={input} type="url" value={editor.draft.url} onChange={event => change('url', event.target.value)} maxLength={2048} /></label>
        <label>{spec.reference}<input className={input} value={editor.draft.reference} onChange={event => change('reference', event.target.value)} maxLength={160} /></label>
        {(section === 'systems' || section === 'integrations') && <label>Provider<input className={input} value={editor.draft.provider} onChange={event => change('provider', event.target.value)} maxLength={80} /></label>}
        {section === 'systems' && <label>Logs URL<input className={input} type="url" value={editor.draft.logsUrl} onChange={event => change('logsUrl', event.target.value)} maxLength={2048} /></label>}
        {(section === 'systems' || section === 'integrations') && <label>Health check URL<input className={input} type="url" value={editor.draft.healthUrl} onChange={event => change('healthUrl', event.target.value)} maxLength={2048} /></label>}
        <label className="md:col-span-2">{spec.details}<textarea className={input} rows={4} value={editor.draft.details} onChange={event => change('details', event.target.value)} maxLength={8000} /></label>
      </fieldset>
      <div className="flex gap-2"><button className={button} disabled={busy}>Save {spec.item}</button><button type="button" className={button} disabled={busy} onClick={() => setEditor(null)}>Cancel</button></div>
    </form>}
    <ListControls search={search} onSearch={value => { setSearch(value); setPage(0); }} page={page} onPage={setPage} more={records.length > 30} onRefresh={() => setRefresh(value => value + 1)} />
    {loading ? <p role="status">Loading…</p> : listError ? <p role="alert">{listError}</p> : records.length === 0 ? <p>No records found.</p> : records.slice(0, 30).map(row => <article className={panel + ' space-y-3'} key={row.id}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">{row.title}</h2><span>{row.status}{usesPriority ? ' · ' + (['High', 'Normal', 'Low'][row.priority - 1] ?? 'Normal') + ' priority' : ''}</span></div>
      <p>{[row.owner?.fullName, row.provider, row.reference, row.targetDate && spec.date + ': ' + row.targetDate.slice(0, 10)].filter(Boolean).join(' · ')}</p>
      {row.details && <p className="whitespace-pre-wrap break-words">{row.details}</p>}
      <div className="flex flex-wrap gap-2">
        <button className={button} disabled={busy} onClick={() => setEditor({ id: row.id, draft: newRecord(spec.statuses[0], row) })}>Edit</button>
        <button className={button} disabled={busy} onClick={() => {
          if (window.confirm('Delete ' + row.title + '?')) void mutate(async () => {
            await apiRequest(endpoint + '/' + row.id, { method: 'DELETE' });
            if (editor?.id === row.id) setEditor(null);
            if (records.length === 1 && page > 0) setPage(page - 1);
          }, 'Deleted.');
        }}>Delete</button>
        {row.url && <a className={button} href={row.url} target="_blank" rel="noreferrer">{spec.link}</a>}
        {row.logsUrl && <a className={button} href={row.logsUrl} target="_blank" rel="noreferrer">Open logs</a>}
      </div>
      {section === 'systems' && row.provider?.toLowerCase() === 'render' && row.reference && <DeploymentsPanel key={row.reference} id={row.id} />}
      {row.healthUrl && <HealthCheck key={row.healthUrl} endpoint={endpoint} id={row.id} />}
    </article>)}
  </main>;
}
