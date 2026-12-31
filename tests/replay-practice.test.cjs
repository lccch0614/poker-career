const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const ts = require('typescript');
for (const ext of ['.ts', '.tsx']) require.extensions[ext] = (module, filename) => {
  let source = fs.readFileSync(filename, 'utf8');
  if (filename.endsWith('/app/page.tsx')) source += '\nexport { newHand, act, mayRaise, buildHandRecord, seededRandom, raiseAmount };';
  const compilerOptions = { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 };
  module._compile(ts.transpileModule(source, { compilerOptions }).outputText, filename);
};
const engine = require('../app/page.tsx');
const { callSensitivity, resolveReplayPractice } = require('../app/replay-practice.ts');
const { riverRecord } = require('./fixtures/replay-practice.cjs');

function drill(fixture, record = fixture.record, unfinished = null, frameId = fixture.actionIndex) {
  return resolveReplayPractice(record, { handId: fixture.record.id, frameId }, unfinished, engine.mayRaise);
}

test('30 BB / 10 BB replay uses the frame before the stable action with 25% break-even', () => {
  const fixture = riverRecord(engine);
  const result = drill(fixture);
  assert.equal(result.drill.kind, 'exact');
  const facts = result.drill.snapshot;
  assert.deepEqual(facts.hero, fixture.before.players[0].hole);
  assert.deepEqual(facts.board, fixture.before.board);
  assert.equal(fixture.record.frames[fixture.actionIndex].pot, 40);
  assert.equal(facts.pot, 30);
  assert.equal(facts.call, 10);
  assert.equal(facts.contestedAfterCall, 40);
  assert.equal(facts.breakEven, 0.25);
  assert.equal(facts.effectiveBehind, 80);
  assert.deepEqual(facts.raise, { min:20, max:90 });
  assert.deepEqual(result.original, { kind:'call' });
  assert.deepEqual(facts.actions.at(-1), { street:'river', seat:1, kind:'bet', amount:10 });
  assert.equal(facts.actions.filter(action => action.street === 'river').length, 1);
  assert.deepEqual(new Set(Object.keys(facts)), new Set([
    'hero', 'board', 'actions', 'pot', 'call', 'contestedAfterCall', 'guaranteed', 'breakEven',
    'heroBehind', 'opponentBehind', 'effectiveBehind', 'raise'
  ]));
});

test('historic outcome, private opponent cards and display strings do not enter the practice snapshot', () => {
  const fixture = riverRecord(engine);
  const altered = structuredClone(fixture.record);
  altered.winners = [1];
  altered.actualProfit = 92837;
  altered.message = 'private future result';
  altered.potSummary = ['private eventual payout'];
  altered.playerHoles[1] = [{rank:14,suit:'s'},{rank:14,suit:'d'}];
  altered.board = [{rank:14,suit:'h'}];
  altered.frames.forEach(frame => { frame.action = 'raw text with hidden cards and result'; });
  assert.deepEqual(drill(fixture, altered), drill(fixture));
});

test('legacy and ambiguous history use topic fallback without rewriting record', () => {
  const fixture = riverRecord(engine, { bet:25 });
  const legacy = structuredClone(fixture.record);
  delete legacy.unit;
  const saved = JSON.stringify(legacy);
  assert.deepEqual(drill(fixture, legacy), { drill:{kind:'topic',topic:'river_overbet'} });
  assert.equal(JSON.stringify(legacy), saved);
  const ambiguous = structuredClone(fixture.record);
  ambiguous.frames.find(frame => frame.street === 'river').id = 991;
  assert.equal(drill(fixture, ambiguous).drill.kind, 'topic');
  const truncated = { ...fixture.record, frames:fixture.record.frames.slice(0, fixture.actionIndex + 1) };
  assert.deepEqual(drill(fixture, truncated), { drill:{kind:'topic',topic:'river_overbet'} });
});

test('unfinished, tournament and misidentified actions cannot start exact practice', () => {
  const fixture = riverRecord(engine);
  assert.equal(drill(fixture, fixture.record, fixture.record.id), null);
  assert.equal(drill(fixture, { ...fixture.record, unit:'籌碼' }), null);
  assert.equal(drill(fixture, fixture.record, null, fixture.actionIndex - 1), null);
  assert.equal(resolveReplayPractice(fixture.record, { handId:'another hand',frameId:fixture.actionIndex }, null, engine.mayRaise), null);
});

test('short call excludes unmatched chips and an all-in opponent prevents a raise', () => {
  const short = drill(riverRecord(engine, { heroStack:15 })).drill.snapshot;
  assert.equal(short.call, 5);
  assert.equal(short.contestedAfterCall, 30);
  assert.equal(short.breakEven, 1 / 6);
  assert.equal(short.raise, null);
  const allIn = drill(riverRecord(engine, { opponentStack:20 })).drill.snapshot;
  assert.equal(allIn.raise, null);
  assert.equal(allIn.effectiveBehind, 0);
  assert.equal(allIn.breakEven, .25);
});

test('fold and raise are reconstructed from public changes, even without coach reviews', () => {
  assert.deepEqual(drill(riverRecord(engine, { action:'fold' })).original, { kind:'fold' });
  assert.deepEqual(drill(riverRecord(engine, { action:'raise', target:24 })).original, { kind:'raise', target:24 });
  const shortRaise = drill(riverRecord(engine, { heroStack:27 })).drill.snapshot;
  assert.deepEqual(shortRaise.raise, { min:17, max:17 });
});

test('range sensitivity is illustrative and omitted if the result is locked or the call is capped', () => {
  const base = drill(riverRecord(engine)).drill.snapshot;
  const cards = codes => codes.split(' ').map(code => ({rank:'23456789TJQKA'.indexOf(code[0])+2,suit:code[1]}));
  const ordinary = {...base, hero:cards('Kd 8c'), board:cards('Kh 9s 4h 2c Qd')};
  assert.deepEqual(callSensitivity(ordinary), [{share:.15,net:-4},{share:.25,net:0},{share:.35,net:4}]);
  const locked = {...base, hero:cards('4c 2h'), board:cards('As Ks Qs Js Ts')};
  assert.deepEqual(callSensitivity(locked), []);
  assert.deepEqual(callSensitivity({...ordinary, contestedAfterCall:30}), []);
});
