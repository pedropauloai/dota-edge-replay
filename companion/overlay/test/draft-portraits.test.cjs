"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const html = fs.readFileSync(require("node:path").join(__dirname, "../../web/overlay.html"), "utf8");
const portrait = html.match(/const draftPortrait = .*?\r?\n};/s)[0];
const render = html.match(/  for \(const \[id, list, mode\].*?\r?\n  }/s)[0];

function element(tag) {
  return {
    tag, children: [], attributes: {}, classList: { add() {} },
    append(...children) { this.children.push(...children); },
    setAttribute(key, value) { this.attributes[key] = value; },
  };
}

test("draft recommendations display the official hero portraits and only the reasons as text", () => {
  const sbans = element("list"), spicks = element("list"), calls = [];
  const document = { createElement: element, getElementById: (key) => ({ sbans, spicks })[key] };
  const d = { suggest: {
    bans: [{ name: "Axe", hero: "axe", reason: "53% de vitórias" }],
    picks: [{ name: "Puck", hero: "puck", reason: "+2 como aliado" }],
  } };
  vm.runInNewContext(portrait + "\n" + render, {
    CDN: "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react",
    document, d,
    icon: (src) => ({ ...element("img"), src }),
    post: (route, payload) => calls.push([route, payload.list, payload.hero]),
  });
  assert.equal(sbans.children.length, 0);
  for (const [list, name, slug, reason, action] of [[spicks, "Puck", "puck", "+2 como aliado", "want"]]) {
    const [button] = list.children, [img, text] = button.children;
    assert.deepEqual(button.children.map(c => c.tag), ["img", "span"]);
    assert(img.src.endsWith("/heroes/" + slug + ".png"));
    assert.equal(img.alt, name);
    assert.equal(text.textContent, reason);
    assert(button.attributes["aria-label"].includes(name));
    img.onerror();
    assert(img.src.endsWith("/heroes/icons/" + slug + ".png"));
    img.onerror();
    assert(img.hidden);
    button.onclick();
    assert.deepEqual(calls.at(-1), ["/api/draft", action, slug]);
  }
});

test("All Pick starts directly with hero selection; no veto UI", () => {
  assert(!/data-m="ban"|id="sbans"|Vetos sugeridos/.test(html));
  const draftStep = html.match(/function draftStep\(d\) \{[^}]*\}/)[0];
  assert.equal(vm.runInNewContext(draftStep + '\ndraftStep({phase:"HERO_SELECTION",elapsed:0})'), "pick");
});
