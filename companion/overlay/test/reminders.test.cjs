"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");
const companion = join(__dirname, "..", "..");
const html = readFileSync(join(companion, "web/overlay.html"), "utf8");
const page = vm.runInNewContext(["withoutTime", "showMs"].map((name) => html.match(new RegExp(`const ${name} = .*`))[0]).join("\n") + "\n({ withoutTime, showMs })");

test("the list does not repeat the time it already shows on the left", () => {
  assert.equal(page.withoutTime("Sniper: Lança Dracônica por volta de 15:57", "15:57"), "Sniper: Lança Dracônica");
  assert.equal(page.withoutTime("Você: a meta habitual é ter Botas Serenas até 8:40", "8:40"), "Você: a meta habitual é ter Botas Serenas");
  assert.equal(page.withoutTime("Lion: nível 6 por volta de 10:00, primeiro uso de Dedo da Morte por volta de 11:14", "10:00"),
    "Lion: nível 6, primeiro uso de Dedo da Morte por volta de 11:14");
  assert.equal(page.withoutTime("Tidehunter: perde 47% das rotas; pressione cedo", "1:00"), "Tidehunter: perde 47% das rotas; pressione cedo");
});

test("a long reminder stays long enough to be read, and a short one keeps six seconds", () => {
  assert.equal(page.showMs("Poço de Lótus às 3:00."), 6000);
  assert(page.showMs("x".repeat(133)) > 9000 && page.showMs("x".repeat(133)) < 12000); // the next tip comes 12 s later
});

test("reminders are never cut: no line limit and no hidden overflow", () => {
  const rules = [...html.matchAll(/^  (#toast|\.fline) \{([^}]*)\}/gm)].map((m) => m[2]).join(" ");
  assert.match(rules, /max-width/);
  assert.doesNotMatch(rules, /line-clamp|nowrap|overflow/);
});
