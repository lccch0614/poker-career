const fs=require('node:fs'),ts=require('typescript'),assert=require('node:assert/strict');
for(const ext of ['.ts','.tsx'])require.extensions[ext]=(m,f)=>{let src=fs.readFileSync(f,'utf8');if(f.endsWith('/app/page.tsx'))src+='\nexport {newHand,act,showdown,seededRandom,mayRaise,forcedRunoutReady,advanceStreet,newAof,aofAct,aofNextHand,aofPresentation};';m._compile(ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText,f)};
const {newHand,act,showdown,seededRandom,mayRaise,forcedRunoutReady,advanceStreet,newAof,aofAct,aofNextHand,aofPresentation}=require('../app/page.tsx');
const {potsWithBigBlindAnte}=require('../app/tournament.ts'),{bestScore,compareScore}=require('../app/poker-engine.ts');
const count=Number(process.argv[2]||10000),base=Number(process.argv[3]||41705),now=Date.now(),sum=a=>a.reduce((s,v)=>s+v,0),near=(a,b)=>assert(Math.abs(a-b)<1e-7,`${a} != ${b}`);
const stats={hands:0,actions:0,showdowns:0,split:0,refund:0,multi:0,side:0,short:0,tableSizes:{},modes:{}};
for(let i=0;i<count;i++){
 const seed=(base+i*7919)>>>0,rng=seededRandom(seed),n=2+i%7,mode=['cash','tournament','aof'][i%3],size=mode==='aof'?4:n,bb=mode==='tournament'?[1,2,4,8][i%4]:1,ante=mode==='aof'?.25:0,bbAnte=mode==='tournament'&&i%2?bb:0;
 const stacks=Array.from({length:size},()=>i%5===0?Math.max(.25,Math.round(rng()*8*4)/4):Math.round((2+rng()*(mode==='aof'?14:98))*4)/4);
 let g,prior;
 try{
  g=newHand(stacks,i%size,i+1,rng,undefined,'stress-'+seed,ante,bb/2,bb,bbAnte,mode==='tournament'?[]:undefined);g.allowRunouts=mode==='cash';let actions=0;
  while(!g.finished){
   assert(++actions<350,'hand exceeded action limit');prior=g;
   near(sum(g.players.map(p=>p.stack+p.totalBet)),sum(stacks));
   const cards=[...g.deck,...g.board,...g.players.flatMap(p=>p.hole)];assert.equal(cards.length,52);assert.equal(new Set(cards.map(c=>c.rank+c.suit)).size,52);
   assert(g.players.every(p=>p.stack>=-1e-8&&p.totalBet>=0&&p.streetBet>=0&&p.streetBet<=p.totalBet+1e-8));
   if(g.runoutPending){g=showdown(g,1+Math.floor(i/3)%3);continue;}
   if(forcedRunoutReady(g)){g=advanceStreet(g);continue;}
   const actor=g.turn;assert(actor!==null&&g.pending[actor]);const p=g.players[actor];assert(!p.folded&&!p.allIn&&p.stack>0);
   assert.equal(act(g,(actor+1)%size,'fold'),g,'out-of-turn action accepted');
   const canRaise=mayRaise(g,actor),roll=rng(),target=p.streetBet+p.stack,raise=canRaise&&roll>.63;
   const action=raise?'raise':roll<.18?'fold':'checkcall';
   const amount=mode==='aof'||roll>.86?target:Math.min(target,g.currentBet+g.minRaise*(1+Math.floor(rng()*3)));
   g=act(g,actor,action,amount);stats.actions++;
   if(!g.finished&&g.street===prior.street&&!g.runoutPending){
    if(raise){assert(g.currentBet>=prior.currentBet-1e-8);const increment=g.currentBet-prior.currentBet;if(increment<prior.minRaise-1e-8){assert(g.players[actor].allIn);stats.short++;}else near(g.minRaise,increment);}
    if(g.turn!==null){let expected;for(let d=1;d<=size;d++){const j=(actor+d)%size;if(g.pending[j]){expected=j;break}}assert.equal(g.turn,expected);}
   }
  }
  near(sum(g.players.map(p=>p.stack)),sum(stacks));assert(g.players.every(p=>p.stack>=-1e-8&&p.totalBet===0));assert.equal(g.turn,null);
  const awards=g.showdownAwards||[];near(sum(awards.map(a=>a.amount)),sum(g.settledBets));
  for(const a of awards){assert(a.amount>=0);near(a.share*a.winners.length,a.amount);assert(a.winners.every(j=>!g.players[j].folded||a.refund));}
  if(g.street==='showdown'){
   stats.showdowns++;const boards=g.runoutBoards||[g.board],layers=potsWithBigBlindAnte(g.settledBets,g.players.map(p=>p.folded),g.bb,g.bigBlindAntePaid||0);
   assert(boards.every(b=>b.length===5));const shared=boards.length>1?boards[0].findIndex((c,j)=>boards.some(b=>b[j].rank!==c.rank||b[j].suit!==c.suit)):5;
   const cards=[...g.deck,...g.players.flatMap(p=>p.hole),...boards[0],...boards.slice(1).flatMap(b=>b.slice(shared<0?5:shared))];assert.equal(cards.length,52);assert.equal(new Set(cards.map(c=>c.rank+c.suit)).size,52);
   for(const a of awards){const layer=layers[a.layer];assert(layer);near(a.amount,layer.amount/boards.length);const eligible=layer.eligible.length?layer.eligible:layer.contributors;assert(a.winners.every(j=>eligible.includes(j)));if(!a.refund){const scores=eligible.map(j=>bestScore([...g.players[j].hole,...boards[a.run]]));for(const j of a.winners)assert(scores.every(s=>compareScore(bestScore([...g.players[j].hole,...boards[a.run]]),s)>=0));}}
   stats.side+=Number(layers.length>1);stats.multi+=Number(boards.length>1);
  }
  stats.split+=Number(awards.some(a=>a.winners.length>1));stats.refund+=Number(awards.some(a=>a.refund));stats.hands++;stats.tableSizes[size]=(stats.tableSizes[size]||0)+1;stats.modes[mode]=(stats.modes[mode]||0)+1;
 }catch(error){console.error(JSON.stringify({seed,index:i,mode,stacks,bb,ante,bbAnte,prior,state:g},null,2));throw error;}
}
// Additional actual AOF wrapper workload includes repeated runs and presentation idempotence.
const aofRuns={hands:0,actions:0,restarts:0},originalRandom=Math.random;
try{
 for(const variant of ['standard','run']){
  const rng=seededRandom(base+(variant==='run'?902:901));Math.random=rng;let state=newAof(variant);
  for(let h=0;h<500;h++){
   const initial=sum(state.game.startingStacks);let actions=0;
   while(!state.game.finished){const actor=forcedRunoutReady(state.game)?null:state.game.turn;assert(++actions<100);state=aofAct(state,actor,rng()>.35);aofRuns.actions++;}
   near(sum(state.game.players.map(p=>p.stack)),initial);assert.equal(aofAct(state,null,true),state);
   for(let i=0;i<6;i++){const before=JSON.stringify(state.game);aofPresentation({...state,revealStep:i});assert.equal(JSON.stringify(state.game),before);}
   aofRuns.hands++;aofRuns.restarts+=Number(state.runFinished);state=aofNextHand(state);
  }
 }
}finally{Math.random=originalRandom;}
console.log(JSON.stringify({baseSeed:base,seedStep:7919,...stats,actualAof:aofRuns,elapsedMs:Date.now()-now},null,2));
