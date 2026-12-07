"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { compileNames, translate } = require("./localize_guides.cjs");
const dir = path.resolve(__dirname, "..");
const load = file => JSON.parse(fs.readFileSync(path.join(dir, file), "utf8").replace(/^\uFEFF/, ""));
const original = load("guides.json"), pt = load("guides.pt-BR.json"), labels = load("names.pt-BR.json");
const names = compileNames(labels, load("abilities.json"), load("builds.json"));

test("rendered text preserves timings, samples, direction and comparative numbers", () => {
  assert.equal(translate("Wins 53.5% of top-bracket ranked games and is picked in 20% of them; as carry, 57% over 21 top-bracket games.", names),
    "Vence 53,5% das ranqueadas de nível alto e é escolhido em 20% delas; como carregador, vence 57% em 21 partidas de nível alto.");
  assert.equal(translate("Farm: 14 last hits at 5:00, 27 at 10:00, 49 at 15:00 and 83 at 20:00 are the medians as offlane (48 pro games).", names),
    "Finalizações: as medianas como rota difícil são 14 finalizações aos 5:00, 27 aos 10:00, 49 aos 15:00 e 83 aos 20:00 (48 partidas profissionais).");
  assert.match(translate("Level 6 around 7:47; first Borrowed Time about 12 min later, used about 1.4 times per 10 minutes, 73% of casts in a fight with a kill. Expect it the moment a fight starts.", names),
    /7:47; usa Tempo Emprestado pela primeira vez cerca de 12 min depois.*1,4 vezes a cada 10 min; 73% dos usos/);
  assert.equal(translate("Item power spike: Blink Dagger around 13:57. They join 3.3 kills in the four minutes after it, against 1.4 before. Fight before it, not after.", names),
    "Pico de força com item: Adaga de Translocação por volta de 13:57. Participa de 3,3 abates nos quatro minutos seguintes, contra 1,4 nos quatro anteriores. Lute antes disso.");
  assert.match(translate("Ganks: joins a kill in another lane before 10:00 in 67% of games (other mid heroes: 17%), first around 6:08, most often their safe lane, which is your off lane. Call them missing.", names),
    /67% das partidas.*17%\).*6:08, geralmente na rota segura inimiga \(sua rota difícil\)/);
  assert.throws(() => translate("New guide template draft.", names), /sem tradução/);
});

test("generated dataset retains every line, chart, matchup and sample", () => {
  assert.deepEqual(Object.keys(pt.heroes), Object.keys(original.heroes));
  assert.equal(pt.matches, original.matches);
  assert.equal(pt.draft_matches, original.draft_matches);
  let lines = 0;
  for (const [key, en] of Object.entries(original.heroes)) {
    const local = pt.heroes[key];
    assert.equal(local.name, labels.heroes[key] || en.name);
    assert.equal(local.main_role, en.main_role);
    assert.equal(local.win, en.win);
    assert.equal(local.pick, en.pick);
    assert.deepEqual(Object.keys(local.roles), Object.keys(en.roles));
    for (const [kind, rows] of Object.entries(en.matchups)) {
      assert.deepEqual(local.matchups[kind].map(({hero,points}) => [hero,points]), rows.map(({hero,points}) => [hero,points]));
    }
    for (const [pos, role] of Object.entries(en.roles)) {
      const out = local.roles[pos];
      assert.equal(out.share, role.share);
      assert.equal(out.games, role.games);
      assert.equal(out.wide_games, role.wide_games);
      const stripNames = o => ({...o,items:o.items?.map(({name:_,...data}) => data)});
      assert.deepEqual(stripNames(out.charts), stripNames(role.charts));
      for (const kind of ["against","with","playing"]) {
        assert.equal(out[kind].length, role[kind].length);
        assert.deepEqual(out[kind], role[kind].map(line => translate(line,names)));
        assert(role[kind].every((line, index) => line !== out[kind][index]));
        lines += out[kind].length;
      }
    }
  }
  assert(lines >= 6300, "coverage should include the complete guide corpus");
});
