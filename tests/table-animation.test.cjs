const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs');
const ts=require('typescript');
require.extensions['.ts']=(mod,filename)=>mod._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,filename);
const {tableEvents,motionKey,motionDuration,MotionQueue,decisionEvents,cinematicLeadIn}=require('../app/table-animation.ts');
const seat=(streetBet=0,totalBet=streetBet,folded=false)=>({streetBet,totalBet,folded,holeCount:2});
const game=(overrides={})=>({tableId:'table',handNo:1,actionId:0,button:0,street:'preflop',boardCount:0,players:[seat(.5),seat(1),seat(0)],timeline:[],finished:false,...overrides});
const frame=(id,actor,street,players,board=[])=>({id,actor,street,players,boardCount:board.length});
const flatten=batches=>batches.flat();
test('deal order, two cards each, blinds, no card values and no mutation',()=>{
  const before=game(),after=game({handNo:2});
  const copy=JSON.stringify(after);
  const events=flatten(tableEvents(before,after,true));
  assert.deepEqual(events.filter(x=>x.type==='DEAL_CARD').map(x=>x.to),['hole:1:0','hole:2:0','hole:0:0','hole:1:1','hole:2:1','hole:0:1']);
  assert.deepEqual(events.filter(x=>x.type==='PLAYER_BET').map(x=>x.amount),[.5,1]);
  assert.equal(JSON.stringify(after),copy);
  assert(!JSON.stringify(events).includes('rank'));
});
test('rapid action frames, collection before reveal, flop turn river and fold',()=>{
  const initial=game(),p=[seat(2),seat(2),seat(2)];
  const frames=[frame(0,2,'preflop',[seat(.5),seat(1),seat(2)]),frame(1,0,'preflop',[seat(2),seat(1),seat(2)]),frame(2,1,'preflop',p),frame(3,null,'flop',p.map(()=>seat(0,2)),[1,2,3]),frame(4,2,'flop',[seat(0,2),seat(0,2),seat(0,2,true)],[1,2,3]),frame(5,null,'turn',p,[1,2,3,4]),frame(6,null,'river',p,[1,2,3,4,5])];
  const after=game({actionId:7,timeline:frames,street:'river',boardCount:5});
  const types=flatten(tableEvents(initial,after,false)).map(x=>x.type);
  assert.deepEqual(types.slice(0,9),['PLAYER_BET','PLAYER_BET','PLAYER_BET','COLLECT_BETS','COLLECT_BETS','COLLECT_BETS','REVEAL_FLOP','REVEAL_FLOP','REVEAL_FLOP']);
  assert.equal(types.filter(t=>t==='FOLD_CARDS').length,2);
  assert(types.includes('REVEAL_TURN'));assert(types.includes('REVEAL_RIVER'));
});
test('settlement groups simultaneous shares; side pots, refunds and two runouts use exact authoritative amounts',()=>{
  const before=game({street:'river',boardCount:5});
  const awards=[{run:0,layer:0,amount:16,winners:[0,2],share:8,refund:false},{run:0,layer:1,amount:3,winners:[1],share:3,refund:false},{run:1,layer:0,amount:14,winners:[2],share:14,refund:false},{run:1,layer:2,amount:2,winners:[0],share:2,refund:true}];
  const after=game({finished:true,street:'showdown',actionId:3,boardCount:before.boardCount,showdownAwards:awards});
  const batches=tableEvents(before,after,false);
  assert.equal(batches[0][0].type,'SHOWDOWN');
  assert.deepEqual(batches[1].map(x=>[x.seat,x.amount]),[[0,8],[2,8]]);
  assert.deepEqual(batches.slice(2,5).flat().map(x=>[x.type,x.run,x.layer,x.seat,x.amount]),[['POT_AWARD',0,1,1,3],['POT_AWARD',1,0,2,14],['REFUND_CHIPS',1,2,0,2]]);
  assert.equal(batches.at(-1)[0].type,'HAND_END');
  assert.deepEqual(tableEvents(after,after,false),[]);
});
test('normal, fast, off and reduced motion duration',()=>{
  assert.equal(motionDuration(300,'normal'),300);assert.equal(motionDuration(300,'fast'),150);
  assert.equal(motionDuration(300,'off'),0);assert.equal(motionDuration(300,'normal',true),0);
});
test('queue dedupes, handles consecutive updates and cancels old table/hand',async()=>{
  const played=[],released=[];
  const queue=new MotionQueue(batch=>{played.push(batch.map(e=>e.id));return new Promise(resolve=>released.push(resolve));},()=>{while(released.length)released.shift()();});
  const one=game(),two=game({handNo:2}),three=game({tableId:'other',handNo:2});
  const deal=tableEvents(null,one,true);
  queue.enqueue(motionKey(one),deal);
  queue.enqueue(motionKey(one),deal);
  await Promise.resolve();
  assert.equal(played.length,1);
  released.shift()();await Promise.resolve();assert.equal(played.length,2);
  queue.enqueue(motionKey(two),tableEvents(one,two,true));await Promise.resolve();assert.equal(played.length,3);
  queue.enqueue(motionKey(three),tableEvents(two,three,true));await Promise.resolve();assert.equal(played.length,4);
  queue.reset();await Promise.resolve();assert.equal(played.length,4);
});

