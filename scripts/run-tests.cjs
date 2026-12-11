const {readdirSync}=require('node:fs');
const {spawnSync}=require('node:child_process');
const {resolve}=require('node:path');
const root=resolve(__dirname,'..');
const files=readdirSync(resolve(root,'tests')).filter(x=>x.endsWith('.test.cjs')).sort();
const ts=readdirSync(resolve(root,'tests')).filter(x=>x.endsWith('.test.ts')).sort();
if(!files.length||!ts.length)throw Error('Missing test suite');
console.log(`Discovered ${files.length} CommonJS and ${ts.length} TypeScript test files`);
let failed=false;
for(const args of [['--test',...files.map(x=>'tests/'+x)],['--test','scripts/typescript-tests.cjs']]){
 const r=spawnSync(process.execPath,args,{cwd:root,stdio:'inherit'});if(r.error)throw r.error;if(r.status!==0)failed=true;
}
process.exitCode=failed?1:0;
