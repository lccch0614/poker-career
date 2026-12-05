const fs = require('node:fs');
const ts = require('typescript');

// The existing TypeScript tests use extensionless imports.
require.extensions['.ts'] = (module, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  module._compile(compiled.outputText, filename);
};

for (const filename of fs.readdirSync(__dirname).filter(name => name.endsWith('.test.ts')).sort()) {
  require(`./${filename}`);
}
