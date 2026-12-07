#!/usr/bin/env node
// Build a minimal display-name catalog. No descriptions or full Valve responses are retained.
"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");
const base = "https://www.dota2.com/datafeed/";
const root = path.resolve(__dirname, "..");
const json = (file) => fs.readFile(path.join(root, file), "utf8").then(JSON.parse);
const delay = (ms) => new Promise(r => setTimeout(r, ms));
async function get(route, id = "") {
  const url = new URL(route + "?language=brazilian" + id, base);
  for (let n = 0; n < 3; n++) {
    try {
      const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw Error("HTTP " + response.status);
      const data = (await response.json())?.result?.data;
      if (!data) throw Error("sem dados");
      return data;
    } catch (e) {
      if (n === 2) throw Error(url.pathname + id + ": " + e.message);
      await delay(1000 * (n + 1));
    }
  }
}
async function mapLimit(values, fn) {
  let next = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < values.length) { const entry = values[next++]; await fn(entry); }
  }));
}
const clean = (name) => typeof name === "string" && name.trim() && !/[<>\r\n]/.test(name) ? name.normalize("NFC").trim() : null;
const sort = (x) => Object.fromEntries(Object.entries(x).sort((a, b) => a[0].localeCompare(b[0], "en")));
async function main() {
  const [abilities, builds, { heroes: heroList }, { itemabilities: itemList }, aliases] = await Promise.all([
    json("abilities.json"), json("builds.json"), get("herolist"), get("itemlist"), json("names.aliases.pt-BR.json"),
  ]);
  const catalog = { heroes: {}, abilities: {}, items: {} };
  // Include all officially cataloged skills of known heroes: GSI can report skills not tracked as threats.
  await mapLimit(heroList.filter(h => abilities.heroes[h.name?.replace(/^npc_dota_hero_/, "")]), async hero => {
    const slug = hero.name.replace(/^npc_dota_hero_/, "");
    const name = clean(hero.name_loc);
    if (!name) throw Error("Nome de herói ausente: " + slug);
    catalog.heroes[slug] = name;
    const details = (await get("herodata", "&hero_id=" + hero.id)).heroes?.[0];
    if (!details) throw Error("Habilidades ausentes: " + slug);
    for (const skill of [...(details.abilities || []), ...(details.abilities_akimbo || [])]) {
      const label = clean(skill.name_loc);
      if (label && skill.name) catalog.abilities[skill.name] = label;
    }
  });
  const required = new Set([...Object.keys(abilities.items), ...Object.keys(builds.items)]);
  // Detailed item entries avoid abbreviated labels returned by itemlist.
  await mapLimit(itemList.filter(i => i.name?.startsWith("item_")), async item => {
    const slug = item.name.slice(5);
    const baseName = clean(item.name_loc);
    if (!required.has(slug) && !baseName) return;
    const details = required.has(slug) && baseName?.endsWith(".") ? (await get("itemdata", "&item_id=" + item.id)).items?.[0] : null;
    const label = clean(details?.name_loc) || baseName;
    if (label) catalog.items[slug] = label;
  });
  for (const key of ["abilities", "items"]) for (const [id, label] of Object.entries(aliases[key])) catalog[key][id] ??= label;
  const misses = {
    heroes: Object.keys(abilities.heroes).filter(k => !catalog.heroes[k]),
    skills: Object.values(abilities.heroes).flatMap(h => h.skills).filter(k => !catalog.abilities[k.id]).map(k => k.id),
    items: [...required].filter(k => !catalog.items[k]),
  };
  for (const key of Object.keys(catalog)) catalog[key] = sort(catalog[key]);
  await fs.writeFile(path.join(root, "names.pt-BR.json"), JSON.stringify(catalog, null, 2) + "\n");
  console.log(JSON.stringify({counts:Object.fromEntries(Object.entries(catalog).map(([k,v])=>[k,Object.keys(v).length])),misses},null,2));
}
main().catch(err => { console.error(err.message); process.exitCode = 1; });
