"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { localize } = require("./localize_profiles.cjs");
const original = require("../profiles.json");
const translated = require("../profiles.pt-BR.json");
const abilities = require("../abilities.json");
const builds = require("../builds.json");
const catalog = require("../names.pt-BR.json");

test("localizes every supplied note without changing original data and matches the embedded output", () => {
  const result = localize(structuredClone(original), abilities, builds, catalog);
  assert.equal(result.count, 4297);
  assert.deepEqual(result.unresolved, []);
  assert.deepEqual(result.data, translated);
  const withoutPresentation = x => JSON.parse(JSON.stringify(x, (key,val) =>
    ["text","short","name"].includes(key) ? undefined : val));
  assert.deepEqual(withoutPresentation(result.data), withoutPresentation(original));
});

test("uses official spell and full item label, preserving the published timing", () => {
  const h = translated.heroes.axe;
  const ult = h.enemy.find(note => note.kind === "ult");
  const blink = h.enemy.find(note => note.short.includes(catalog.items.blink));
  assert(ult.short.includes(catalog.abilities.axe_culling_blade));
  assert.match(ult.short, /nível 6 por volta de 8:09, primeiro uso .*10:56/);
  assert.match(blink.short, /Adaga de Translocação por volta de 16:12/);
  assert.equal(h.name, "Axe");
});
