import { build } from 'esbuild';
import Module from 'node:module';
import path from 'node:path';

// Render the loaded page, not just its loading spinner: the original crash
// happened only after the finance requests finished.
const source = `
import assert from 'node:assert/strict';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { FinanceDashboardView } from './src/pages/dashboards/FinanceDashboard';
import { emptyFinanceDashboard } from './src/lib/finance-dashboard';
import { WorkspaceErrorBoundary } from './src/components/WorkspaceErrorBoundary';
import { AuthProvider } from './src/lib/auth';
import Dashboard from './src/pages/Dashboard';
import DashboardLayout from './src/layouts/DashboardLayout';
import { dismissHeaderItems, loadHeaderDismissals } from './src/lib/header-dismissals';
import DocumentLibrary from './src/pages/DocumentLibrary';
import EngineeringWorkspace from './src/pages/EngineeringWorkspace';
import { ApiError, apiRequest } from './src/lib/api/core';
import { ConnectionError } from './src/lib/api/connection-error';

const data = emptyFinanceDashboard();
data.banking = [{ name: 'Company bank', bank: 'Bank', accountNo: '123', balance: '1500', currency: 'XAF' }, { name: 'USD bank', balance: '50', currency: 'USD' }];
data.budget = [{ category: 'Operations', budget: 0, actual: 0 }];
data.invoices = { summary: { paid: 250 }, recent: [{ id: 'invoice', client: 'Client', amount: 250, status: 'Paid' }] };
for (const scenario of [
  { data }, { data: emptyFinanceDashboard() },
  { data, error: 'Bank accounts could not be loaded' }, { data, loading: true },
]) {
  const html = renderToString(<FinanceDashboardView {...scenario} onRefresh={() => {}} />);
  assert.ok(html.includes('Mobile Money Floats &amp; Bank Accounts'));
  assert.ok(html.includes('Refresh'));
  assert.ok(!html.includes('NaN')); assert.ok(!html.includes('Infinity'));
  if (scenario.error) assert.ok(html.includes('role="alert"'));
}
const loaded = renderToString(<FinanceDashboardView data={data} onRefresh={() => {}} />);
assert.ok(loaded.includes('1,500 FCFA / 50 USD'));
assert.ok(loaded.includes('Client'));
console.log('PASS: loaded, empty, loading and failed-section finance screens render; currency totals remain separate.');

globalThis.window = { location: { hash: '' }, addEventListener: () => {}, removeEventListener: () => {} };
for (const department of ['Finance', { name: 'Finance' }, null]) {
  const user = { id: 'accountant', email: 'accountant@example.test', fullName: 'Accountant', role: 'EMPLOYEE', title: 'Accountant', department };
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: key => key === 'enako_user' ? JSON.stringify(user) : null } });
  const html = renderToString(<AuthProvider><MemoryRouter initialEntries={['/app/dashboard']}>
    <Routes><Route path="/app" element={<DashboardLayout />}><Route path="dashboard" element={<Dashboard />} /></Route></Routes>
  </MemoryRouter></AuthProvider>);
  assert.ok(html.includes('Finance, Treasury &amp; Liquidity Control'));
  assert.ok(html.includes('Loading finance dashboard'));
  assert.ok(!html.includes('Human Resource'));
}
console.log('PASS: accountant login profiles route through the actual dashboard and sidebar for current and older sessions.');

const cto = { id: 'cto', email: 'cto@example.test', fullName: 'CTO', role: 'CTO', department: 'Engineering' };
Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: key => key === 'enako_user' ? JSON.stringify(cto) : null } });
const ctoHtml = renderToString(<AuthProvider><MemoryRouter initialEntries={['/app/dashboard']}>
  <Routes><Route path="/app" element={<DashboardLayout />}><Route path="dashboard" element={<Dashboard />} /></Route></Routes>
</MemoryRouter></AuthProvider>);
for (const label of ['Finance', 'Operations', 'Messages', 'Websites', 'Engineering', 'Docs', 'Security']) {
  assert.ok(ctoHtml.includes('title="' + label + '"'), 'CTO sidebar missing ' + label);
}
assert.ok(ctoHtml.includes('Passwords and Keys'));
assert.ok(!ctoHtml.includes('title="Human Resources"'));
const engineeringHtml = renderToString(<EngineeringWorkspace section="systems" />);
assert.ok(engineeringHtml.includes('Systems &amp; Deployments'));
assert.ok(engineeringHtml.includes('Add system'));
const libraryHtml = renderToString(<AuthProvider><MemoryRouter><DocumentLibrary /></MemoryRouter></AuthProvider>);
assert.ok(libraryHtml.includes('Write a document'));
assert.ok(libraryHtml.includes('Upload a file'));

const ctoProfile = { id: 'cto-profile', email: 'cto@example.test', fullName: 'CTO', role: 'CTO', title: 'Field Marketing' };
Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: key => key === 'enako_user' ? JSON.stringify(ctoProfile) : null } });
const ctoFinance = renderToString(<AuthProvider><MemoryRouter initialEntries={['/app/subscriptions']}>
  <Routes><Route path="/app" element={<DashboardLayout />}><Route path="subscriptions" element={<p>Subscriptions workspace</p>} /></Route></Routes>
</MemoryRouter></AuthProvider>);
for (const label of ['Finance', 'Operations', 'Messages', 'Marketing', 'Websites', 'Docs', 'Security']) {
  assert.ok(ctoFinance.includes('title="' + label + '"'), 'CTO sidebar is missing ' + label);
}
assert.ok(ctoFinance.includes('href="/app/subscriptions"'));
assert.ok(!ctoFinance.includes('title="Human Resources"'));
console.log('PASS: CTO sees Operations and Subscriptions without Human Resources.');

const headerStorage = new Map();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: key => headerStorage.get(key) ?? null, setItem: (key, value) => headerStorage.set(key, value) } });
dismissHeaderItems('cto-profile', 'broadcast', ['old-broadcast']);
dismissHeaderItems('cto-profile', 'alert', ['old-alert']);
assert.deepEqual(loadHeaderDismissals('cto-profile', 'broadcast'), ['old-broadcast']);
assert.deepEqual(loadHeaderDismissals('cto-profile', 'alert'), ['old-alert']);
assert.deepEqual(loadHeaderDismissals('other-user', 'broadcast'), []);
assert.ok(!loadHeaderDismissals('cto-profile', 'alert').includes('new-alert'));
console.log('PASS: dismissed header items stay hidden for their account and do not suppress new items.');

const boundary = new WorkspaceErrorBoundary({ children: <p>Dashboard content</p> });
assert.equal(renderToString(boundary.render()), '<p>Dashboard content</p>');
boundary.state = WorkspaceErrorBoundary.getDerivedStateFromError();
const fallback = renderToString(boundary.render());
assert.ok(fallback.includes('Reload page')); assert.ok(fallback.includes('role="alert"'));
console.log('PASS: unexpected render errors have a visible recovery screen.');

async function testConnectionFailures() {
  const session = new Map([['enako_access_token', 'access'], ['enako_refresh_token', 'refresh']]);
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: key => session.get(key), removeItem: key => session.delete(key),
  } });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false } });
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(apiRequest('/employees'), error => error instanceof ConnectionError && error.message.includes('You’re offline'));

  navigator.onLine = true;
  globalThis.fetch = async url => {
    if (url.endsWith('/auth/refresh')) throw new TypeError('Failed to fetch');
    return new Response(null, { status: 401 });
  };
  await assert.rejects(apiRequest('/employees'), error => error instanceof ConnectionError && error.message.includes('Check your internet connection'));
  assert.equal(session.get('enako_refresh_token'), 'refresh');

  globalThis.fetch = async () => new Response(JSON.stringify({ message: 'Service unavailable' }), { status: 503 });
  await assert.rejects(apiRequest('/employees'), error => error instanceof ApiError && error.status === 503 && error.message === 'Service unavailable');
  console.log('PASS: offline requests show connection guidance, interrupted refresh preserves the session, and HTTP errors retain their message.');
}
testConnectionFailures().catch(error => { console.error(error); process.exitCode = 1; });
`;
const result = await build({ stdin: { contents: source, resolveDir: process.cwd(), loader: 'tsx' }, bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external', jsx: 'automatic', define: { 'import.meta.env': '{}' } });
const filename = path.join(process.cwd(), 'finance-dashboard-test.cjs');
const compiled = new Module(filename);
compiled.filename = filename;
compiled.paths = Module._nodeModulePaths(process.cwd());
compiled._compile(result.outputFiles[0].text, filename);
