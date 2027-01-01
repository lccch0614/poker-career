const {performance} = require('node:perf_hooks');
const {fixture,engine} = require('../tests/fixtures/tournament-all-in.cjs');
const count = Number(process.argv[2] ?? 48);
if (!Number.isSafeInteger(count) || count < 1) throw Error('Expected positive samples per case');
const baseSeed=50141, step=7919;
const results=[];
for (const [stage,remaining] of [['bubble',31],['in money',25],['final table',8]]) {
  for (const covers of [false,true]) {
    const {game,actor,field}=fixture(remaining,covers,8,true);
    game.players[actor].hole = [{rank:14,suit:'h'},{rank:11,suit:'s'}]; // marginal AJo matchup
    const labels=['B1.3','B1.4'];
    const values=labels.map(()=>({times:[],calls:0}));
    const methods=[engine.legacyTournamentAllInCall,engine.tournamentAllInCall];
    for (let i=-8;i<count;i++) {
      for (const index of i%2===0?[0,1]:[1,0]) {
        const rng=engine.seededRandom(baseSeed+i*step);
        const start=performance.now();
        const action=methods[index](game,actor,field,rng);
        const duration=performance.now()-start;
        if (i<0) continue;
        if (action!=='fold' && action!=='checkcall') throw Error(`Unsupported fixture at seed ${baseSeed+i*step}`);
        values[index].calls+=Number(action==='checkcall');
        values[index].times.push(duration);
      }
    }
    results.push({stage,remaining,covers, versions:values.map(({times,calls},i)=>{
      times.sort((a,b)=>a-b);
      return {version:labels[i],calls,folds:count-calls,medianMs:times[Math.ceil(times.length*.5)-1],p95Ms:times[Math.ceil(times.length*.95)-1]};
    })});
  }
}
console.log(JSON.stringify({baseSeed,step,samplesPerCase:count,node:process.version,device:require('node:os').cpus()[0]?.model,results},null,2));
