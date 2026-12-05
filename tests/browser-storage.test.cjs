const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
require.extensions['.ts'] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
const values = new Map();
global.window = { localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) } };
global.document = { baseURI: 'https://example.github.io/poker/' };
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
const { pokerStateFetch } = require('../app/browser-storage.ts');

test('reset preserves recovery, advances revision and rejects stale writes', async () => {
  global.document.baseURI = 'https://example.github.io/reset/';
  const { storageKey, readSaveBackup, resetSaveState } = require('../app/browser-storage.ts');
  const key = storageKey();
  const state = { version: 2, career: { balance: 123 } };
  values.set(key, JSON.stringify({ state, updatedAt: 12 }));
  values.set(`poker-local-save:local:${key}`, JSON.stringify(state));
  const expected = readSaveBackup();
  await resetSaveState(expected);
  const result = await (await pokerStateFetch('')).json();
  assert.equal(result.state, null);
  assert.equal(result.reset, true);
  assert.ok(result.updatedAt > 12);
  assert.deepEqual(JSON.parse(values.get(`poker-before-import:${key}`)).primary, expected.primary);
  const stale = await pokerStateFetch('', { method: 'PUT', headers: { 'x-save-revision': '12' }, body: JSON.stringify(state) });
  assert.equal(stale.status, 409);
  await assert.rejects(() => resetSaveState(expected));
  global.document.baseURI = 'https://example.github.io/poker/';
});

test('reset refuses to overwrite a save if its recovery backup cannot be preserved', async () => {
  global.document.baseURI = 'https://example.github.io/reset-full/';
  const { storageKey, readSaveBackup, resetSaveState } = require('../app/browser-storage.ts');
  const key = storageKey();
  const old = JSON.stringify({ state: { version: 2, career: { balance: 55 } }, updatedAt: 7 });
  values.set(key, old);
  const setItem = window.localStorage.setItem;
  window.localStorage.setItem = () => { throw new Error('quota'); };
  try { await assert.rejects(() => resetSaveState(readSaveBackup())); }
  finally { window.localStorage.setItem = setItem; }
  assert.equal(values.get(key), old);
  global.document.baseURI = 'https://example.github.io/poker/';
});

test('quota-limited reset requires an explicit choice and still rejects stale saves', async () => {
  global.document.baseURI = 'https://example.github.io/reset-quota/';
  const { storageKey, readSaveBackup, resetSaveState } = require('../app/browser-storage.ts');
  const key = storageKey();
  const old = JSON.stringify({ state: { version: 2, career: { balance: 55 } }, updatedAt: 7 });
  values.set(key, old);
  const expected = readSaveBackup();
  const setItem = window.localStorage.setItem;
  window.localStorage.setItem = (itemKey, value) => {
    if (itemKey.startsWith('poker-before-import:')) throw new DOMException('Full', 'QuotaExceededError');
    setItem(itemKey, value);
  };
  try {
    await assert.rejects(() => resetSaveState(expected), { name: 'ResetBackupQuotaExceeded' });
    assert.equal(values.get(key), old);
    values.set(key, JSON.stringify({ state: { version: 2, career: { balance: 60 } }, updatedAt: 8 }));
    await assert.rejects(() => resetSaveState(expected, true), /其他分頁/);
    values.set(key, old);
    await resetSaveState(expected, true);
    const result = await (await pokerStateFetch('')).json();
    assert.equal(result.reset, true);
    assert.equal(result.state, null);
    assert.equal((await pokerStateFetch('', { method: 'PUT', headers: { 'x-save-revision': '7' }, body: JSON.stringify({ version: 2, career: {} }) })).status, 409);
  } finally { window.localStorage.setItem = setItem; global.document.baseURI = 'https://example.github.io/poker/'; }
});

test('local save survives reload, accepts large history, and rejects stale tabs', async () => {
  const first = await (await pokerStateFetch('/api/poker-state')).json();
  assert.equal(first.state, null);
  const state = { version: 2, career: { balance: 3000 }, history: '牌'.repeat(40_000) };
  const put = revision => pokerStateFetch('/api/poker-state', { method: 'PUT', headers: { 'x-save-revision': String(revision) }, body: JSON.stringify(state) });
  const result = await put(0);
  assert.equal(result.status, 200);
  const { updatedAt } = await result.json();
  const restored = await (await pokerStateFetch('/api/poker-state')).json();
  assert.deepEqual(restored.state, state);
  assert.equal((await put(0)).status, 409);
  assert.equal((await put(updatedAt)).status, 200);
  global.document.baseURI = 'https://example.github.io/different-repo/';
  assert.equal((await (await pokerStateFetch('/api/poker-state')).json()).state, null);
});

