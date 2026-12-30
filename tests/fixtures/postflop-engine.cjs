const fs = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');
const page = require.resolve('../../app/page.tsx');
const exportsLine = '\nexport { newHand, act, seededRandom, aiMove, captureFrame, mayRaise, advanceStreet, forcedRunoutReady, showdown };';

function compile(mod, filename, source) {
  mod._compile(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 }
  }).outputText, filename);
}

for (const ext of ['.ts', '.tsx']) require.extensions[ext] = (mod, filename) => {
  compile(mod, filename, fs.readFileSync(filename, 'utf8') + (filename === page ? exportsLine + '\nexport { proposePostflop };' : ''));
};

function loadBaseline(filename) {
  const baseline = new Module(page, module);
  baseline.filename = page;
  baseline.paths = module.paths;
  compile(baseline, page, fs.readFileSync(filename, 'utf8') + exportsLine);
  return baseline.exports;
}

module.exports = { current: require(page), loadBaseline };
