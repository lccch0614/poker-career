const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../dist'),html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const {version}=require('../package.json');
assert(html.includes(`name="poker-career-version" content="${version}"`),'Build version does not match package.json');
console.log('Release manifest',version);
const assets=[...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(m=>m[1]).filter(a=>!/^https?:|^data:|^#/.test(a));
assert(assets.some(a=>a.endsWith('.js'))&&assets.some(a=>a.endsWith('.css')),'Missing relative JS/CSS assets');
for(const asset of assets){assert(asset.startsWith('./'),`GitHub Pages requires a relative local asset: ${asset}`);const f=path.resolve(root,asset);assert(f.startsWith(root+path.sep)&&fs.statSync(f).size>0,asset);console.log(asset,fs.statSync(f).size,'bytes');}
console.log('Deployment entry and all referenced local assets verified');
