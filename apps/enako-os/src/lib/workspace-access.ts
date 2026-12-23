type WorkspaceUser = {
  role?: string;
  title?: string | null;
  department?: string | { name?: string } | null;
};

export function isAccountantWorkspace(user: WorkspaceUser | null | undefined) {
  const role = (user?.role || '').toUpperCase();
  return !['CEO', 'CTO', 'MANAGER', 'OUTREACH_MANAGER'].includes(role) && /\b(accountant|bookkeeper)\b/i.test(user?.title || '');
}

export function canAccessSidebarCategory(user: WorkspaceUser | null | undefined, category: string) {
  const role = (user?.role || '').toUpperCase();
  if (category === 'team') return role === 'CEO' || role === 'MANAGER';
  if (category === 'secrets') return role === 'CTO';
  if (isAccountantWorkspace(user) && ['websites', 'security'].includes(category)) return false;
  return true;
}
