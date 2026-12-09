const {spawn}=require('node:child_process'),fs=require('node:fs'),assert=require('node:assert/strict');
// From the repo root after npm run build: node tests/mobile/scroll-browser.cjs
const fixture=require('node:child_process').fork(require.resolve('./scroll-fixture.cjs'));
const port=new Promise(resolve=>fixture.once('message',resolve));
const proc=spawn(process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless','--no-first-run','--no-default-browser-check','--remote-debugging-pipe','--disable-gpu','--user-data-dir='+fs.mkdtempSync('/private/tmp/decision-chrome-')],{stdio:['ignore','ignore','ignore','pipe','pipe']});
const requests=new Map();let buffer='',id=0,sessionId;
proc.stdio[4].on('data',data=>{buffer+=data;let pos;while((pos=buffer.indexOf('\0'))>=0){let obj=JSON.parse(buffer.slice(0,pos));buffer=buffer.slice(pos+1);requests.get(obj.id)?.(obj);requests.delete(obj.id)}});
function call(method,params={},session=sessionId){return new Promise((ok,no)=>{const n=++id;requests.set(n,r=>r.error?no(Error(JSON.stringify(r.error))):ok(r.result));proc.stdio[3].write(JSON.stringify({method,params,id:n,sessionId:session})+'\0')})}
async function js(expression){const r=await call('Runtime.evaluate',{expression,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||'JS');return r.result.value}
const pause=t=>new Promise(r=>setTimeout(r,t));
async function wait(exp){for(let i=0;i<100;i++){if(await js(exp))return;await pause(70)}throw Error(exp+' '+await js('document.body.innerText.slice(0,800)'))}
async function go(mode,selector){await call('Page.navigate',{url:'http://127.0.0.1:'+await port+'/'+(mode?'?mode='+mode:'')});await wait('document.querySelector('+JSON.stringify(selector)+')!==null')}
const timer=setTimeout(()=>{fixture.kill();proc.kill();process.exit(2)},150000);
(async()=>{const t=await call('Target.createTarget',{url:'about:blank'});sessionId=(await call('Target.attachToTarget',{targetId:t.targetId,flatten:true})).sessionId;

await call('Page.enable');await call('Emulation.setTouchEmulationEnabled',{enabled:true});
for(const mode of ['cash','tournament','aof']){
const width=430,height=932;await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});await go(mode,mode==='aof'?'.aof-actions':'.pt-choices');await pause(240);
await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:180,y:480}]});
for(let y=450;y>120;y-=30){await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:180,y}]});await pause(18)}
await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await pause(350);
assert(await js('('+require(process.cwd()+'/scripts/check-portrait-scroll.cjs').toString()+')()'));
await js("document.querySelector('main').scrollTop=document.querySelector('main').scrollHeight");await wait("!!document.querySelector('.pt-scroll-return')");await js("document.querySelector('.pt-scroll-return').click()");if(mode!=='aof'){
  const toggle="document.querySelector('.pt-filter-quick [role=switch]')";
  const edit="document.querySelector('.pt-filter-quick button:last-child')";
  const top=await js("document.querySelector('main').scrollTop");
  await js(toggle+".click()");
  await wait("!!document.querySelector('.pt-filter-presets')");
  assert.equal(await js(toggle+".getAttribute('aria-checked')"),'false');
  await js("document.querySelector('.pt-filter-presets div button').click()");
  assert.equal(await js("document.querySelector('main').scrollTop"),top);
  await wait("JSON.parse(localStorage.getItem('poker-career-save:/'))?.state?.handFilter?.enabled===true");
  await go('','.pt-choices');
  assert.equal(await js(toggle+".getAttribute('aria-checked')"),'true');
  await js(toggle+".click()");
  await wait(toggle+".getAttribute('aria-checked')==='false'");
  await js(edit+".click()");
  await wait("document.querySelector('.hand-filter-panel').open");
}
console.log(mode,'PASS')}
for(const [mode,callLabel,preview] of [
  ['cash','跟注 29.5 BB','加注再投入 59 BB · 餘下 12 BB'],
  ['blind','跟注 28.5 BB','加注再投入 58 BB · 餘下 12 BB'],
  ['check','過牌','下注再投入'],
  ['short','跟注 7 BB',''],
]){
  await go(mode,'.pt-choices');
  await js("document.querySelector('main').scrollTop=0");
  await pause(180);
  await wait(`document.querySelector('.pt-choices .call-action')?.textContent===${JSON.stringify(callLabel)}`);
  assert((await js("document.querySelector('.raise-cost').textContent")).includes(preview));
  if(mode==='cash'){
    assert.equal(await js("document.querySelector('.recent-action .pt-wager').textContent"),'下注 29.5 BB');
    assert.equal(await js("document.querySelector('.pt-seat.acting .pt-action').textContent"),'輪到你');
    if(process.env.POKER_EVIDENCE_DIR){
      const {data}=await call('Page.captureScreenshot');
      fs.writeFileSync(process.env.POKER_EVIDENCE_DIR+'/turn-after.png',Buffer.from(data,'base64'));
    }
  }
}
for(const [width,height] of [[390,844],[393,852],[440,956],[390,660]]){
  await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
  await go('cash','.pt-choices');
  await js("document.querySelector('main').scrollTop=0");
  await pause(200);
  assert(await js("document.querySelectorAll('.pt-seat').length===8 && document.querySelector('main').scrollWidth<=document.querySelector('main').clientWidth"));
  if(height>=844)assert(await js("document.querySelector('.pt-choices').getBoundingClientRect().bottom<=innerHeight+1"));
}
await call('Emulation.setDeviceMetricsOverride',{width:430,height:932,deviceScaleFactor:1,mobile:true});
await go('split','.pt-result-summary');
await wait("document.querySelector('.pt-result-summary').innerText.includes('你同 2 位對手平分主池，分得 13.33 BB')");
if(process.env.POKER_EVIDENCE_DIR){
  const {data}=await call('Page.captureScreenshot');
  fs.writeFileSync(process.env.POKER_EVIDENCE_DIR+'/player-split.png',Buffer.from(data,'base64'));
}
console.log('Decision labels and split-pot summary PASS');

