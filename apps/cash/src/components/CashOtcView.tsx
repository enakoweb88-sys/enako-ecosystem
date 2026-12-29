import { cashDisplayName } from '../utils/cashDisplayName';
import React, { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle, ArrowLeft, ArrowLeftRight, Ban, CalendarDays, ChartNoAxesColumnIncreasing, Check, CheckCircle2,
  Clock3, Download, Eye, FileText, History, LoaderCircle, Plus, RefreshCw,
  Search, ShieldCheck, Wallet, X,
} from 'lucide-react';
import {
  CashOtcTrade, cashDocumentUrl, closeOtcDay, correctOtcTrade,
  createOtcPayment, createOtcTrade, fetchOtcAuditTrail, fetchOtcDailyCloses,
  fetchOtcDashboard, fetchOtcTrend, verifyOtcPayment, verifyOtcTrade, voidOtcPayment, voidOtcTrade,
} from '../api/cashApi';
import { CollectorUser } from '../types';
import { canCloseDailyTradeDay, canCorrectDailyTrade, canRegisterDailyTrade, canVerifyDailyTrade } from '../utils/permissions';

type Tab = 'trades' | 'settlements' | 'reconciliation';
type ReceiptPreview = { url: string; mimeType: string; fileName: string };
const OTC_ASSETS = ['USD', 'EUR', 'GBP', 'USDT', 'NGN', 'CNY'];
const todayLocal = () => {
  const date = new Date();
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};
const money = (value: number) => `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value || 0)} XAF`;
const volumeText = (value: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 8 }).format(value || 0);
const localDateTime = (value: string) => new Date(value).toLocaleString();
const dateTimeInput = (value = new Date()) => new Date(value.getTime() - value.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const csvCell = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;

// Each panel keeps its last successful result while a newer request is running.
function useTradeData<T>(load: () => Promise<T>, interval: number) {
  const [result, setResult] = useState<{ source: typeof load; data?: T; failed: boolean }>();
  const sequence = useRef(0);
  const pending = useRef(false);
  const refresh = useCallback(async (background = false) => {
    if (background && (pending.current || document.hidden)) return;
    const request = ++sequence.current;
    pending.current = true;
    try {
      const data = await load();
      if (sequence.current === request) setResult({ source: load, data, failed: false });
    } catch {
      if (sequence.current === request) setResult(previous => ({
        source: load, data: previous?.source === load ? previous.data : undefined, failed: true,
      }));
    } finally {
      if (sequence.current === request) pending.current = false;
    }
  }, [load]);
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(true), interval);
    const resume = () => { if (!document.hidden) void refresh(true); };
    document.addEventListener('visibilitychange', resume);
    return () => {
      ++sequence.current;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [refresh, interval]);
  const current = result?.source === load ? result : undefined;
  return { data: current?.data, loading: !current, failed: current?.failed, refresh };
}

