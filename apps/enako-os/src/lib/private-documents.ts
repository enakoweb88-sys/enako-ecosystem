import { useEffect, useState } from 'react';
import { apiRequest } from './api/core';
export type KycDocument = { id: string; submissionId?: string; fileName?: string; fileUrl?: string };
export async function privateKycBlob(document: KycDocument, submissionId?: string) {
  const parent = submissionId ?? document.submissionId;
  if (!parent || !document.id || (document.submissionId && document.submissionId !== parent)) {
    throw new Error('This document needs an authorized retrieval link. Refresh the submission.');
  }
  return apiRequest<Blob>('/kyc/submissions/' + encodeURIComponent(parent) + '/documents/' + encodeURIComponent(document.id) + '/file', { cache: 'no-store' }, 'blob');
}
export function usePrivateKycDocument(document: KycDocument | null, submissionId?: string) {
  const [preview, setPreview] = useState<{ document: KycDocument; submissionId?: string; url: string; type: string; error: string }>();
  useEffect(() => {
    let active = true, objectUrl = '';
    if (document?.fileUrl) privateKycBlob(document, submissionId).then(blob => {
      if (!active) return;
      objectUrl = URL.createObjectURL(blob);
      setPreview({ document, submissionId, url: objectUrl, type: blob.type, error: '' });
    }).catch(reason => {
      if (active) setPreview({ document, submissionId, url: '', type: '', error: reason instanceof Error ? reason.message : 'Document unavailable' });
    });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [document, submissionId]);
  return document && preview?.document === document && preview.submissionId === submissionId
    ? preview : { url: '', type: '', error: '' };
}
export async function downloadPrivateKyc(document: KycDocument, submissionId?: string) {
  try {
    const url = URL.createObjectURL(await privateKycBlob(document, submissionId));
    try {
      const link = window.document.createElement('a');
      link.href = url; link.download = document.fileName || 'document'; link.click();
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  } catch (reason) { window.alert(reason instanceof Error ? reason.message : 'Document could not be downloaded'); }
}
