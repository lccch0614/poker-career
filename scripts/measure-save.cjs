const fs=require('node:fs'),ts=require('typescript'),{performance}=require('node:perf_hooks');
for(const ext of ['.ts','.tsx'])require.extensions[ext]=(m,f)=>{let src=fs.readFileSync(f,'utf8');if(f.endsWith('/app/page.tsx'))src+='\nexport {newHand,act,buildHandRecord,seededRandom};';m._compile(ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText,f)};
const {newHand,act,buildHandRecord,seededRandom}=require('../app/page.tsx'),{newCareerWallet,openCash,closeCash,restoreCareerWallet}=require('../app/career-bankroll.ts');
let wallet=newCareerWallet(),game;const history=[];
for(let i=0;i<1000;i++){wallet=openCash(wallet,'measure-'+i,1);wallet=closeCash(wallet,'measure-'+i,100);}
for(let i=0;i<100;i++){game=newHand(Array(8).fill(100),i%8,i+1,seededRandom(100+i),undefined,'measure-history');while(!game.finished)game=act(game,game.turn,'fold');history.push(buildHandRecord(game,[],'cash'));}
const state={version:2,savedAt:Date.now(),career:wallet,game,handHistory:history};let raw;const t=performance.now();for(let i=0;i<100;i++)raw=JSON.stringify(state);const serialize=(performance.now()-t)/100;const p=performance.now();for(let i=0;i<100;i++)restoreCareerWallet(JSON.parse(raw).career);const parseAndVerify=(performance.now()-p)/100;
console.log(JSON.stringify({transactions:wallet.transactions.length,hands:history.length,bytes:Buffer.byteLength(raw),meanSerializeMs:serialize,meanParseAndVerifyMs:parseAndVerify},null,2));