export const CashOtcView: React.FC<{ user: CollectorUser; onNewTrade: () => void }> = ({ user, onNewTrade }) => {
  const [date, setDate] = useState(todayLocal());
  const [tab, setTab] = useState<Tab>('trades');
  const [query, setQuery] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [paymentTarget, setPaymentTarget] = useState<CashOtcTrade | null>(null);
  const [correctionTarget, setCorrectionTarget] = useState<CashOtcTrade | null>(null);
  const [expandedTrade, setExpandedTrade] = useState<string | null>(null);
  const [auditEvents, setAuditEvents] = useState<any[]>([]);
  const [receiptPreview, setReceiptPreview] = useState<ReceiptPreview | null>(null);

  const mayCreate = canRegisterDailyTrade(user);
  const mayVerify = canVerifyDailyTrade(user);
  const mayCorrect = canCorrectDailyTrade(user);
  const mayClose = canCloseDailyTradeDay(user);
  const mayReadCloses = mayClose || user.cashLevel === 'accountant';
  const summary = useTradeData(useCallback(() => fetchOtcDashboard(date), [date, user.id, user.cashLevel]), 30_000);
  const weekly = useTradeData(useCallback(() => fetchOtcTrend(date), [date, user.id, user.cashLevel]), 45_000);
  const reconciliation = useTradeData(useCallback(() => mayReadCloses ? fetchOtcDailyCloses() : Promise.resolve([]), [mayReadCloses, user.id]), 60_000);
  const { data: dashboard, loading } = summary;
  const trend = weekly.data ?? [];
  const closes = reconciliation.data ?? [];
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    try { await Promise.all([summary.refresh(), weekly.refresh(), reconciliation.refresh()]); }
    finally { setRefreshing(false); }
  };
  useEffect(() => () => { if (receiptPreview) URL.revokeObjectURL(receiptPreview.url); }, [receiptPreview]);

  const trades = useMemo(() => {
    const source = tab === 'settlements' ? dashboard?.unsettledTrades || [] : dashboard?.trades || [];
    const needle = query.trim().toLowerCase();
    return needle ? source.filter(trade => [trade.reference, trade.counterparty, trade.asset, trade.tradeType].some(value => value.toLowerCase().includes(needle))) : source;
  }, [dashboard, query, tab]);

  const runAction = async (action: () => Promise<unknown>, message: string): Promise<boolean> => {
    setBusy(true); setError(''); setNotice('');
    try { await action(); setNotice(message); await refresh(); return true; }
    catch (err) { setError(err instanceof Error ? err.message : 'The operation could not be completed.'); return false; }
    finally { setBusy(false); }
  };

  const exportReport = () => {
    if (!dashboard) return;
    const rows = [
      ['Reference', 'Date & time', 'Client / counterparty', 'Type', 'Asset', 'Volume', 'Rate XAF', 'Total XAF', 'Paid XAF', 'Outstanding XAF', 'Settlement', 'Verification', 'Registered by'],
      ...dashboard.trades.map(trade => [trade.reference, trade.tradeDate, trade.counterparty, trade.tradeType, trade.asset, trade.volume, trade.rateXaf, trade.totalXaf, trade.paidXaf, trade.outstandingXaf, trade.settlementStatus, trade.verificationStatus, trade.createdBy?.name || '']),
    ];
    const blob = new Blob([rows.map(row => row.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `enako-otc-trades-${date}.csv`; link.click(); URL.revokeObjectURL(link.href);
  };

  const openReceipt = async (url: string, action: 'view' | 'download', reference: string) => {
    try {
      const blob = await cashDocumentUrl(url);
      const fileUrl = blob;
      const response = await fetch(fileUrl); const fileBlob = await response.blob();
      const fileName = `receipt-${reference}.${fileBlob.type === 'application/pdf' ? 'pdf' : fileBlob.type.includes('png') ? 'png' : 'jpg'}`;
      if (action === 'download') {
        const link = document.createElement('a'); link.href = fileUrl; link.download = fileName; link.click(); URL.revokeObjectURL(fileUrl);
      } else {
        setReceiptPreview({ url: fileUrl, mimeType: fileBlob.type, fileName });
      }
    } catch (err) { setError(err instanceof Error ? err.message : 'Receipt is unavailable or access was denied.'); }
  };

  const openAudit = async (tradeId: string) => {
    setExpandedTrade(previous => previous === tradeId ? null : tradeId);
    if (expandedTrade === tradeId) return;
    try { setAuditEvents(await fetchOtcAuditTrail(tradeId)); }
    catch (err) { setError(err instanceof Error ? err.message : 'Audit history could not be loaded.'); }
  };

  const closeDay = () => {
    if (!window.confirm(`Close ${date}? This records a dated reconciliation snapshot that cannot be replaced.`)) return;
    void runAction(() => closeOtcDay(date), 'Daily reconciliation saved.');
  };

  const maxVolume = Math.max(0, ...trend.flatMap(item => [item.bought, item.sold]));
  const volumeByAsset = (type: 'BUY' | 'SELL') => {
    const totals = new Map<string, number>();
    for (const trade of dashboard?.trades || []) if (trade.tradeType === type) totals.set(trade.asset, (totals.get(trade.asset) || 0) + trade.volume);
    const entries = [...totals.entries()].sort((a, b) => b[1] - a[1]);
    return entries.length ? entries.map(([asset, value]) => `${volumeText(value)} ${asset}`).join(' · ') : `0 USDT`;
  };

  return (
    <section className="space-y-5 text-slate-900">
      <header className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex items-start gap-3">
          <span className="mt-1 flex h-11 w-11 items-center justify-center rounded-xl bg-blue-100 text-blue-700"><ArrowLeftRight className="h-6 w-6" /></span>
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-700">Cash · Operations</p>
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{user.cashLevel === 'coo' ? 'COO Dashboard' : 'Daily Trades'}</h1>
            <p className="mt-1 text-sm text-slate-500">Register each transaction as it happens and track every settlement.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 shadow-sm">
            <CalendarDays className="h-4 w-4 text-blue-700" />
            <input aria-label="Business date" type="date" value={date} onChange={event => setDate(event.target.value)} className="bg-transparent text-sm font-semibold outline-none" />
          </label>
          <button onClick={() => void refresh()} disabled={loading || refreshing || busy} className="flex h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold hover:bg-slate-50 disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} /> Refresh</button>
          <button onClick={exportReport} disabled={!dashboard} className="flex h-11 items-center gap-2 rounded-xl bg-blue-700 px-4 text-sm font-bold text-white shadow-sm hover:bg-blue-800 disabled:opacity-50"><Download className="h-4 w-4" /> Export report</button>
          {mayCreate && <button onClick={onNewTrade} className="flex h-11 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white shadow-sm hover:bg-emerald-700"><Plus className="h-4 w-4" /> Register new trade</button>}
        </div>
      </header>

      {summary.failed && <p role="status" className="text-sm text-amber-800">{dashboard ? 'Showing the last available trade data.' : 'Daily trades could not be loaded.'} Retrying automatically.</p>}
      {reconciliation.failed && <p role="status" className="text-sm text-amber-800">Reconciliation unavailable. Day closing is paused until it refreshes.</p>}
      {(error || notice) && <div role="status" className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm ${error ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>{error ? <AlertCircle className="h-4 w-4 shrink-0" /> : <CheckCircle2 className="h-4 w-4 shrink-0" />}{error || notice}<button className="ml-auto p-1" onClick={() => { setError(''); setNotice(''); }} aria-label="Dismiss"><X className="h-4 w-4" /></button></div>}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric title="Total volume bought" value={volumeByAsset('BUY')} tone="blue" icon={<ChartNoAxesColumnIncreasing />} />
        <Metric title="Total volume sold" value={volumeByAsset('SELL')} tone="cyan" icon={<ArrowLeftRight />} />
        <Metric title="Total inflow" value={money(dashboard?.totalInflowXaf || 0)} tone="navy" icon={<Wallet />} />
        <Metric title="Total outflow" value={money(dashboard?.totalOutflowXaf || 0)} tone="violet" icon={<Wallet />} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex gap-2">
              {([['trades', 'All trades'], ['settlements', 'Settlement tracker'], ['reconciliation', 'Daily reconciliation']] as const).map(([key, label]) => <button key={key} onClick={() => setTab(key)} className={`rounded-lg px-3 py-2 text-xs font-bold sm:text-sm ${tab === key ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>{label}</button>)}
            </div>
            {tab !== 'reconciliation' && <label className="relative block"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search trades or clients" className="h-10 w-full rounded-lg border border-slate-200 pl-9 pr-3 text-sm outline-none focus:border-blue-500 sm:w-64" /></label>}
          </div>

          {tab === 'reconciliation' ? (
            <div className="space-y-5 p-4 sm:p-6">
              <div className="flex flex-col gap-4 rounded-xl bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div><h2 className="font-extrabold">Daily reconciliation · {date}</h2><p className="mt-1 text-sm text-slate-500">Review trade volume, money received or paid, and balances still open.</p></div>
                {mayClose && <button onClick={closeDay} disabled={busy || !dashboard || summary.failed || reconciliation.loading || reconciliation.failed || closes.some(item => String(item.businessDate).slice(0, 10) === date)} className="flex h-10 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 text-sm font-bold text-white disabled:cursor-not-allowed disabled:bg-slate-300"><Check className="h-4 w-4" />{closes.some(item => String(item.businessDate).slice(0, 10) === date) ? 'Day closed' : 'Close day'}</button>}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <BalanceCard label="Client balances still due" value={money(dashboard?.outstandingReceivableXaf || 0)} description="Outstanding on SELL trades" tone="amber" />
                <BalanceCard label="Payments still owed" value={money(dashboard?.outstandingPayableXaf || 0)} description="Outstanding on BUY trades" tone="rose" />
              </div>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <SmallStat label="Trades registered" value={String(dashboard?.trades.length || 0)} />
                <SmallStat label="Unsettled transactions" value={String(dashboard?.unsettledTradeCount || 0)} />
                <SmallStat label="Payments awaiting verification" value={String(dashboard?.unverifiedPaymentCount || 0)} />
                <SmallStat label="Last refreshed" value={dashboard ? new Date(dashboard.lastUpdated).toLocaleTimeString() : '—'} />
              </div>
              <div className="rounded-xl border border-slate-200">
                <div className="border-b border-slate-100 px-4 py-3 text-sm font-extrabold">Recent daily closes</div>
                {closes.length ? <div className="divide-y divide-slate-100">{closes.slice(0, 8).map(close => <div key={close.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"><span className="font-bold">{String(close.businessDate).slice(0, 10)}</span><span className="text-slate-500">Closed by {cashDisplayName(close.closedBy?.id, close.closedBy?.fullName || 'Manager')} · {new Date(close.closedAt).toLocaleString()}</span><CheckCircle2 className="h-4 w-4 text-emerald-600" /></div>)}</div> : <p className="px-4 py-5 text-sm text-slate-500">No closed days are available for this account.</p>}
              </div>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[970px] border-collapse text-left text-sm">
                  <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Time / reference</th><th className="px-4 py-3">Client / partner</th><th className="px-4 py-3">Type</th><th className="px-4 py-3">Asset & volume</th><th className="px-4 py-3">Rate</th><th className="px-4 py-3">Total value</th><th className="px-4 py-3">Settlement</th><th className="px-4 py-3">Actions</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {loading && <tr><td colSpan={8} className="px-4 py-12 text-center text-slate-500"><LoaderCircle className="mx-auto mb-2 h-5 w-5 animate-spin" />Loading daily trades…</td></tr>}
                    {dashboard && !trades.length && <tr><td colSpan={8} className="px-4 py-10 text-center"><p className="text-sm font-semibold text-slate-700">{query.trim() ? 'No trades match your search.' : `No trade records for ${date}.`}</p>{mayCreate && !query.trim() && <div className="mt-3"><p className="text-sm text-slate-500">Record each OTC trade as it happens. ENAKO will calculate the total and outstanding balance.</p><button onClick={onNewTrade} className="mt-4 inline-flex h-10 items-center gap-2 rounded-lg bg-emerald-600 px-4 text-sm font-bold text-white hover:bg-emerald-700"><Plus className="h-4 w-4" /> Register the first trade</button></div>}</td></tr>}
                    {!loading && trades.map(trade => <React.Fragment key={trade.id}>
                      <tr className="hover:bg-slate-50/80">
                        <td className="px-4 py-3"><div className="font-bold">{new Date(trade.tradeDate).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div><div className="mt-0.5 text-[11px] text-slate-400">{trade.reference}</div></td>
                        <td className="px-4 py-3"><div className="font-bold">{trade.counterparty}</div><div className="mt-0.5 text-[11px] text-slate-400">Registered by {cashDisplayName(trade.createdBy?.id, trade.createdBy?.name || 'Staff')}</div></td>
                        <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-[11px] font-extrabold ${trade.tradeType === 'BUY' ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-100 text-blue-800'}`}>{trade.tradeType}</span></td>
                        <td className="px-4 py-3"><span className="font-bold">{trade.asset}</span><span className="ml-1 text-slate-500">{volumeText(trade.volume)}</span></td>
                        <td className="px-4 py-3">{new Intl.NumberFormat('en-US').format(trade.rateXaf)}</td>
                        <td className="px-4 py-3 font-bold">{money(trade.totalXaf)}</td>
                        <td className="px-4 py-3"><SettlementBadge status={trade.settlementStatus} outstanding={trade.outstandingXaf} /></td>
                        <td className="px-4 py-3"><div className="flex items-center gap-1.5">
                          {mayCreate && trade.outstandingXaf > 0 && <button title={`Record a payment against ${trade.reference}`} onClick={() => { setError(''); setPaymentTarget(trade); }} className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 px-2.5 py-2 text-xs font-bold text-blue-700 hover:bg-blue-50"><Plus className="h-4 w-4" />Record payment</button>}
                          {mayVerify && trade.verificationStatus !== 'VERIFIED' && <button title="Verify trade" onClick={() => void runAction(() => verifyOtcTrade(trade.id), 'Trade verified.')} className="rounded-lg border border-emerald-200 p-2 text-emerald-700 hover:bg-emerald-50"><ShieldCheck className="h-4 w-4" /></button>}
                          <button title="Show audit trail" onClick={() => void openAudit(trade.id)} className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100"><History className="h-4 w-4" /></button>
                          {mayCorrect && <button title="Correct trade details" onClick={() => { setError(''); setCorrectionTarget(trade); }} className="rounded-lg border border-amber-200 p-2 text-amber-700 hover:bg-amber-50"><FileText className="h-4 w-4" /></button>}
                        </div></td>
                      </tr>
                      {expandedTrade === trade.id && <tr><td colSpan={8} className="bg-slate-50 px-4 py-4"><TradeDetails trade={trade} auditEvents={auditEvents} mayVerify={mayVerify} mayCorrect={mayCorrect} busy={busy} onVerifyPayment={id => void runAction(() => verifyOtcPayment(id), 'Payment evidence verified.')} onVoidPayment={async (id) => { const reason = window.prompt('Reason for voiding this payment (at least 10 characters):'); if (reason && reason.trim().length >= 10) await runAction(() => voidOtcPayment(id, reason.trim()), 'Payment voided with its audit history preserved.'); }} onReceipt={openReceipt} /></td></tr>}
                    </React.Fragment>)}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-col gap-2 border-t border-slate-100 px-4 py-3 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between"><span>{tab === 'settlements' ? `${dashboard?.unsettledTradeCount || 0} unsettled trades` : `Showing ${dashboard?.trades.length || 0} trades for ${date}`}</span><span className="flex items-center gap-1"><Clock3 className="h-3.5 w-3.5" /> Live operational records</span></div>
            </>
          )}
        </div>

        <aside className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between"><div><h2 className="font-extrabold">Trading trend</h2><p className="text-xs text-slate-500">Last 7 days · asset volume</p></div><ChartNoAxesColumnIncreasing className="h-5 w-5 text-blue-700" /></div>
            <div className="relative mt-5 flex h-36 items-end gap-2 border-b border-slate-200 px-1">
              {weekly.failed && <span role="status" className="absolute inset-x-0 top-0 bg-white/90 text-center text-xs text-amber-800">{trend.length ? 'Showing last available trend' : 'Trend unavailable. Retrying?'}</span>}
              {!weekly.failed && !weekly.loading && maxVolume === 0 && <span className="absolute inset-0 grid place-items-center text-sm text-slate-500">No trades in these 7 days</span>}
              {trend.map(item => <div key={item.date} className="flex h-full flex-1 items-end justify-center gap-1" title={`${item.date}: bought ${volumeText(item.bought)}, sold ${volumeText(item.sold)}`}>
                <div className="w-3 rounded-t motion-safe:transition-[height] motion-safe:duration-500 bg-blue-600" style={{ height: `${item.bought > 0 ? Math.max(1, item.bought / maxVolume * 100) : 0}%` }} />
                <div className="w-3 rounded-t motion-safe:transition-[height] motion-safe:duration-500 bg-cyan-500" style={{ height: `${item.sold > 0 ? Math.max(1, item.sold / maxVolume * 100) : 0}%` }} />
              </div>)}
            </div>
            <div className="mt-2 grid grid-cols-7 gap-2 px-1 text-center text-[10px] text-slate-500">{trend.map(item => <span key={item.date}>{new Date(`${item.date}T12:00:00`).toLocaleDateString([], { weekday: 'short' })}</span>)}</div>
            <div className="mt-4 flex gap-4 text-xs font-semibold text-slate-600"><span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-blue-600" />Bought</span><span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-cyan-500" />Sold</span></div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center gap-2"><Wallet className="h-5 w-5 text-amber-600" /><h2 className="font-extrabold">Open balances</h2></div>
            <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-slate-500">Clients owe ENAKO</p><p className="mt-1 text-xl font-extrabold text-amber-700">{money(dashboard?.outstandingReceivableXaf || 0)}</p>
            <div className="my-4 border-t border-slate-100" />
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">ENAKO owes counterparties</p><p className="mt-1 text-xl font-extrabold text-rose-700">{money(dashboard?.outstandingPayableXaf || 0)}</p>
            <p className="mt-3 text-xs text-slate-500">Across {dashboard?.unsettledTradeCount || 0} open trades through {date}.</p>
          </div>
          <div className="rounded-2xl border border-blue-100 bg-blue-50 p-4 text-sm text-blue-900"><div className="flex items-center gap-2 font-extrabold"><ShieldCheck className="h-4 w-4" /> Record integrity</div><p className="mt-2 leading-5 text-blue-800">Payments remain attached to their original trade. Corrections, verification, receipts, and day close actions are logged with the staff account and time.</p></div>
        </aside>
      </div>


      {paymentTarget && <PaymentForm trade={paymentTarget} busy={busy} error={error} onClose={() => setPaymentTarget(null)} onSave={async (data, receipt) => {
        const saved = await runAction(() => createOtcPayment(paymentTarget.id, data, receipt), 'Payment recorded against its original trade.'); if (saved) setPaymentTarget(null); return saved;
      }} />}
      {correctionTarget && <CorrectionForm trade={correctionTarget} busy={busy} error={error} onClose={() => setCorrectionTarget(null)} onSave={async data => {
        const saved = await runAction(() => correctOtcTrade(correctionTarget.id, data), 'Trade correction saved to the audit trail.'); if (saved) setCorrectionTarget(null); return saved;
      }} onVoid={async () => {
        const reason = window.prompt('Reason for voiding this trade (at least 10 characters):');
        if (reason && reason.trim().length >= 10) { const saved = await runAction(() => voidOtcTrade(correctionTarget.id, reason.trim()), 'Trade voided; its history is preserved.'); if (saved) setCorrectionTarget(null); }
      }} />}
      {receiptPreview && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/70 p-3" role="dialog" aria-modal="true"><div className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"><div className="flex items-center justify-between border-b px-4 py-3"><div className="flex items-center gap-2 font-bold"><FileText className="h-4 w-4 text-blue-700" />{receiptPreview.fileName}</div><button onClick={() => { URL.revokeObjectURL(receiptPreview.url); setReceiptPreview(null); }} className="rounded-lg p-2 hover:bg-slate-100" aria-label="Close"><X className="h-5 w-5" /></button></div><div className="min-h-[60vh] flex-1 bg-slate-100 p-3">{receiptPreview.mimeType.startsWith('image/') ? <img src={receiptPreview.url} alt="Payment receipt" className="mx-auto max-h-[76vh] max-w-full object-contain" /> : <iframe src={receiptPreview.url} title="Payment receipt PDF" className="h-[76vh] w-full rounded-lg bg-white" />}</div><div className="flex justify-end border-t p-3"><a href={receiptPreview.url} download={receiptPreview.fileName} className="flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-bold text-white"><Download className="h-4 w-4" />Download receipt</a></div></div></div>}
    </section>
  );
};

const Metric: React.FC<{ title: string; value: string; tone: string; icon: React.ReactNode }> = ({ title, value, tone, icon }) => {
  const tones: Record<string, string> = { blue: 'from-blue-700 to-blue-600', cyan: 'from-cyan-700 to-cyan-500', navy: 'from-slate-900 to-blue-950', violet: 'from-violet-700 to-purple-700' };
  return <div className={`flex min-h-28 items-center justify-between rounded-2xl bg-gradient-to-br ${tones[tone]} p-4 text-white shadow-sm`}><div className="min-w-0"><p className="text-xs font-semibold text-white/80">{title}</p><p className="mt-2 truncate text-xl font-extrabold sm:text-2xl">{value}</p></div><span className="ml-2 opacity-90 [&_svg]:h-9 [&_svg]:w-9">{icon}</span></div>;
};
const BalanceCard: React.FC<{ label: string; value: string; description: string; tone: string }> = ({ label, value, description, tone }) => <div className={`rounded-xl border p-4 ${tone === 'amber' ? 'border-amber-200 bg-amber-50' : 'border-rose-200 bg-rose-50'}`}><p className="text-xs font-bold uppercase tracking-wide text-slate-600">{label}</p><p className={`mt-2 text-2xl font-extrabold ${tone === 'amber' ? 'text-amber-800' : 'text-rose-800'}`}>{value}</p><p className="mt-1 text-xs text-slate-500">{description}</p></div>;
const SmallStat: React.FC<{ label: string; value: string }> = ({ label, value }) => <div className="rounded-xl border border-slate-200 p-3"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-lg font-extrabold">{value}</p></div>;

const SettlementBadge: React.FC<{ status: string; outstanding: number }> = ({ status, outstanding }) => {
  const style = status === 'SETTLED' ? 'bg-emerald-100 text-emerald-800' : status === 'PARTIALLY_PAID' ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800';
  return <span className={`inline-flex flex-col rounded-lg px-2 py-1 text-[11px] font-extrabold ${style}`}><span>{status === 'PARTIALLY_PAID' ? 'Partially paid' : status === 'UNPAID' ? 'Unpaid' : 'Settled'}</span>{outstanding > 0 && <span className="font-semibold">{money(outstanding)} due</span>}</span>;
};

const TradeDetails: React.FC<{ trade: CashOtcTrade; auditEvents: any[]; mayVerify: boolean; mayCorrect: boolean; busy: boolean; onVerifyPayment: (id: string) => void; onVoidPayment: (id: string) => void; onReceipt: (url: string, action: 'view' | 'download', reference: string) => void }> = ({ trade, auditEvents, mayVerify, mayCorrect, busy, onVerifyPayment, onVoidPayment, onReceipt }) => (
  <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-extrabold">Payments & evidence</h3><span className="text-xs text-slate-500">Total {money(trade.totalXaf)} · Paid {money(trade.paidXaf)}</span></div>
      {trade.payments.length ? trade.payments.map(payment => <div key={payment.id} className="rounded-xl border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-bold">{payment.direction === 'RECEIVED' ? 'Received' : 'Paid'} · {money(payment.amountXaf)}</p><p className="mt-1 text-xs text-slate-500">{payment.reference} · {payment.method.replace('_', ' ')} · {localDateTime(payment.paidAt)}</p><p className="mt-1 text-xs text-slate-500">Entered by {cashDisplayName(payment.createdBy?.id, payment.createdBy?.name || 'Staff')} · evidence {payment.verificationStatus.toLowerCase()}</p></div>
          <div className="flex flex-wrap gap-1.5">{payment.receiptUrl && <><button onClick={() => onReceipt(payment.receiptUrl!, 'view', payment.reference)} className="flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-bold text-blue-700"><Eye className="h-3.5 w-3.5" />View</button><button onClick={() => onReceipt(payment.receiptUrl!, 'download', payment.reference)} className="flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-bold"><Download className="h-3.5 w-3.5" />Download</button></>}
            {mayVerify && payment.verificationStatus !== 'VERIFIED' && <button disabled={busy} onClick={() => onVerifyPayment(payment.id)} className="flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1.5 text-xs font-bold text-white"><ShieldCheck className="h-3.5 w-3.5" />Verify</button>}
            {mayCorrect && !payment.voidedAt && <button disabled={busy} onClick={() => onVoidPayment(payment.id)} className="flex items-center gap-1 rounded-lg bg-rose-50 px-2 py-1.5 text-xs font-bold text-rose-700"><Ban className="h-3.5 w-3.5" />Void</button>}
          </div></div>{payment.voidedAt && <p className="mt-2 text-xs font-semibold text-rose-700">Voided: {payment.voidReason}</p>}
      </div>) : <p className="rounded-xl border border-dashed border-slate-300 bg-white p-4 text-sm text-slate-500">No payment has been recorded yet.</p>}
    </div>
    <div className="rounded-xl border border-slate-200 bg-white p-3">
      <h3 className="mb-3 flex items-center gap-2 font-extrabold"><History className="h-4 w-4 text-blue-700" />Audit trail</h3>
      {auditEvents.length ? <div className="max-h-64 space-y-3 overflow-y-auto">{auditEvents.map(event => <div key={event.id} className="border-l-2 border-blue-200 pl-3"><p className="text-sm font-bold">{String(event.action).replace(/_/g, ' ').toLowerCase()}</p><p className="text-xs text-slate-500">{cashDisplayName(event.actor?.id, event.actor?.fullName || 'Staff')} · {new Date(event.createdAt).toLocaleString()}</p>{event.reason && <p className="mt-1 text-xs text-slate-600">Reason: {event.reason}</p>}</div>)}</div> : <p className="text-sm text-slate-500">Open history to load this trade’s changes and payment events.</p>}
      <p className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-500">Trade verification: <b>{trade.verificationStatus}</b>{trade.verifiedBy ? ` · ${cashDisplayName(trade.verifiedBy.id, trade.verifiedBy.name)}` : ''}</p>
    </div>
  </div>
);

const Modal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-3" role="dialog" aria-modal="true"><div className="max-h-[94vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white shadow-2xl"><div className="sticky top-0 z-10 flex items-center justify-between border-b bg-white px-5 py-4"><div><h2 className="text-lg font-extrabold">{title}</h2><p className="text-xs text-slate-500">Cash · Daily Trade Operations</p></div><button type="button" onClick={onClose} className="rounded-lg p-2 hover:bg-slate-100" aria-label="Close dialog"><X className="h-5 w-5" /></button></div>{children}</div></div>;
const Field: React.FC<{ label: string; children: React.ReactNode; wide?: boolean }> = ({ label, children, wide }) => <label className={`block space-y-1.5 ${wide ? 'sm:col-span-2' : ''}`}><span className="text-xs font-bold text-slate-600">{label}</span>{children}</label>;
const fieldClass = 'h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100';

export const NewTradePage: React.FC<{ userName: string; initialType: 'BUY' | 'SELL'; onClose: () => void; onSaved: () => void }> = ({ userName, initialType, onClose, onSaved }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [type, setType] = useState<'BUY' | 'SELL'>(initialType);
  const [asset, setAsset] = useState('USDT');
  const [volume, setVolume] = useState(''); const [rate, setRate] = useState(''); const [initialPaid, setInitialPaid] = useState('0');
  const calculatedTotal = Number(volume || 0) * Number(rate || 0);
  const total = Number.isFinite(calculatedTotal) ? Math.round((calculatedTotal + Number.EPSILON) * 100) / 100 : 0;
  const firstPayment = Number(initialPaid || 0);
  const outstanding = Math.round(Math.max(0, total - firstPayment) * 100) / 100;
  const hasFirstPayment = firstPayment > 0;
  const settlementLabel = total <= 0 ? 'Enter volume and rate' : outstanding === 0 ? 'Settled' : firstPayment === 0 ? 'Unpaid' : 'Partially paid';
  useEffect(() => setType(initialType), [initialType]);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    const data = Object.fromEntries([...form.entries()].filter(([key]) => key !== 'receipt').map(([key, value]) => [key, String(value)]));
    const file = form.get('receipt');
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await createOtcTrade(data, file instanceof File && file.size ? file : undefined);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Trade could not be saved.');
      setBusy(false);
    }
  };
  return <section className="mx-auto max-w-4xl space-y-5 text-slate-900">
    <button type="button" disabled={busy} onClick={onClose} className="inline-flex items-center gap-2 text-sm font-semibold text-blue-700 hover:underline"><ArrowLeft className="h-4 w-4" />Back to trades</button>
    <header>
      <h1 className="text-3xl font-extrabold tracking-tight">New trade</h1>
      <p className="mt-1 text-sm text-slate-600">Registered by {userName || 'you'}. A reference will be assigned when you save.</p>
    </header>
    <form onSubmit={event => void submit(event)} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-7">
    <h2 className="text-lg font-bold">Trade details</h2>
    {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">{error} Your entries are still here; correct the issue and save again.</div>}
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Date and time"><input className={fieldClass} name="tradeDate" type="datetime-local" defaultValue={dateTimeInput()} /></Field>
      <Field label="Transaction type"><select className={fieldClass} name="tradeType" value={type} onChange={event => setType(event.target.value as 'BUY' | 'SELL')}><option value="BUY">BUY</option><option value="SELL">SELL</option></select></Field>
      <Field label="Client / counterparty"><input className={fieldClass} name="counterparty" required maxLength={200} placeholder="Client or business name" /></Field>
      <Field label="Asset"><select className={fieldClass} name="asset" required value={asset} onChange={event => setAsset(event.target.value)}>{OTC_ASSETS.map(code => <option key={code} value={code}>{code}</option>)}</select></Field>
      <Field label="Volume"><input className={fieldClass} name="volume" required type="number" min="0.00000001" step="0.00000001" value={volume} onChange={event => setVolume(event.target.value)} /></Field>
      <Field label="Rate (XAF)"><input className={fieldClass} name="rateXaf" required type="number" min="0.0001" step="0.0001" value={rate} onChange={event => setRate(event.target.value)} /></Field>
      <div className="rounded-xl bg-blue-50 p-3"><p className="text-xs font-semibold text-blue-700">Total value · calculated automatically</p><p className="mt-1 text-lg font-extrabold text-blue-950">{money(total)}</p></div>
      <div className="rounded-xl bg-amber-50 p-3"><p className="text-xs font-semibold text-amber-700">Balance after this payment</p><p className="mt-1 text-lg font-extrabold text-amber-950">{money(outstanding)}</p><p className="mt-1 text-xs font-semibold text-amber-800">{settlementLabel}</p></div>
    </div>
    <div className="border-t border-slate-100 pt-4"><h3 className="font-extrabold">Payment received or paid now <span className="text-xs font-medium text-slate-500">(optional)</span></h3><p className="mb-3 mt-1 text-xs text-slate-500">Any amount entered here is saved as a payment attached to this trade.</p><div className="grid gap-4 sm:grid-cols-2">
      <Field label={type === 'SELL' ? 'Amount received (XAF)' : 'Amount paid (XAF)'}><input className={fieldClass} name="initialPaymentAmount" type="number" min="0" max={total > 0 ? total : undefined} step="0.01" value={initialPaid} onChange={event => setInitialPaid(event.target.value)} /></Field>
      <Field label="Payment method"><select className={fieldClass} name="initialPaymentMethod" required={hasFirstPayment} disabled={!hasFirstPayment} defaultValue=""><option value="">{hasFirstPayment ? 'Select method' : 'Enter a payment amount first'}</option><option value="BANK_TRANSFER">Bank transfer</option><option value="MOBILE_MONEY">Mobile money</option><option value="CASH">Cash</option><option value="CRYPTO">Crypto</option><option value="OTHER">Other</option></select></Field>
      <Field label="Payment reference"><input className={fieldClass} name="initialPaymentReference" maxLength={200} placeholder="Bank / transaction reference" disabled={!hasFirstPayment} /></Field>
      <Field label="Payment date and time"><input className={fieldClass} name="initialPaymentDate" type="datetime-local" defaultValue={dateTimeInput()} disabled={!hasFirstPayment} /></Field>
      <Field label="Receipt image or PDF" wide><input className={`${fieldClass} py-2`} name="receipt" type="file" accept="application/pdf,image/png,image/jpeg,image/webp" disabled={!hasFirstPayment} /><span className="block text-[11px] text-slate-500">Attach evidence to an initial payment. It remains stored with the trade.</span></Field>
    </div></div>
    <Field label="Additional notes" wide><textarea className="min-h-20 w-full rounded-lg border border-slate-200 p-3 text-sm outline-none focus:border-blue-500" name="notes" maxLength={2000} placeholder="Optional trade details" /></Field>
    <div className="flex justify-end gap-2 border-t border-slate-100 pt-4"><button type="button" disabled={busy} onClick={onClose} className="rounded-lg border px-4 py-2.5 text-sm font-bold">Cancel</button><button disabled={busy} type="submit" className="rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save trade'}</button></div>
  </form></section>;
};

const PaymentForm: React.FC<{ trade: CashOtcTrade; busy: boolean; error: string; onClose: () => void; onSave: (data: Record<string, string>, receipt?: File) => Promise<boolean> }> = ({ trade, busy, error, onClose, onSave }) => {
  const [amount, setAmount] = useState('');
  const remaining = Math.round(Math.max(0, trade.outstandingXaf - Number(amount || 0)) * 100) / 100;
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    const data = Object.fromEntries([...form.entries()].filter(([key]) => key !== 'receipt').map(([key, value]) => [key, String(value)]));
    const file = form.get('receipt'); await onSave(data, file instanceof File && file.size ? file : undefined);
  };
  return <Modal title="Record a payment" onClose={onClose}><form onSubmit={event => void submit(event)} className="space-y-4 p-5">
    {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">{error} This trade is unchanged; correct the issue and try again.</div>}
    <div className="rounded-xl bg-slate-50 p-4 text-sm"><p className="font-extrabold">{trade.reference} · {trade.counterparty}</p><p className="mt-1 text-slate-600">{trade.tradeType === 'SELL' ? 'Money received from client' : 'Money paid to counterparty'} · {money(trade.outstandingXaf)} outstanding</p></div>
    <div className="grid gap-4 sm:grid-cols-2"><Field label="Payment amount (XAF)"><input className={fieldClass} name="amountXaf" type="number" required min="0.01" max={trade.outstandingXaf} step="0.01" value={amount} onChange={event => setAmount(event.target.value)} /></Field><Field label="Payment method"><select className={fieldClass} name="method" required defaultValue=""><option value="" disabled>Select method</option><option value="BANK_TRANSFER">Bank transfer</option><option value="MOBILE_MONEY">Mobile money</option><option value="CASH">Cash</option><option value="CRYPTO">Crypto</option><option value="OTHER">Other</option></select></Field><Field label="Payment date and time"><input className={fieldClass} type="datetime-local" name="paidAt" defaultValue={dateTimeInput()} /></Field><Field label="Payment reference"><input className={fieldClass} name="transactionReference" maxLength={200} /></Field><Field label="Receipt image or PDF" wide><input className={`${fieldClass} py-2`} type="file" name="receipt" accept="application/pdf,image/png,image/jpeg,image/webp" /></Field></div>
    <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3"><span className="text-sm font-semibold text-amber-900">Balance remaining after payment</span><span className="text-base font-extrabold text-amber-950">{money(remaining)}</span></div>
    <p className="text-xs text-slate-500">The payment and receipt are added to {trade.reference}; the original trade is not replaced. Your signed-in account and the time are recorded automatically.</p>
    <div className="flex justify-end gap-2 border-t pt-4"><button type="button" onClick={onClose} className="rounded-lg border px-4 py-2.5 text-sm font-bold">Cancel</button><button disabled={busy} className="rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save payment'}</button></div>
  </form></Modal>;
};

const CorrectionForm: React.FC<{ trade: CashOtcTrade; busy: boolean; error: string; onClose: () => void; onSave: (data: Record<string, unknown>) => Promise<boolean>; onVoid: () => void }> = ({ trade, busy, error, onClose, onSave, onVoid }) => {
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    const data: Record<string, unknown> = Object.fromEntries([...form.entries()].map(([key, value]) => [key, String(value)]));
    await onSave(data);
  };
  return <Modal title="Correct trade details" onClose={onClose}><form onSubmit={event => void submit(event)} className="space-y-4 p-5">
    {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">{error} The original trade remains unchanged.</div>}
    <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Changes are recorded with your account, timestamp, original values, and correction reason.</div>
    <div className="grid gap-4 sm:grid-cols-2"><Field label="Date and time"><input className={fieldClass} name="tradeDate" type="datetime-local" defaultValue={dateTimeInput(new Date(trade.tradeDate))} /></Field><Field label="Type"><select className={fieldClass} name="tradeType" defaultValue={trade.tradeType}><option value="BUY">BUY</option><option value="SELL">SELL</option></select></Field><Field label="Client / counterparty"><input className={fieldClass} name="counterparty" required defaultValue={trade.counterparty} /></Field><Field label="Asset"><select className={fieldClass} name="asset" required defaultValue={trade.asset}>{!OTC_ASSETS.includes(trade.asset) && <option value={trade.asset}>{trade.asset} (existing)</option>}{OTC_ASSETS.map(code => <option key={code} value={code}>{code}</option>)}</select></Field><Field label="Volume"><input className={fieldClass} name="volume" type="number" step="0.00000001" min="0.00000001" required defaultValue={trade.volume} /></Field><Field label="Rate (XAF)"><input className={fieldClass} name="rateXaf" type="number" step="0.0001" min="0.0001" required defaultValue={trade.rateXaf} /></Field><Field label="Notes" wide><textarea className="min-h-20 w-full rounded-lg border p-3 text-sm" name="notes" defaultValue={trade.notes || ''} /></Field><Field label="Reason for correction" wide><textarea className="min-h-20 w-full rounded-lg border border-amber-300 p-3 text-sm" name="reason" required minLength={10} maxLength={1000} /></Field></div>
    <div className="flex flex-wrap justify-between gap-2 border-t pt-4"><button type="button" onClick={onVoid} className="flex items-center gap-2 rounded-lg bg-rose-50 px-3 py-2.5 text-sm font-bold text-rose-700"><Ban className="h-4 w-4" />Void trade</button><div className="flex gap-2"><button type="button" onClick={onClose} className="rounded-lg border px-4 py-2.5 text-sm font-bold">Cancel</button><button disabled={busy} className="rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save correction'}</button></div></div>
  </form></Modal>;
};