test('failed quota write preserves the previous stored bankroll', async () => {
  global.document.baseURI = 'https://example.github.io/poker/';
  const before = await (await pokerStateFetch('/api/poker-state')).json();
  const setItem = window.localStorage.setItem;
  window.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  const result = await pokerStateFetch('/api/poker-state', { method: 'PUT', headers: { 'x-save-revision': String(before.updatedAt) }, body: JSON.stringify({ version: 2, career: { balance: 1 } }) });
  assert.equal(result.status, 413);
  window.localStorage.setItem = setItem;
  assert.equal((await (await pokerStateFetch('/api/poker-state')).json()).state.career.balance, 3000);
});

test('raw recovery export preserves damaged primary and backup without overwriting', () => {
  const { readSaveBackup, storageKey } = require('../app/browser-storage.ts');
  const key = storageKey();
  values.set(key, '{bad json');
  values.set(`poker-local-save:local:${key}`, 'preserved backup');
  assert.deepEqual(readSaveBackup(), { primary: '{bad json', backup: 'preserved backup' });
  assert.equal(values.get(key), '{bad json');
});

test('quota fallback compresses and restores a complete save, preserving revision checks', async () => {
  global.document.baseURI = 'https://example.github.io/compression/';
  const { storageKey } = require('../app/browser-storage.ts');
  const setItem = window.localStorage.setItem;
  window.localStorage.setItem = (key, value) => { if (value.length > 2500) throw new Error('QuotaExceededError'); values.set(key, value); };
  try {
    const state = { version: 2, career: { balance: 3000 }, history: 'long poker history '.repeat(4000) };
    const result = await pokerStateFetch('', { method: 'PUT', headers: { 'x-save-revision': '0' }, body: JSON.stringify(state) });
    assert.equal(result.status, 200);
    assert.equal(JSON.parse(values.get(storageKey())).encoding, 'gzip-base64');
    const restored = await (await pokerStateFetch('')).json();
    assert.deepEqual(restored.state, state);
    assert.equal((await pokerStateFetch('', { method: 'PUT', headers: { 'x-save-revision': '0' }, body: JSON.stringify(state) })).status, 409);
  } finally { window.localStorage.setItem = setItem; }
});

test('portable backup restores state and retains both previous records', async () => {
  global.document.baseURI = 'https://example.github.io/import/';
  const { storageKey, decodeSaveBackup, importSaveState } = require('../app/browser-storage.ts');
  const key = storageKey();
  const oldState = { version: 2, career: { balance: 100 } };
  const newState = { version: 2, career: { balance: 200 } };
  const oldPrimary = JSON.stringify({ state: oldState, updatedAt: 3 });
  const oldBackup = JSON.stringify(oldState);
  values.set(key, oldPrimary);
  values.set(`poker-local-save:local:${key}`, oldBackup);
  assert.deepEqual(await decodeSaveBackup(JSON.stringify({ primary: JSON.stringify({ state: newState, updatedAt: 1 }) })), newState);
  await importSaveState(newState);
  assert.deepEqual((await (await pokerStateFetch('')).json()).state, newState);
  const preserved = JSON.parse(values.get(`poker-before-import:${key}`));
  assert.equal(preserved.primary, oldPrimary);
  assert.equal(preserved.backup, oldBackup);
  await assert.rejects(() => decodeSaveBackup('{bad'));
});

test('import refuses to replace the primary if the previous records cannot be preserved', async () => {
  global.document.baseURI = 'https://example.github.io/import-failure/';
  const { storageKey, importSaveState } = require('../app/browser-storage.ts');
  const key = storageKey();
  const previous = JSON.stringify({ state: { version: 2, career: { balance: 42 } }, updatedAt: 5 });
  values.set(key, previous);
  const setItem = window.localStorage.setItem;
  window.localStorage.setItem = () => { throw new Error('quota'); };
  try { await assert.rejects(() => importSaveState({ version: 2, career: { balance: 0 } })); }
  finally { window.localStorage.setItem = setItem; }
  assert.equal(values.get(key), previous);
});

