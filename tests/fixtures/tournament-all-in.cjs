const fs = require('node:fs');
const ts = require('typescript');
for (const ext of ['.ts', '.tsx']) require.extensions[ext] = (mod, file) => {
  let source = fs.readFileSync(file, 'utf8');
  if (file.endsWith('/app/page.tsx')) {
    source += '\nexport { act, newHand, seededRandom, tournamentAllInCall, legacyTournamentAllInCall };';
  }
  mod._compile(ts.transpileModule(source, {compilerOptions:{
    module:ts.ModuleKind.CommonJS, jsx:ts.JsxEmit.ReactJSX, target:ts.ScriptTarget.ES2022
  }}).outputText, file);
};
const engine = require('../../app/page.tsx');

function fixture(remaining, covers, atTable = remaining > 3 ? 8 : 3, mtt = remaining !== atTable) {
  const actor = 1, opponent = 0;
  const stacks = [40, covers ? 90 : 40, 100, ...Array(atTable - 3).fill(120)];
  const dealt = engine.newHand(stacks, 0, 17, engine.seededRandom(64131), undefined, 'b14-fixture', 0, .5, 1, 0, []);
  const contributions = [40, 10, 6, ...Array(atTable - 3).fill(0)];
  const game = {
    ...dealt, currentBet:40, minRaise:30, preflopRaises:2, bb:2, bigBlindAntePaid:4,
    bigBlindAnte:4, turn:actor, pending:stacks.map((_, i) => i === actor),
    players:dealt.players.map((seat, i) => ({
      ...seat, stack:stacks[i]-contributions[i], totalBet:contributions[i], streetBet:i===opponent?40:i===actor?10:i===2?2:0,
      folded:i>1, allIn:i===opponent,
      ...(i===actor?{hole:[{rank:12,suit:'s'},{rank:12,suit:'h'}]}:{})
    })),
  };
  if (!mtt) return { game, actor, field:null };
  const ids = [...Array(remaining).keys()];
  const allStacks = [...stacks, ...Array(remaining-atTable).fill(120), ...Array(200-remaining).fill(0)];
  const field = {
    version:1, stacks:allStacks, handNo:17, heroPlace:null,
    tables:[ids.slice(0,atTable), ...ids.slice(atTable).reduce((tables, id, index) => {
      if (index % 8 === 0) tables.push([]);
      tables.at(-1).push(id);
      return tables;
    }, [])],
    finishes:allStacks.flatMap((stack, id) => stack ? [] : [{id,place:id+1,handNo:16}]),
  };
  return { game:{...game,mttSeatIds:field.tables[0]}, actor, field };
}
module.exports = { fixture, engine };
