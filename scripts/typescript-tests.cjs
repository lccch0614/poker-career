// Use the project's locked TypeScript compiler; no extra runner or network dependency.
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
require.extensions['.ts']=(mod,filename)=>mod._compile(ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,filename);
const dir=path.resolve(__dirname,'../tests');
for(const name of fs.readdirSync(dir).filter(x=>x.endsWith('.test.ts')).sort())require(path.join(dir,name));