test('backup decoder skips a structurally invalid copy and finds the valid primary', async () => {
  const { decodeSaveBackup } = require('../app/browser-storage.ts');
  const valid = { version: 2, career: { balance: 3000 } };
  const invalid = { version: 2, career: null };
  const data = JSON.stringify({ primary: JSON.stringify({ state: valid, updatedAt: 1 }), backup: JSON.stringify(invalid) });
  assert.deepEqual(await decodeSaveBackup(data, state => !!state.career), valid);
  await assert.rejects(() => decodeSaveBackup(data, () => false), /沒有可讀取/);
});

test('backup decoder restores the most recent valid state and prefers the primary on ties', async () => {
  const { decodeSaveBackup } = require('../app/browser-storage.ts');
  const older = { version: 2, savedAt: 1000, career: { balance: 100 } };
  const newer = { version: 2, savedAt: 2000, career: { balance: 250 } };
  const decode = (primary, backup) => decodeSaveBackup(JSON.stringify({
    primary: JSON.stringify({ state: primary, updatedAt: 3000 }),
    backup: JSON.stringify(backup),
  }));
  assert.deepEqual(await decode(newer, older), newer);
  assert.deepEqual(await decode(older, newer), newer);
  assert.deepEqual(await decode(newer, { ...older, savedAt: newer.savedAt }), newer);
});

test('import rejects a save changed by another tab after confirmation', async () => {
  global.document.baseURI = 'https://example.github.io/import-conflict/';
  const { storageKey, readSaveBackup, importSaveState } = require('../app/browser-storage.ts');
  const key = storageKey();
  values.set(key, JSON.stringify({ state: { version: 2, career: { balance: 100 } }, updatedAt: 1 }));
  const expected = readSaveBackup();
  const updated = JSON.stringify({ state: { version: 2, career: { balance: 90 } }, updatedAt: 2 });
  values.set(key, updated);
  await assert.rejects(() => importSaveState({ version: 2, career: { balance: 500 } }, expected), /另一個分頁/);
  assert.equal(values.get(key), updated);
});

test('failed primary import leaves both original records intact', async () => {
  global.document.baseURI = 'https://example.github.io/import-primary-failure/';
  const { storageKey, readSaveBackup, importSaveState } = require('../app/browser-storage.ts');
  const key = storageKey();
  const primary = JSON.stringify({ state: { version: 2, career: { balance: 42 } }, updatedAt: 5 });
  const backup = JSON.stringify({ version: 2, career: { balance: 41 } });
  values.set(key, primary);
  values.set(`poker-local-save:local:${key}`, backup);
  const originalSetItem = window.localStorage.setItem;
  window.localStorage.setItem = (itemKey, value) => { if (itemKey === key) throw new Error('quota'); originalSetItem(itemKey, value); };
  try { await assert.rejects(() => importSaveState({ version: 2, career: { balance: 10 } })); }
  finally { window.localStorage.setItem = originalSetItem; }
  assert.deepEqual(readSaveBackup(), { primary, backup });
});

test('secondary quota failure after import keeps the committed save and old backup', async () => {
  global.document.baseURI = 'https://example.github.io/import-secondary-failure/';
  const { storageKey, readSaveBackup, importSaveState } = require('../app/browser-storage.ts');
  const key = storageKey();
  const backupKey = `poker-local-save:local:${key}`;
  const oldState = { version: 2, career: { balance: 42 } };
  const newState = { version: 2, career: { balance: 100 } };
  values.set(key, JSON.stringify({ state: oldState, updatedAt: 5 }));
  values.set(backupKey, JSON.stringify(oldState));
  const originalSetItem = window.localStorage.setItem;
  window.localStorage.setItem = (itemKey, value) => { if (itemKey === backupKey) throw new Error('quota'); originalSetItem(itemKey, value); };
  try { await importSaveState(newState); }
  finally { window.localStorage.setItem = originalSetItem; }
  assert.deepEqual((await (await pokerStateFetch('')).json()).state, newState);
  assert.equal(readSaveBackup().backup, JSON.stringify(oldState));
});
