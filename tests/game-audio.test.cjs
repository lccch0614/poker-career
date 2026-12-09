const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs');
const ts=require('typescript');
require.extensions['.ts']=(mod,filename)=>mod._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,filename);
const {GameAudio,DEFAULT_AUDIO,AUDIO_PREF_KEY,restoreAudio,cueVolume,motionCue,resultCue,synthesizeCue,MAX_AUDIO_VOICES}=require('../app/game-audio.ts');
const key=JSON.stringify(['table',1]);
const event=(type,id,extra={})=>Object.freeze({type,id,tableId:'table',handNo:1,...extra});
function fake(){
  let visible=true,now=0,contexts=0,starts=0,stops=0,created=0,vibrations=0;
  const storage=new Map();
  const context={state:'suspended',currentTime:0,destination:{},resume:async()=>{context.state='running'},suspend:async()=>{context.state='suspended'},close:async()=>{context.state='closed'},createBuffer:(_,n)=>{created++;return {getChannelData:()=>new Float32Array(n)}},createBufferSource:()=>({connect(){},disconnect(){},start(){starts++},stop(){stops++}}),createGain:()=>({gain:{value:0},connect(){},disconnect(){}})};
  const env={createContext:()=>{contexts++;return context},storage:()=>({getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}),visible:()=>visible,now:()=>now,vibrate:()=>{vibrations++}};
  const audio=new GameAudio(env);audio.hydrate();audio.setScope(key);
  return {audio,env,context,storage,advance:(n=100)=>{now+=n},visible:v=>{visible=v},stats:()=>({contexts,starts,stops,created,vibrations})};
}
test('all presentation events map to short bounded original deterministic sounds',()=>{
  const mappings={DEAL_CARD:'deal',FOLD_CARDS:'fold',PLAYER_BET:'bet',COLLECT_BETS:'collect',REVEAL_FLOP:'flip',REVEAL_TURN:'flip',REVEAL_RIVER:'river',SHOWDOWN:'showdown',POT_AWARD:'award',REFUND_CHIPS:'refund',HAND_END:'complete'};
  for(const [type,cue] of Object.entries(mappings))assert.equal(motionCue(event(type,type)),cue);
  for(const kind of ['blind','bet','call','raise','allin'])assert.equal(motionCue(event('PLAYER_BET',kind,{betKind:kind})),kind);
  for(const cue of new Set([...Object.values(mappings),'squeeze','blind','call','raise','allin','accept','turn','settings','invalid','win','loss','split','eliminated'])){
    const a=synthesizeCue(cue);assert(a.length>0&&a.length<7200);assert(a.every(x=>Number.isFinite(x)&&Math.abs(x)<=.651));assert.deepEqual(a,synthesizeCue(cue));
  }
  assert.equal(resultCue(-2,true,false),'loss');assert.equal(resultCue(3,true,false),'split');assert.equal(resultCue(3,false,false),'win');assert.equal(resultCue(0,false,true),'eliminated');
});
test('defaults, persisted volume, category mute and invalid storage',async()=>{
  const f=fake();await f.audio.unlock();assert.equal(f.stats().contexts,0);
  f.audio.update({enabled:true,master:.5,table:.4,chips:.25,turn:false,haptic:true});
  const again=new GameAudio(f.env);again.hydrate();assert.equal(cueVolume(again.getPreferences(),'bet'),.05);assert.equal(cueVolume(again.getPreferences(),'turn'),0);
  assert.equal(restoreAudio({master:44,table:-1}).master,1);
  await f.audio.unlock();await f.audio.unlock();assert.equal(f.stats().contexts,1);
  assert(f.audio.play(key,'one','bet'));f.audio.update({enabled:false});assert.equal(f.audio.diagnostics().voices,0);assert(!f.audio.play(key,'two','bet'));assert.equal(f.stats().stops,1);
  f.audio.defaults();assert.deepEqual(f.audio.getPreferences(),DEFAULT_AUDIO);
  assert.deepEqual(JSON.parse(f.storage.get(AUDIO_PREF_KEY)),DEFAULT_AUDIO);
});
test('dedup, cached assets, hand and table isolation and bounded concurrency',async()=>{
  const f=fake();f.audio.update({enabled:true,haptic:true});await f.audio.unlock();
  assert(f.audio.play(key,'river:0','river'));f.advance();assert(!f.audio.play(key,'river:0','river'));assert(f.audio.play(key,'river:1','river'));
  assert.equal(f.stats().created,1);f.audio.haptic(key,'river:1');f.audio.haptic(key,'river:1');assert.equal(f.stats().vibrations,1);
  for(let i=0;i<20;i++){f.advance();f.audio.play(key,'more'+i,'deal')}
  assert.equal(f.audio.diagnostics().voices,MAX_AUDIO_VOICES);
  f.audio.setScope('next');assert.equal(f.audio.diagnostics().voices,0);assert(!f.audio.play(key,'late','win'));assert(f.audio.play('next','ready','turn'));
  f.audio.dispose();assert.equal(f.context.state,'closed');assert.equal(f.audio.diagnostics().buffers,0);
});
test('fast coalesces dense events; off emits one cue per category',async()=>{
  const f=fake();f.audio.update({enabled:true});await f.audio.unlock();
  assert(f.audio.motion(event('DEAL_CARD','a'),'fast','table'));assert(!f.audio.motion(event('DEAL_CARD','b'),'fast','table'));f.advance(70);assert(f.audio.motion(event('DEAL_CARD','c'),'fast','table'));
  f.audio.cancel();f.advance();
  f.audio.immediate(key,[[event('DEAL_CARD','d'),event('DEAL_CARD','e')],[event('PLAYER_BET','f'),event('POT_AWARD','g')],[event('HAND_END','h',{resultCue:'split'})]],'off');
  assert.equal(f.audio.diagnostics().voices,3);assert.equal(f.stats().starts,5);
});
test('cancellation and background prevent scheduled/repeated cues; foreground resumes',async()=>{
  const f=fake();f.audio.update({enabled:true});await f.audio.unlock();
  assert(f.audio.motion(event('DEAL_CARD','delay'),'normal','felt',20));f.audio.cancel('felt');assert.equal(f.audio.diagnostics().scheduled,0);
  await new Promise(r=>setTimeout(r,35));assert.equal(f.stats().starts,0);assert(!f.audio.motion(event('DEAL_CARD','delay'),'normal','felt'));
  assert(f.audio.motion(event('REVEAL_RIVER','next'),'normal','felt',25));f.visible(false);f.audio.visibility();assert.equal(f.context.state,'suspended');
  await new Promise(r=>setTimeout(r,35));assert.equal(f.stats().starts,0);f.visible(true);f.audio.visibility();assert.equal(f.context.state,'running');assert(!f.audio.motion(event('REVEAL_RIVER','next'),'normal','felt'));
});
test('unavailable or failed synthesis is nonfatal and does not mutate frozen events',async()=>{
  const f=fake();f.env.createContext=()=>null;f.audio.update({enabled:true});await f.audio.unlock();const e=event('POT_AWARD','award');assert(!f.audio.motion(e,'normal','felt'));assert.equal(e.id,'award');
  const g=fake();g.context.createBuffer=()=>{throw Error('buffer failure')};g.audio.update({enabled:true});await g.audio.unlock();assert(!g.audio.motion(e,'normal','felt'));assert.equal(g.audio.diagnostics().voices,0);
});