// Exercise real flights and check the end transform against current DOM anchors.
await call("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"no-preference"}]});
for(const [width,height,mode] of [[430,932,'normal'],[390,844,'fast'],[360,740,'normal'],[1440,900,'normal'],[430,932,'off']]){
  await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<700});
  await go('deal8','.result-panel');
  if(width<700)await js("document.querySelector('main').scrollTop=0");
  await js(`(()=>{const select=document.querySelector('.standard-motion-control select');select.value='${mode}';select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await wait(`document.querySelector('main.app-shell').classList.contains('standard-motion-${mode}')`);
  await js("document.querySelector('.result-panel>button').click()");
  await wait("!document.querySelector('.result-panel')");
  if(mode==='off'){
    assert.equal(await js("document.querySelectorAll('.table-motion-layer span').length"),0);
    continue;
  }
  await wait("!!document.querySelector('.table-motion-card')");
  const geometries=await js(`[...document.querySelectorAll('.table-motion-card')].map(token=>{
    const layer=token.parentElement;
    const [,seat,card]=token.dataset.to.split(':');
    const parent=document.querySelector('[data-motion-seat="'+seat+'"]');
    const node=seat==='0'?document.querySelectorAll('.pt-seat[data-motion-seat="0"] .pt-pocket .pt-card,.hero-hole .card')[+card]:parent.querySelectorAll('.pt-pocket .pt-card,.mini-hole .card')[+card];
    const dst=node.getBoundingClientRect(), box=layer.getBoundingClientRect();
    const end=token.getAnimations()[0].effect.getKeyframes().at(-1).transform;
    const values=end.split("translate(")[1]?.split("px");
    const x=(dst.left+dst.width/2-box.left)/(box.width/layer.offsetWidth),y=(dst.top+dst.height/2-box.top)/(box.height/layer.offsetHeight);
    return {error:values?Math.hypot(+values[0]-x,+values[1].replace(", ","")-y):999,pointer:getComputedStyle(layer).pointerEvents,hidden:node.style.visibility,duration:token.getAnimations()[0].effect.getTiming().duration};
  })`);
  assert.equal(geometries.length,16);
  for(const geometry of geometries){
    assert(geometry.error<2,JSON.stringify(geometry));assert.equal(geometry.pointer,'none');
    assert.equal(geometry.hidden,'hidden');assert.equal(geometry.duration,mode==='fast'?110:220);
  }
  if(process.env.POKER_EVIDENCE_DIR && width===430 && mode==='normal'){
    const {data}=await call('Page.captureScreenshot');fs.writeFileSync(process.env.POKER_EVIDENCE_DIR+'/sprint02-deal.png',Buffer.from(data,'base64'));
  }
  if(width===430 && mode==='normal'){
    const perf=await call('Runtime.evaluate',{expression:`new Promise(resolve=>{let previous=performance.now(),start=previous,gaps=[];function frame(now){gaps.push(now-previous);previous=now;if(now-start<500)requestAnimationFrame(frame);else resolve({frames:gaps.length,elapsed:now-start,maxGap:Math.max(...gaps)})}requestAnimationFrame(frame)})`,awaitPromise:true,returnByValue:true});
    console.log('Headless Chrome rAF sample',perf.result.value);
  }
  if(width===360){await call('Emulation.setDeviceMetricsOverride',{width:740,height:360,deviceScaleFactor:1,mobile:true});await wait("document.querySelectorAll('.table-motion-layer span').length===0");}
  else await wait("document.querySelectorAll('.table-motion-card').length===0");
  assert(await js("!document.querySelector('.table-motion-card')"));
  console.log(width,height,mode,'card destinations',geometries.length,'max error',Math.max(...geometries.map(g=>g.error)));
}
await call('Emulation.setDeviceMetricsOverride',{width:430,height:932,deviceScaleFactor:1,mobile:true});
await go('motion-river','.pt-choices');
assert.equal(await js("document.querySelectorAll('.pt-seat:not([data-motion-seat=\"0\"]) .pt-card-back').length"),4);
await js("(()=>{const button=document.querySelector('.pt-choices .call-action');button.click();button.click();})()");
await wait("!!document.querySelector('[data-event-type=PLAYER_BET]')");
await wait("!!document.querySelector('[data-event-type=COLLECT_BETS]')");
await wait("document.querySelectorAll('[data-event-type=POT_AWARD]').length===3");
const awards=await js("[...document.querySelectorAll('[data-event-type=POT_AWARD]')].map(e=>[e.dataset.to,e.textContent])");
assert.deepEqual(awards.sort(),[['seat:0','+10'],['seat:1','+10'],['seat:2','+10']]);
const payoutError=await js(`Math.max(...[...document.querySelectorAll('[data-event-type=POT_AWARD]')].map(token=>{
  const seat=document.querySelector('[data-motion-seat="'+token.dataset.to.split(':')[1]+'"]');
  const dst=seat.getBoundingClientRect(),layer=token.parentElement,box=layer.getBoundingClientRect();
  const values=token.getAnimations()[0].effect.getKeyframes().at(-1).transform.split('translate(')[1].split('px');
  return Math.hypot(+values[0]-(dst.left+dst.width/2-box.left)/(box.width/layer.offsetWidth),+values[1].replace(', ','')-(dst.top+dst.height/2-box.top)/(box.height/layer.offsetHeight));
}))`);
assert(payoutError<2,payoutError);
console.log('Payout max destination error',payoutError);
if(process.env.POKER_EVIDENCE_DIR){
  const {data}=await call('Page.captureScreenshot');fs.writeFileSync(process.env.POKER_EVIDENCE_DIR+'/sprint02-ordinary-split.png',Buffer.from(data,'base64'));
}
await wait("document.querySelectorAll('.table-motion-layer span').length===0");
await go('motion-turn','.pt-choices');
await js("window.__reveals=[];new MutationObserver(records=>{for(const r of records)if(r.attributeName==='data-motion-reveal' && r.target.dataset.motionReveal) window.__reveals.push(r.target.dataset.motionReveal)}).observe(document.querySelector('.felt'),{subtree:true,attributes:true,attributeFilter:['data-motion-reveal']});true");
await js("document.querySelector('.pt-choices .call-action').click()");
await wait("window.__reveals.includes('REVEAL_RIVER') || (document.querySelector('.pt-seat.acting[data-motion-seat=\"0\"]') && document.querySelectorAll('.pt-board .pt-card:not([data-card=\"\"])').length===5)");
await wait("!!document.querySelector('.pt-seat.acting[data-motion-seat=\"0\"]') || !!document.querySelector('.result-panel')");
assert(await js("![...document.querySelectorAll('.pt-board .pt-card,.pt-seat[data-motion-seat=\"0\"] .pt-card')].some(e=>e.style.visibility==='hidden')"));
console.log('Live call, street collection, ordinary split awards, and river reveal PASS');
await go('motion-refund','.pt-choices');
await js("document.querySelector('.pt-choices .danger').click()");
await wait("!!document.querySelector('[data-event-type=REFUND_CHIPS]')");
assert.equal(await js("document.querySelector('[data-event-type=REFUND_CHIPS]').dataset.to"),'seat:1');
assert.equal(await js("document.querySelector('[data-event-type=REFUND_CHIPS]').textContent"),'退回 9.5');
await wait("document.querySelectorAll('.table-motion-layer span').length===0");
console.log('Uncalled wager refund PASS');
await go('motion-tournament','.pt-choices');
assert((await js("document.querySelector('.pt-choices .call-action').textContent")).includes('籌碼'));
await js("document.querySelector('.pt-choices .call-action').click()");
await wait("document.querySelectorAll('[data-event-type=POT_AWARD]').length===3");
await wait("document.querySelectorAll('.table-motion-layer span').length===0");
console.log('Tournament ordinary animated settlement PASS');
await go('deal8','.result-panel');
await js("document.querySelector('.result-panel>button').click()");
await wait("!!document.querySelector('.table-motion-card')");
await js("(()=>{const select=document.querySelector('.standard-motion-control select');select.value='off';select.dispatchEvent(new Event('change',{bubbles:true}));})()");
await wait("document.querySelector('main.app-shell').classList.contains('standard-motion-off') && !document.querySelector('.table-motion-card')");
assert(await js("![...document.querySelectorAll('.pt-card')].some(e=>e.style.visibility==='hidden')"));
console.log('Mid-flight mode switch reconciles masked cards PASS');
for(const mode of ['motion-ready','motion-ready-tournament']){
  await go(mode,'.pt-choices');
  await js("document.querySelector('main').scrollTop=0");
  await js("document.querySelector('.pt-choices .call-action').click()");
  await wait("document.querySelector('.pt-header .pt-meta').textContent.includes('河牌')");
  const critical=await js(`({
    active:!!document.querySelector('.pt-seat.acting[data-motion-seat="0"]'),
    board:[...document.querySelectorAll('.pt-board .pt-card')].filter(e=>e.dataset.card && getComputedStyle(e).visibility==='visible').length,
    hole:[...document.querySelectorAll('.pt-seat[data-motion-seat="0"] .pt-card')].filter(e=>e.dataset.card && getComputedStyle(e).visibility==='visible').length,
    enabled:!document.querySelector('.pt-choices .call-action').disabled
  })`);
  assert.deepEqual(critical,{active:true,board:5,hole:2,enabled:true});
  if(mode==='motion-ready')await evidence('sprint02-after-ready');
  console.log(mode,'decision readiness PASS');
}
async function confirmCall(){
  const action=js("document.querySelector('.pt-choices .call-action,.controls>.call-action').click()");
  await pause(100);
  await call('Page.handleJavaScriptDialog',{accept:true});
  await action;
}
async function evidence(name){
  if(process.env.POKER_EVIDENCE_DIR){const {data}=await call('Page.captureScreenshot');fs.writeFileSync(process.env.POKER_EVIDENCE_DIR+'/'+name+'.png',Buffer.from(data,'base64'))}
}
await go('motion-allin','.pt-choices');
await confirmCall();
await wait("!!document.querySelector('.standard-lead-in')");
assert.equal(await js("document.querySelectorAll('.standard-lead-in [data-motion-seat=\"1\"] .card-back').length"),2);
await wait("!!document.querySelector('.standard-lead-in [data-event-type=PLAYER_BET]')");
await evidence('sprint02-allin');
await wait("!!document.querySelector('.standard-lead-in [data-event-type=COLLECT_BETS]')");
await wait("!!document.querySelector('.peel-card canvas')");
assert.equal(await js("document.querySelector('.peel-card').textContent"),'');
assert.equal(await js("!!document.querySelector('main.app-shell')"),false);
await evidence('sprint02-squeeze');
const rect=await js("(()=>{const b=document.querySelector('.peel-card').getBoundingClientRect();return {x:b.left+3,y:b.top+b.height/2,w:b.width}})()");
await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:rect.x,y:rect.y}]});
await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:rect.x+rect.w*.35,y:rect.y}]});
await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
assert(await js("!!document.querySelector('.peel-card canvas')"));
await evidence('sprint02-partial-squeeze');
await js("(()=>{const btn=document.querySelector('.peel-actions button');btn.click();btn.click()})()");
await wait("document.querySelector('.standard-cinema-actions button:last-child')?.innerText.includes('查看結果')");
assert(await js("!!document.querySelector('.cinema-best-five .card-winning')"));
await wait("JSON.parse(localStorage.getItem('poker-career-save:/'))?.state?.game?.finished");
const settled=await js("JSON.stringify(JSON.parse(localStorage.getItem('poker-career-save:/')).state.game.players.map(p=>p.stack))");
await js("document.querySelector('.standard-cinema-actions button:last-child').click()");
await wait("!!document.querySelector('.pt-result-summary')");
assert.equal(await js("document.querySelectorAll('.table-motion-layer [data-event-type=POT_AWARD]').length"),0);
assert.equal(await js("JSON.stringify(JSON.parse(localStorage.getItem('poker-career-save:/')).state.game.players.map(p=>p.stack))"),settled);
console.log('Final call, cinematic lead-in, drag and duplicate tap PASS');
await go('motion-sidepot','.pt-choices');
await confirmCall();
await wait("!!document.querySelector('.peel-actions button')");
await js("document.querySelector('.peel-actions button').click()");
await wait("document.querySelector('.standard-pot-result')?.innerText.includes('邊池')");
assert(await js("!!document.querySelector('.cinema-best-five .card-winning')"));
await evidence('sprint02-sidepot');
const showdownPerf=await call('Runtime.evaluate',{expression:`new Promise(resolve=>{let previous=performance.now(),start=previous,gaps=[];function frame(now){gaps.push(now-previous);previous=now;if(now-start<250)requestAnimationFrame(frame);else resolve({frames:gaps.length,elapsed:now-start,maxGap:Math.max(...gaps)})}requestAnimationFrame(frame)})`,awaitPromise:true,returnByValue:true});
console.log('Headless cinematic rAF sample',showdownPerf.result.value);
await wait("document.querySelector('.standard-pot-result')?.innerText.includes('退回')");
assert.equal(await js("document.querySelectorAll('.standard-cinema-player.winner').length"),0);
await js("document.querySelector('.standard-cinema-actions button:last-child').click()");
await wait("!!document.querySelector('.pt-result-summary')");
console.log('Side pot winner emphasis and refund distinction PASS');
for(const label of ['全押 · 收集籌碼','全押對決','FLOP','TURN','RIVER','逐池結算']){
  await go('motion-skip','.pt-choices');
  await confirmCall();
  await wait(`document.querySelector('.standard-cinema header strong')?.textContent.includes(${JSON.stringify(label)})`);
  await js("document.querySelector('.cinema-lead-skip,.standard-cinema-actions button:last-child').click()");
  await wait("!!document.querySelector('.pt-result-summary')");
  assert.equal(await js("document.querySelectorAll('.table-motion-layer [data-event-type=POT_AWARD]').length"),0);
}
console.log('Skip every cinematic stage PASS');
await go('motion-two-run','.runout-actions');
await js("document.querySelectorAll('.runout-actions button')[1].click()");
for(let i=0;i<2;i++){
  await wait("!!document.querySelector('.peel-actions button')");
  if(i===0){
    const centre=await js("(()=>{const b=document.querySelector('.peel-card').getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}})()");
    await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[centre]});
    await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  }else await js("document.querySelector('.peel-actions button').click()");
  if(i===0)await wait("!document.querySelector('.peel-actions button')");
}
for(let i=0;i<2;i++){
  await wait(`document.querySelector('.standard-pot-result')?.innerText.includes('第 ${i+1} 次')`);
  const correctBoard=await js(`(()=>{
    const state=JSON.parse(localStorage.getItem('poker-career-save:/')).state;
    const board=state.game.runoutBoards[${i}];
    const glyph={s:'♠',h:'♥',d:'♦',c:'♣'},rank={14:'A',13:'K',12:'Q',11:'J',10:'T'};
    const expected=board.map(card=>(rank[card.rank]??card.rank)+glyph[card.suit]);
    const visible=[...document.querySelectorAll('.standard-cinema-board .card')].map(card=>card.getAttribute('aria-label'));
    return JSON.stringify(expected)===JSON.stringify(visible);
  })()`);
  assert(correctBoard,'award uses its own runout board');
}
await js("document.querySelector('.standard-cinema-actions button:last-child').click()");
await wait("!!document.querySelector('.pt-result-summary')");
console.log('Each multi-runout award uses its own board PASS');
for(const [width,height] of [[390,844],[360,740],[1440,900]]){
  await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<700});
  await go('motion-allin-fast','.controls .call-action');
  await confirmCall();
  await wait("!!document.querySelector('.peel-card canvas')");
  assert(await js("document.documentElement.scrollWidth<=innerWidth && document.querySelector('.peel-card').getBoundingClientRect().width<=innerWidth"));
  await js("document.querySelector('.peel-actions button:last-child').click()");
  await wait("!!document.querySelector('.result-panel')");
  console.log(width,height,'fast cinematic and squeeze PASS');
}
await call('Emulation.setDeviceMetricsOverride',{width:430,height:932,deviceScaleFactor:1,mobile:true});
await go('motion-squeeze','.runout-actions');
await js("document.querySelectorAll('.runout-actions button')[1].click()");
await wait("!!document.querySelector('.peel-actions button')");
assert.equal(await js("!!document.querySelector('main.app-shell')"),false);
await js("document.querySelector('.peel-actions button').click()");
await wait("document.querySelector('.standard-cinema header')?.textContent.includes('第 2 / 2 次') && !!document.querySelector('.peel-actions button')");
await js("document.querySelector('.peel-actions button').click()");
await wait("document.querySelector('.standard-cinema-actions button:last-child')?.innerText.includes('查看結果')");
await js("document.querySelector('.standard-cinema-actions button:last-child').click()");
await wait("!!document.querySelector('.pt-result-summary')");
assert.equal(await js("document.querySelectorAll('.table-motion-layer span').length"),0);
console.log('Off + manual two-run River Squeeze, no duplicate ordinary award PASS');
await go('aof-squeeze','.pt-native');
await wait("!!document.querySelector('.peel-actions button')");
await js("document.querySelector('.peel-actions button').click()");
await wait("!!document.querySelector('.pt-settlement .aof-jam')");
await js("document.querySelector('.pt-settlement .aof-jam').click()");
await wait("!!document.querySelector('.table-motion-card') || !!document.querySelector('.pt-seat.acting[data-motion-seat=\"0\"]')");
await wait("document.querySelectorAll('.table-motion-card').length===0");
console.log('AOF manual River and next-hand deal PASS');
await go('motion-auto-fold','.pt-choices');
await wait("!!document.querySelector('.pt-result-summary')");
await wait("!!document.querySelector('[data-event-type=POT_AWARD]')");
await wait("!document.querySelector('[data-event-type=POT_AWARD]')");
assert(await js("!!document.querySelector('.pt-result-summary') && document.querySelector('.pt-header .pt-meta').textContent.includes('#2')"));
await wait("!document.querySelector('.pt-result-summary') && document.querySelector('.pt-header .pt-meta').textContent.includes('#3')");
assert(await js("document.querySelectorAll('.pt-seat').length===2"));
console.log('Auto-fold auto-next waits for pending awards PASS');
await go('motion-river','.pt-choices');
await js("document.querySelector('.pt-choices .call-action').click()");
await wait("!!document.querySelector('[data-event-type=POT_AWARD]')");
const oldEvent=await js("document.querySelector('[data-event-type=POT_AWARD]').dataset.eventId");
await js("document.querySelector('.result-panel>button').click()");
await wait("!document.querySelector('.result-panel')");
assert(!await js(`[...document.querySelectorAll('[data-event-id]')].some(e=>e.dataset.eventId===${JSON.stringify(oldEvent)})`));
console.log('Manual next hand cancels old awards PASS');
await go('motion-quick-fold','.pt-choices');
await js("document.querySelector('.pt-choices .danger').click()");
await wait("!!document.querySelector('.pt-result-summary')");
const quickStart=Date.now();
await wait("!document.querySelector('.pt-result-summary') && document.querySelector('.pt-header .pt-meta').textContent.includes('#3')");
assert(Date.now()-quickStart<1800);
console.log('Quick Fold auto-next remains fast PASS',Date.now()-quickStart);
await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
await go('split','.result-panel');await js("document.querySelector('.result-panel>button').click()");
await wait("!document.querySelector('.result-panel')");
assert.equal(await js("document.querySelectorAll('.table-motion-layer span').length"),0);
console.log('Reduced motion PASS');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{fixture.kill();proc.kill();clearTimeout(timer)});
