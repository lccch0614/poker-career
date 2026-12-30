const assert = require('node:assert/strict');
const os = require('node:os');
const { performance } = require('node:perf_hooks');
const { current, loadBaseline } = require('../tests/fixtures/postflop-engine.cjs');
const { dealSeed, firstSeed, scene } = require('../tests/fixtures/postflop-scenes.cjs');

const source = process.argv[2];
const sampleCount = Number(process.argv[3] ?? 96);
if (!source || !Number.isSafeInteger(sampleCount) || sampleCount < 1) {
  throw new Error('Usage: node scripts/compare-postflop.cjs /path/to/validated/B1.1/app/page.tsx [number of seeds]');
}
const baseline = loadBaseline(source);
const faces = [
  ['River small / value history', { price:30 }],
  ['River overbet / value history', { price:120 }],
  ['River small / bluff history', { price:30, history:'bluff' }],
  ['River overbet / bluff history', { price:120, history:'bluff' }],
  ['Flop heads-up', { street:'flop', price:8 }],
  ['Turn heads-up', { street:'turn', price:21 }],
  ['Flop multiway side pot', { street:'flop', multiway:true, price:37 }],
  ['Turn multiway side pot', { street:'turn', multiway:true, price:48 }],
  ['River multiway side pot', { street:'river', multiway:true, price:95 }]
];
const engines = [baseline, current];
const percentiles = times => {
  const sorted = [...times].sort((a,b) => a-b);
  return { median: sorted[Math.ceil(sorted.length * .5)-1], p95:sorted[Math.ceil(sorted.length * .95)-1] };
};
function run(engine, state, difficulty, seed) {
  const ai = engine.seededRandom(seed);
  const equity = engine.seededRandom(seed + 901);
  let diagnostics;
  const start = performance.now();
  const next = engine.aiMove(state, 1, difficulty, null, ai, equity, value => { diagnostics = value; });
  const elapsed = performance.now() - start;
  const frame = next.timeline[state.timeline.length];
  assert.ok(frame && frame.actor === 1, `deal ${dealSeed}, AI ${seed}, hand ${state.handNo}, action ${state.actionId+1}`);
  const action = frame.players[1].folded ? 'fold' : frame.currentBet > state.currentBet ? 'raise' : 'call';
  return { elapsed, action, target: frame.players[1].streetBet, diagnostics };
}

const report = [];
const totals = {};
for (const difficulty of ['casual', 'hard', 'pro']) {
  totals[difficulty] = [[], []];
  for (const [scenario, options] of faces) {
    const state = scene(current, options);
    const times = [[], []];
    const counts = [{fold:0, call:0, raise:0}, {fold:0, call:0, raise:0}];
    let callEquity = 0;
    let callOdds = 0;
    for (let i = 0; i < 10; i++) for (const engine of engines) run(engine, state, difficulty, firstSeed - i);
    for (let i = 0; i < sampleCount; i++) {
      const seed = firstSeed + i * 7919;
      const result = [];
      for (const index of i % 2 === 0 ? [0, 1] : [1, 0]) {
        const next = run(engines[index], state, difficulty, seed);
        counts[index][next.action]++;
        times[index].push(next.elapsed);
        totals[difficulty][index].push(next.elapsed);
        result[index] = next;
      }
      const diagnostic = result[1].diagnostics;
      callEquity += diagnostic.estimates.callEquity / sampleCount;
      callOdds = diagnostic.call.odds;
      if (difficulty === 'casual') {
        const [old, revised] = result;
        assert.deepEqual([revised.action, revised.target], [old.action, old.target],
          JSON.stringify({scenario, dealSeed, seed, equitySeed:seed+901, hand:state.handNo, firstDivergentAction:state.actionId+1}));
      }
    }
    report.push({scenario, difficulty, counts, ms:times.map(percentiles), callEquity, callOdds});
  }
}
const timing = Object.fromEntries(Object.entries(totals).map(([difficulty, samples]) => [difficulty, samples.map(percentiles)]));
console.log(JSON.stringify({
  engines:['B1.1', 'B1.2'], cpu:os.cpus()[0]?.model, platform:process.platform, arch:process.arch, node:process.version,
  dealSeed, firstSeed, seedStep:7919, equityOffset:901, sampleCount, timing, report
}, null, 2));
