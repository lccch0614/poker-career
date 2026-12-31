const {spawn}=require('node:child_process'),fs=require('node:fs'),assert=require('node:assert/strict');
// From the repo root after npm run build: node tests/mobile/replay-practice-browser.cjs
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

await call('Page.enable');
await call('Browser.getVersion').then(info => console.log(info.product, info.userAgent));

const modal = '.review-practice-layer[open]';
const savedState = "JSON.parse(localStorage.getItem('poker-career-save:/')).state";
const protectedSnapshot = `JSON.stringify((({game, handHistory, career, sessions, profitHistory, coachReviews}) =>
  ({game, handHistory, career, sessions, profitHistory, coachReviews}))(${savedState}))`;
const click = selector => js(`document.querySelector(${JSON.stringify(selector)}).click()`);
const text = selector => js(`document.querySelector(${JSON.stringify(selector)}).innerText`);
const button = (selector, content) => js(`[...document.querySelectorAll(${JSON.stringify(selector)})].find(b=>b.textContent.includes(${JSON.stringify(content)})).click()`);
async function openReview(mode) {
  await go(mode, mode === 'b13-active' ? '.open-history' : '.mode-home-footer button');
  await click(mode === 'b13-active' ? '.open-history' : '.mode-home-footer button');
  await wait("!!document.querySelector('.replay-action')");
}
async function openExact() {
  await click('.replay-practice-entry button');
  await wait(`!!document.querySelector('${modal} .practice-pick')`);
}
async function assertPrivate() {
  assert.equal(await js(`!!document.querySelector('${modal} .practice-feedback')`),false);
  assert.equal(await js("!!document.querySelector('.replayer,.study-review,.replay-results,.replay-showdown')"),false);
  assert.equal(await js(`document.querySelectorAll('${modal} .card').length`),7);
  assert.equal(await js(`document.querySelector('${modal}').contains(document.activeElement)`),true);
  assert.equal(await js(`document.querySelector('${modal}').scrollWidth <= innerWidth + 1`),true);
  assert.equal(await js(`[...document.querySelectorAll('${modal} .practice-actions button, ${modal} .practice-return')]
    .every(b => b.getBoundingClientRect().height >= 44)`),true);
  assert.doesNotMatch(await text(modal), /原本選擇|收池|派彩|加注至 24 BB/);
}
async function restoreReplay(snapshot, marker) {
  await click(modal + ' .practice-return');
  await wait("!!document.querySelector('.replay-action')");
  assert.equal(await text('.replay-action'), marker);
  assert.equal(await js(protectedSnapshot), snapshot);
  assert.equal(await js("document.activeElement.matches('[data-replay-practice]')"),true);
}
for (const [width,height,mobile] of [[430,932,true], [360,740,true], [1440,900,false]]) {
  await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
  await call('Emulation.setTouchEmulationEnabled',{enabled:mobile});
  await openReview('b13-review');
  await wait("document.querySelector('.review-header-actions').innerText.includes('Study ON')");
  await button('.street-jumps button','河牌');
  await button('.replay-nav button','下一步');
  await button('.replay-nav button','下一步');
  await wait("!!document.querySelector('[data-replay-practice=current]')");
  const marker = await text('.replay-action');
  const saved = await js(protectedSnapshot);
  const scroll = await js("(()=>{const b=document.querySelector('[data-replay-practice=current]');b.scrollIntoView({block:'center'});return document.querySelector('.replayer').scrollTop})()");
  await openExact();
  await assertPrivate();
  assert.match(await text('.practice-facts'), /跟注前底池\s+30 BB/);
  assert.match(await text('.practice-facts'), /實際要補\s+10 BB/);
  if (width === 430) {
    await js("(()=>{const b=document.querySelectorAll('.practice-actions button')[1];b.click();b.click()})()");
  } else if (width === 360) {
    const b = await js("(()=>{const b=document.querySelector('.practice-actions button:last-child');b.scrollIntoView({block:'nearest'});const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
    await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[b]});
    await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  } else {
    await js("document.querySelector('.practice-actions button').focus()");
    assert.equal(await js("document.activeElement.matches(':focus-visible')"),true);
    await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,nativeVirtualKeyCode:36,text:'\r',unmodifiedText:'\r'});
    await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  }
  await wait("!!document.querySelector('.practice-feedback')");
  const feedback = await text('.practice-feedback');
  assert.match(feedback,/原本選擇\s+加注至 24 BB/);
  assert.match(feedback,width===430?/今次選擇\s+跟注 10 BB/:width===360?/今次選擇\s+加注至 20 BB/:/今次選擇\s+棄牌/);
  assert.match(feedback,/25%/);
  assert.equal(await js("document.querySelectorAll('.practice-feedback').length"),1);
  assert.equal(await js("document.querySelectorAll('.practice-pick button').length"),0);
  if (width === 430 && process.env.POKER_PRACTICE_SCREENSHOT) {
    const result = await call('Page.captureScreenshot',{format:'png'});
    fs.writeFileSync(process.env.POKER_PRACTICE_SCREENSHOT,Buffer.from(result.data,'base64'));
  }
  if (width === 430) {
    await click('.practice-feedback > button');
    await wait("document.querySelector('.scenario-heading h3')?.textContent==='River Bluff-catch'");
  }
  await restoreReplay(saved,marker);
  assert.ok(Math.abs(await js("document.querySelector('.replayer').scrollTop")-scroll)<=2);
  console.log(`${width}×${height}: practice facts, private cards excluded, one answer, comparison and exact return PASS`);
}

await openReview('b13-legacy');
const legacySource = await js(protectedSnapshot);
const legacyMarker = await text('.replay-action');
await click('.replay-practice-entry button');
await wait("document.querySelector('.scenario-heading h3')?.textContent==='River Overbet'");
assert.match(await text(modal),/舊紀錄資料不足/);
assert.equal(await js("!!document.querySelector('.practice-pick')"),false);
await restoreReplay(legacySource,legacyMarker);
console.log('Legacy fallback is labeled and uses its own topic PASS');

await openReview('b13-overbet');
await openExact();
await button('.practice-actions button','跟注');
await wait("!!document.querySelector('.practice-feedback')");
await click('.practice-feedback > button');
await wait("document.querySelector('.scenario-heading h3')?.textContent==='River Overbet'");
console.log('Exact overbet drill routes to matched trainer PASS');

await openReview('b13-no-raise');
await openExact();
assert.equal(await js("document.querySelectorAll('.practice-actions button').length"),2);
assert.match(await text('.practice-pick'),/唔可以加注/);
console.log('All-in opponent keeps illegal raise unavailable PASS');

await openReview('b13-active');
assert.equal(await js("!!document.querySelector('.replay-practice-entry button')"),false);
console.log('Unfinished live hand cannot open historical practice PASS');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{fixture.kill();proc.kill();clearTimeout(timer)});
