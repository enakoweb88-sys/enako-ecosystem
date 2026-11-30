import { useState } from 'react';
import { downloadPrivateKyc, usePrivateKycDocument, type KycDocument } from './private-documents';

export function KycDocumentActions({ document, submissionId }: { document: KycDocument; submissionId: string }) {
  const [open, setOpen] = useState(false);
  const { url, type, error } = usePrivateKycDocument(open ? document : null, submissionId);
  return (
    <div className="min-w-0">
      <button type="button" onClick={() => setOpen(!open)} className="p-2 text-xs font-bold">
        {open ? 'Close preview' : 'Preview'}
      </button>
      <button type="button" onClick={() => void downloadPrivateKyc(document, submissionId)} className="p-2 text-xs font-bold">
        Download
      </button>
      {open && (error ? <p role="alert">{error}</p> : !url ? <p role="status">Loading document…</p> :
        type === 'application/pdf' ? <iframe src={url} title={document.fileName || 'Document preview'} className="h-64 w-full" /> :
        /^image\/(png|jpeg|gif|webp|avif)$/.test(type) ? <img src={url} alt={document.fileName || 'Document preview'} className="max-h-64" /> :
        <p>Preview unavailable. Download to review the file.</p>)}
    </div>
  );
}
