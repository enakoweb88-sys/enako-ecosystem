import { apiRequest } from './core';

export const subscriptionReceiptAccept = '.pdf,.png,.jpg,.jpeg,.webp';

function receiptForm(receipt: File) {
  const form = new FormData();
  form.append('receipt', receipt);
  return form;
}

export const subscriptionsApi = {
  subscriptions: () => apiRequest<any[]>('/subscriptions'),
  createSubscription: (details: Record<string, string | number | undefined>, receipt?: File) => {
    if (!receipt) return apiRequest<any>('/subscriptions', { method: 'POST', body: JSON.stringify(details) });
    const form = receiptForm(receipt);
    for (const [key, value] of Object.entries(details)) {
      if (value !== undefined) form.append(key, String(value));
    }
    return apiRequest<any>('/subscriptions', { method: 'POST', body: form }, 'json', 60000);
  },
  attachSubscriptionReceipt: (id: string, receipt: File) =>
    apiRequest<{ receiptUrl: string }>(`/subscriptions/${encodeURIComponent(id)}/receipt`, {
      method: 'POST', body: receiptForm(receipt),
    }, 'json', 60000),
  updateSubscription: (id: string, body: unknown) =>
    apiRequest<any>(`/subscriptions/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteSubscription: (id: string) =>
    apiRequest<void>(`/subscriptions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
