import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiRequest } from '../lib/api/core';
import { useAuth } from '../lib/auth';
import { errorMessage, ListControls, PersonPicker, workspaceStyles, type WorkspacePerson } from './EngineeringWorkspace';

const endpoint = '/workspace-documents';
const { button, input, panel } = workspaceStyles;
type DocumentRow = {
  id: string; ownerId: string; owner: WorkspacePerson; title: string; fileName: string; mimeType: string; sizeBytes: number; updatedAt: string;
};

function documentPath(id: string) { return endpoint + '/' + encodeURIComponent(id); }

function DocumentAccess({ document, onClose }: { document: DocumentRow; onClose: () => void }) {
  const [people, setPeople] = useState<WorkspacePerson[]>([]);
  const [recipient, setRecipient] = useState<WorkspacePerson | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const path = documentPath(document.id) + '/shares';
  useEffect(() => {
    let active = true;
    setLoading(true);
    apiRequest<WorkspacePerson[]>(path)
      .then(value => { if (active) setPeople(value); })
      .catch(error => { if (active) setError(errorMessage(error)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [path, refresh]);

  async function changeAccess(person: WorkspacePerson, method: 'PUT' | 'DELETE') {
    setBusy(true); setError(''); setNotice('');
    try {
      await apiRequest(path + '/' + encodeURIComponent(person.id), { method });
      setRecipient(null);
      setNotice(method === 'PUT' ? 'Shared with ' + person.fullName + '. Their copy is in Document Library.' : 'Access removed for ' + person.fullName + '.');
      setRefresh(value => value + 1);
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }
  function copyLink() {
    const link = new URL('/app/documents', window.location.origin);
    link.searchParams.set('document', document.id);
    void navigator.clipboard.writeText(link.href).then(() => setNotice('Link copied. Only people with access can open it.'))
      .catch(() => setError('The browser could not copy the link.'));
  }
  return <section className={panel + ' space-y-3'}>
    <h3 className="font-semibold">Share {document.title}</h3>
    <PersonPicker endpoint={endpoint + '/people'} selected={recipient} onPick={setRecipient} />
    <div className="flex flex-wrap gap-2">
      <button className={button} disabled={!recipient || busy} onClick={() => recipient && void changeAccess(recipient, 'PUT')}>Share document</button>
      <button className={button} onClick={copyLink}>Copy private link</button>
      <button className={button} onClick={onClose}>Close</button>
    </div>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    {loading ? <p>Loading access…</p> : people.length === 0 ? <p>No recipients yet.</p> : <ul className="space-y-2">{people.map(person =>
      <li key={person.id} className="flex items-center gap-2"><span>{person.fullName}</span><button className={button} disabled={busy} onClick={() => void changeAccess(person, 'DELETE')}>Remove access</button></li>
    )}</ul>}
  </section>;
}

export default function DocumentLibrary() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const focused = params.get('document');
  const [rows, setRows] = useState<DocumentRow[]>([]);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [composer, setComposer] = useState<'note' | 'file' | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [sharing, setSharing] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ id: string; text: string } | null>(null);
  const [textEdit, setTextEdit] = useState<{ id: string; text: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [listError, setListError] = useState('');
  useEffect(() => {
    let active = true;
    setLoading(true);
    setListError('');
    const request = focused ? apiRequest<DocumentRow>(documentPath(focused)).then(row => [row])
      : apiRequest<DocumentRow[]>(endpoint + '?' + new URLSearchParams({ q: search, page: String(page) }));
    request.then(value => { if (active) setRows(value); })
      .catch(error => { if (active) { setRows([]); setListError(errorMessage(error)); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [focused, search, page, refresh]);

  async function action(run: () => Promise<void>, message?: string) {
    setBusy(true); setError(''); setNotice('');
    try {
      await run();
      if (message) { setNotice(message); setRefresh(value => value + 1); }
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = new FormData(event.currentTarget);
    void action(async () => {
      await apiRequest(endpoint, { method: 'POST', body }, 'json', 45000);
      setComposer(null);
      setSearch('');
      setPage(0);
      setParams({});
    }, 'Document saved.');
  }
  function rename(event: FormEvent<HTMLFormElement>, row: DocumentRow) {
    event.preventDefault();
    const title = new FormData(event.currentTarget).get('title');
    void action(async () => {
      await apiRequest(documentPath(row.id), { method: 'PUT', body: JSON.stringify({ title }) });
      setRenaming(null);
    }, 'Title updated.');
  }
  function download(row: DocumentRow, mode: 'download' | 'preview' | 'edit' = 'download') {
    void action(async () => {
      const blob = await apiRequest<Blob>(documentPath(row.id) + '/download', {}, 'blob');
      if (mode !== 'download') {
        const documentText = { id: row.id, text: await blob.text() };
        if (mode === 'edit') setTextEdit(documentText);
        else setPreview(documentText);
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = row.fileName;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }
  function saveText(event: FormEvent<HTMLFormElement>, row: DocumentRow) {
    event.preventDefault();
    const text = new FormData(event.currentTarget).get('text');
    void action(async () => {
      await apiRequest(documentPath(row.id) + '/text', { method: 'PUT', body: JSON.stringify({ text }) });
      setTextEdit(null);
      setPreview(null);
    }, 'Document updated.');
  }
  function remove(row: DocumentRow) {
    if (!window.confirm('Delete ' + row.title + ' and remove all shared access?')) return;
    void action(async () => {
      await apiRequest(documentPath(row.id), { method: 'DELETE' });
      if (focused) setParams({});
      if (rows.length === 1 && page > 0) setPage(page - 1);
    }, 'Document deleted.');
  }

  return <main className="space-y-5 p-2">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-2xl font-semibold">Document Library</h1>
      <div className="flex gap-2">
        <button className={button} disabled={busy} onClick={() => setComposer('note')}>Write a document</button>
        <button className={button} disabled={busy} onClick={() => setComposer('file')}>Upload a file</button>
      </div>
    </header>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert" className="text-red-500">{error}</p>}
    {composer && <form key={composer} className={panel + ' space-y-3'} onSubmit={save}>
      <fieldset disabled={busy} className="space-y-3">
        <label className="block">Title<input name="title" className={input} required maxLength={160} /></label>
        {composer === 'note' ? <label className="block">Document<textarea name="text" rows={12} className={input} required maxLength={32000} /></label>
          : <label className="block">File (up to 10 MB)<input name="file" type="file" required className={input} /></label>}
      </fieldset>
      <div className="flex gap-2"><button className={button} disabled={busy}>Save document</button><button type="button" className={button} disabled={busy} onClick={() => setComposer(null)}>Cancel</button></div>
    </form>}
    {focused ? <button className={button} onClick={() => setParams({})}>Back to library</button>
      : <ListControls search={search} onSearch={value => { setSearch(value); setPage(0); }} page={page} onPage={setPage} more={rows.length > 30} onRefresh={() => setRefresh(value => value + 1)} />}
    {loading ? <p role="status">Loading documents…</p> : listError ? <p role="alert">{listError}</p> : rows.length === 0 ? <p>No documents found.</p> : rows.slice(0, 30).map(row => <article key={row.id} className={panel + ' space-y-3'}>
      <h2 className="font-semibold">{row.title}</h2>
      <p>{row.fileName} · {Math.max(1, Math.ceil(row.sizeBytes / 1024))} KB · {row.ownerId === user?.id ? 'Owned by you' : 'Shared by ' + row.owner.fullName}</p>
      {renaming === row.id && <form className="flex flex-wrap items-end gap-2" onSubmit={event => rename(event, row)}>
        <label>Title<input name="title" className={input} defaultValue={row.title} required maxLength={160} /></label>
        <button className={button} disabled={busy}>Save title</button>
        <button type="button" className={button} onClick={() => setRenaming(null)}>Cancel</button>
      </form>}
      <div className="flex flex-wrap gap-2">
        {row.mimeType.startsWith('text/plain') && <button className={button} disabled={busy} onClick={() => preview?.id === row.id ? setPreview(null) : download(row, 'preview')}>{preview?.id === row.id ? 'Close preview' : 'Read'}</button>}
        <button className={button} disabled={busy} onClick={() => download(row)}>Download</button>
        {row.ownerId === user?.id && <>
          {row.mimeType.startsWith('text/plain') && row.sizeBytes <= 128000 && <button className={button} disabled={busy} onClick={() => download(row, 'edit')}>Edit text</button>}
          <button className={button} disabled={busy} onClick={() => setSharing(row.id)}>Manage sharing</button>
          <button className={button} disabled={busy} onClick={() => setRenaming(row.id)}>Rename</button>
          <button className={button} disabled={busy} onClick={() => remove(row)}>Delete</button>
        </>}
      </div>
      {textEdit?.id === row.id && <form className="space-y-2" onSubmit={event => saveText(event, row)}>
        <label className="block">Document<textarea name="text" rows={10} className={input} required maxLength={32000} defaultValue={textEdit.text} /></label>
        <button className={button} disabled={busy}>Save changes</button>
        <button type="button" className={button} disabled={busy} onClick={() => setTextEdit(null)}>Cancel</button>
      </form>}
      {preview?.id === row.id && <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words">{preview.text}</pre>}
      {sharing === row.id && <DocumentAccess document={row} onClose={() => setSharing(null)} />}
    </article>)}
  </main>;
}
