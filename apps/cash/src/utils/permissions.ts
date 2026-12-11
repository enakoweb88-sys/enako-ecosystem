import { CollectorUser, Collection } from '../types';

// Display helpers are based on server-granted Cash access, never email/title.
const executive = (user?: CollectorUser) => ['administrator', 'ceo', 'coo'].includes(user?.cashLevel || '');
export const isCeoUser = (user?: CollectorUser) => ['administrator', 'ceo'].includes(user?.cashLevel || '');
export const isSeniorCollector = (user?: CollectorUser) => executive(user);
export const hasOperationalAccess = executive;
export const hasDailyTradeAccess = (user?: CollectorUser) => ['administrator', 'ceo', 'coo', 'operations', 'accountant'].includes(user?.cashLevel || '');
export const canRegisterDailyTrade = (user?: CollectorUser) => ['administrator', 'ceo', 'coo', 'operations'].includes(user?.cashLevel || '');
export const canVerifyDailyTrade = (user?: CollectorUser) => ['administrator', 'ceo', 'coo', 'accountant'].includes(user?.cashLevel || '');
export const canCorrectDailyTrade = executive;
export const canCloseDailyTradeDay = executive;
export const canManageCollectors = hasOperationalAccess;
export const canConfigureSystem = hasOperationalAccess;
export const canEditExistingRecords = hasOperationalAccess;

export const normalizeCollectorRole = (role?: string) =>
  'Field Cash Collector';

export function canViewCollection(user: CollectorUser | undefined, collection: Collection): boolean {
  if (!user) return false;
  if (hasOperationalAccess(user)) return true;
  if (collection.assignedCollectorId) {
    return [user.id, user.terminalId].filter(Boolean).includes(collection.assignedCollectorId);
  }
  // Legacy records may only contain the collector's full name.
  const name = user.name?.trim().toLowerCase();
  return Boolean(name && collection.assignedCollectorName?.trim().toLowerCase() === name);
}
