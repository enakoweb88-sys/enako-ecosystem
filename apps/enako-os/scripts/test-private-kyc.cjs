'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const ts = require('typescript');

function fixture() {
  const calls = [], revoked = [], clicks = [];
  let cleanup, state;
  const source = fs.readFileSync(path.join(__dirname, '../src/lib/private-documents.ts'), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports,
    require(name) {
      if (name === 'react') return {
        useState() { return [state, value => { state = value; }]; },
        useEffect(effect) { cleanup ||= effect(); },
      };
      return { async apiRequest(...args) { calls.push(args); return new Blob(['synthetic'], { type: 'application/pdf' }); } };
    },
    URL: { createObjectURL: () => 'blob:synthetic', revokeObjectURL: value => revoked.push(value) },
    window: {
      alert: message => assert.fail(message),
      document: { createElement() { return { click() { clicks.push([this.href, this.download]); } }; } },
      setTimeout: callback => callback(),
    },
  });
  return { ...exports, calls, revoked, clicks, cleanup: () => cleanup() };
}

const doc = { id: 'fixture-document', fileName: 'synthetic.pdf', fileUrl: 'https://external.example.invalid/legacy' };

test('download uses authenticated client with submission context and releases its blob URL', async () => {
  const f = fixture();
  await f.downloadPrivateKyc(doc, 'fixture-submission');
  assert.equal(f.calls[0][0], '/kyc/submissions/fixture-submission/documents/fixture-document/file');
  assert.equal(f.calls[0][1].cache, 'no-store');
  assert.equal(f.calls[0][2], 'blob');
  assert.deepEqual(f.clicks, [['blob:synthetic', 'synthetic.pdf']]);
  assert.deepEqual(f.revoked, ['blob:synthetic']);
  await assert.rejects(f.privateKycBlob(doc), /authorized retrieval link/);
  assert.equal(f.calls.length, 1);
});

test('preview returns a typed blob URL for the selected document and revokes it on cleanup', async () => {
  const f = fixture();
  f.usePrivateKycDocument(doc, 'fixture-submission');
  await new Promise(setImmediate);
  assert.equal(f.usePrivateKycDocument(doc, 'fixture-submission').type, 'application/pdf');
  assert.equal(f.usePrivateKycDocument(doc, 'other-submission').url, '');
  f.cleanup();
  assert.deepEqual(f.revoked, ['blob:synthetic']);
});

test('Cash KYC uses the Cash bearer header, abort signal and exact same-origin file route', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../../cash/src/api/cashApi.ts'), 'utf8')
    .replace('import.meta', 'fixtureImportMeta');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const exports = {};
  const calls = [];
  const base = 'https://cash.example.invalid';
  vm.runInNewContext(outputText, {
    exports, URL, fixtureImportMeta: { env: { VITE_API_URL: base + '/api/v1' } },
    sessionStorage: { getItem: () => 'synthetic-token' },
    async fetch(...args) { calls.push(args); return new Response(new Blob(['synthetic'])); },
  });
  const route = '/api/v1/cash-collections/documents/fixture-file';
  const signal = new AbortController().signal;
  assert.equal(await (await exports.fetchKycDocument(route, signal)).text(), 'synthetic');
  assert.equal(calls[0][0], base + route);
  assert.equal(calls[0][1].headers.Authorization, 'Bearer synthetic-token');
  assert.equal(calls[0][1].signal, signal);
  assert.equal(calls[0][1].cache, 'no-store');
  await assert.rejects(exports.fetchKycDocument('https://external.example.invalid' + route));
  await assert.rejects(exports.fetchKycDocument(route + '?token=synthetic'));
  await assert.rejects(exports.fetchKycDocument('/api/v1/files/private/fixture-file'));
  assert.equal(calls.length, 1);
});