test('same-hand cancellation remembers event IDs and bounds queued batches',async()=>{
  let played=0;
  const queue=new MotionQueue(async()=>{played++;},()=>{});
  const hand=game(),key=motionKey(hand),batches=tableEvents(null,hand,true);
  queue.enqueue(key,batches);
  queue.reset(key);
  queue.enqueue(key,batches);
  await Promise.resolve();
  assert.equal(played,0);
  const overflow=Array.from({length:37},(_,i)=>[{...batches[0][0],id:'overflow-'+i}]);
  assert.deepEqual(queue.enqueue(key,overflow),[]);
  await Promise.resolve();
  assert.equal(played,0);
});

test('hero readiness discards essential backlog while retaining current wager and cinematic only retains lead-in',()=>{
  const before=game(),after=game({handNo:2});
  const events=tableEvents(before,after,true);
  assert(decisionEvents(events,true).flat().every(event=>event.type==='PLAYER_BET'));
  assert.equal(decisionEvents(events,false),events);
  assert(cinematicLeadIn(events).flat().every(event=>['PLAYER_BET','COLLECT_BETS'].includes(event.type)));
});
test('settlement lifecycle scopes completion and bounded reconciliation to one hand',async()=>{
  let finish;
  const queue=new MotionQueue(()=>new Promise(resolve=>finish=resolve),()=>finish?.());
  const one=game(),key=motionKey(one),two=game({handNo:2});
  queue.enqueue(key,[tableEvents(null,one,true)[0]]);
  assert.equal(queue.state.status,'playing');
  const waiting=queue.whenSettled(key,1000);
  await Promise.resolve();finish();
  assert.deepEqual(await waiting,{key,status:'completed'});
  queue.enqueue(motionKey(two),[tableEvents(null,two,true)[0]]);
  const timeout=queue.whenSettled(motionKey(two),5);
  assert.deepEqual(await timeout,{key:motionKey(two),status:'reconciled'});
  assert.equal((await queue.whenSettled(key)).status,'reconciled');
});

test('award events retain only winning card indices for each actual recipient',()=>{
  const before=game({street:'river',boardCount:5});
  const awards=[{run:0,layer:0,amount:10,winners:[0],share:10,refund:false,highlights:[{seat:0,holeIndices:[0],boardIndices:[0,1,2,3]}]},{run:0,layer:1,amount:3,winners:[1],share:3,refund:true}];
  const after=game({finished:true,street:'showdown',boardCount:5,actionId:4,showdownAwards:awards});
  const events=tableEvents(before,after,false).flat();
  const win=events.find(event=>event.type==='POT_AWARD'),refund=events.find(event=>event.type==='REFUND_CHIPS');
  assert.deepEqual(win.winningHole,[0]);assert.deepEqual(win.winningBoard,[0,1,2,3]);
  assert.equal(refund.winningHole,undefined);assert.equal(refund.winningBoard,undefined);
});
