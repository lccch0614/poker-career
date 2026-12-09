const {spawn}=require('node:child_process'),fs=require('node:fs'),assert=require('node:assert/strict');
// From the repo root after npm run build: node tests/mobile/audio-browser.cjs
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
await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
await call('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{
  const Original=window.AudioContext;
  window.audit={contexts:0,starts:[],active:0,max:0,buffers:0};
  if(!Original)return;
  window.AudioContext=class extends Original{
    constructor(...args){super(...args);audit.contexts++;window.auditContext=this;}
    createBuffer(...args){audit.buffers++;return super.createBuffer(...args);}
    createBufferSource(){const source=super.createBufferSource();const start=source.start.bind(source);source.start=(...args)=>{start(...args);audit.starts.push({time:performance.now(),duration:source.buffer.duration});audit.active++;audit.max=Math.max(audit.max,audit.active);source.addEventListener('ended',()=>audit.active--,{once:true});};return source;}
  };
})()`});
async function gesture(expression){const r=await call('Runtime.evaluate',{expression,userGesture:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description);return r.result.value}
async function enable(){
  await wait("!!document.querySelector('.audio-settings input')");
  await gesture("(()=>{let el=document.querySelector('.audio-settings');el.open=true;const box=el.querySelector('input[type=checkbox]');if(!box.checked)box.click();else document.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));return true})()");
  await wait("window.auditContext?.state==='running'");
  await pause(120);
  assert.equal(await js("audit.contexts"),1);
}
for(const [mode,width,height] of [['motion-river',430,932],['motion-tournament',390,844],['motion-river',1440,900]]){
  await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<700});
  await go(mode,'.controls .call-action,.pt-choices .call-action');
  assert.equal(await js("audit.contexts"),0);
  await enable();const before=await js("audit.starts.length");
  await js("window.frameSample=[];(()=>{let start=performance.now(),prev=start;function frame(t){frameSample.push(t-prev);prev=t;if(t-start<500)requestAnimationFrame(frame)}requestAnimationFrame(frame)})()");
  await gesture("window.clicked=performance.now();document.querySelector('.pt-choices .call-action,.controls .call-action').click()");
  await wait("audit.starts.length>"+before);
  const latency=await js("audit.starts["+before+"].time-clicked");
  await wait("!!document.querySelector('.result-panel')");
  await wait('audit.starts.some(s=>Math.abs(s.duration-.25)<.001)');await pause(850);
  const result=await js("audit");
  assert(result.max<=6);assert(result.starts.length>before);assert(result.starts.some(s=>Math.abs(s.duration-.15)<.001),'call cue');assert(result.starts.some(s=>Math.abs(s.duration-.25)<.001),'award cue');console.log(mode,width,height,'PASS latency ms',latency,'audio',JSON.stringify(result),'frame max gap',await js('Math.max(...frameSample)'));
}
await call('Emulation.setDeviceMetricsOverride',{width:430,height:932,deviceScaleFactor:1,mobile:true});
await go('aof','.aof-actions');await enable();
const before=await js("audit.starts.length");
await gesture("document.querySelector('.aof-actions button:not([disabled])').click()");
await wait("audit.starts.length>"+before);
console.log('AOF audio PASS',await js("audit"));
await go('motion-river','.pt-choices');await enable();
await gesture("document.querySelector('.audio-settings input[type=checkbox]').click()");
const muted=await js("audit.starts.length");
await js("document.querySelector('.pt-choices .call-action').click()");
await wait("!!document.querySelector('.result-panel')");await pause(1000);
assert.equal(await js("audit.starts.length"),muted);console.log('Mute does not block payout PASS');
await go('deal8','.result-panel');await enable();
await gesture("document.querySelector('.result-panel>button').click()");
await wait("!!document.querySelector('.table-motion-card') && audit.starts.some(s=>Math.abs(s.duration-.085)<.001)");
await js("(()=>{const select=document.querySelector('.standard-motion-control select');select.value='off';select.dispatchEvent(new Event('change',{bubbles:true}));})()");
await wait("document.querySelector('main.app-shell').classList.contains('standard-motion-off') && !document.querySelector('.table-motion-card')");
const cancelledAt=await js("performance.now()");await pause(1000);
assert(await js("!audit.starts.some(s=>s.time>="+cancelledAt+" && Math.abs(s.duration-.085)<.001)"),"cancelled deals must not reach new mode");
assert(await js("audit.max<=6 && audit.contexts===1"));
console.log('Deal8, switch mid-flight, no stale scheduled audio and resource cleanup PASS');
await go('motion-quick-fold','.pt-choices');await enable();
await gesture("document.querySelector('.pt-choices .danger').click()");
await wait("!!document.querySelector('.pt-result-summary')");
await wait("!document.querySelector('.pt-result-summary') && document.querySelector('.pt-header .pt-meta').textContent.includes('#3')");
const nextHandAt=await js("performance.now()");
await pause(700);
assert(await js("audit.max<=6 && audit.contexts===1"));
assert(await js("!audit.starts.some(s=>s.time>="+nextHandAt+" && Math.abs(s.duration-.25)<.001)"));
console.log('Quick Fold auto-next with enabled audio and no late award PASS');
await go('motion-allin-fast','.pt-choices');await enable();
const action=gesture("document.querySelector('.pt-choices .call-action').click()");await pause(100);await call('Page.handleJavaScriptDialog',{accept:true});await action;
if(await js("!!document.querySelector('.runout-actions button')")) await js("document.querySelector('.runout-actions button').click()");
await wait("!!document.querySelector('.peel-actions button')");
await gesture("document.querySelector('.peel-actions button').click()");
await wait("!!document.querySelector('.standard-cinema-actions button:last-child')");
await js("document.querySelector('.standard-cinema-actions button:last-child').click()");
await wait("!!document.querySelector('.pt-result-summary')");
assert(await js("audit.max<=6 && audit.contexts===1 && audit.starts.length>=2"));
console.log('Fast cinematic with enabled sound PASS');
await go('motion-squeeze','.runout-actions');
await gesture("document.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))");
await enable();
await js("document.querySelectorAll('.runout-actions button')[1].click()");
for(let i=0;i<2;i++){
  await wait("!!document.querySelector('.peel-actions button')");
  const count=await js("audit.starts.filter(s=>Math.abs(s.duration-.22)<.001).length");
  await gesture("document.querySelector('.peel-actions button').click()");
  await wait("audit.starts.filter(s=>Math.abs(s.duration-.22)<.001).length>"+count);
  if(i===0){await wait("document.querySelector('.standard-cinema header')?.textContent.includes('第 2 / 2 次') && !!document.querySelector('.peel-actions button')");await pause(100);}
}
await wait("document.querySelector('.standard-cinema-actions button:last-child')?.innerText.includes('查看結果')");
await js("document.querySelector('.standard-cinema-actions button:last-child').click()");
await wait("!!document.querySelector('.pt-result-summary')");
const count=await js("audit.starts.length");
await pause(550);assert.equal(await js("audit.starts.length"),count);
await go('','.pt-result-summary');
assert.equal(await js("audit.contexts"),0);
assert.equal(await js("document.querySelector('.audio-settings input[type=checkbox]').checked"),true);
console.log('Two manual River reveals, Off mode, no historical replay, persistent preferences PASS');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{fixture.kill();proc.kill();clearTimeout(timer)});
