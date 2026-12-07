export function loadHeaderDismissals(userId: string, kind: 'broadcast' | 'alert'): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(`enako:header:${userId}:${kind}`) ?? '[]');
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function dismissHeaderItems(userId: string, kind: 'broadcast' | 'alert', ids: string[]) {
  const dismissed = [...new Set([...loadHeaderDismissals(userId, kind), ...ids])];
  try { localStorage.setItem(`enako:header:${userId}:${kind}`, JSON.stringify(dismissed)); }
  catch { /* Keep the dismissal in memory when browser storage is unavailable. */ }
  return dismissed;
}
