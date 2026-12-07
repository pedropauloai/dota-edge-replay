#!/usr/bin/env node
"use strict";
// Deterministic Brazilian Portuguese rendering of the companion's own guide
// sentence patterns, preserving every sample size, timing and comparison.
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const read = f => JSON.parse(fs.readFileSync(path.join(root, f), "utf8").replace(/^\uFEFF/, ""));
const roles = { carry:"carregador", mid:"meio", offlane:"rota difícil", "soft support":"suporte 4", "hard support":"suporte 5" };
const where = {"top-bracket":"de nível alto",pro:"profissionais"};
const zones = {
  "their safe lane, which is your off lane":"na rota segura inimiga (sua rota difícil)",
  "their off lane, which is your safe lane":"na rota difícil inimiga (sua rota segura)",
  "their own jungle":"na própria selva", "your side of the map":"no seu lado do mapa",
  "their safe lane":"na rota segura inimiga", "their off lane":"na rota difícil inimiga", "mid lane":"na rota do meio",
};
const str = {
 "Clears stacked camps quickly: ward or check their big camps and break the stacks.":"Limpa acampamentos acumulados rápido: coloque sentinelas ou verifique os acampamentos grandes e desfaça os acúmulos.",
 "Clears stacked camps quickly: stack the big camps for them at 53 seconds past the minute.":"Limpa acampamentos acumulados rápido: acumule os acampamentos grandes para o aliado aos 53 segundos de cada minuto.",
};
const templates = [
 [/^Wins ([\d.]+%) of top-bracket ranked games and is picked in (\d+%) of them(?:; as (.*?), (\d+%) over (\d+) (top-bracket|pro) games)?\.$/, (_,a,b,c,d,e,f)=>"Vence "+a+" das ranqueadas de nível alto e é escolhido em "+b+" delas"+(c?"; como "+roles[c]+", vence "+d+" em "+e+" partidas "+where[f]:"")+"."],
 [/^Lane: wins it in (\d+%) and loses it in (\d+%) of (\d+) (top-bracket|pro) games\.(.*)$/,(_,a,b,c,d,e)=>"Rota: vence em "+a+" e perde em "+b+" de "+c+" partidas "+where[d]+"."+({" A weak laner: pressure early and deny farm.":" É fraco na rota: pressione cedo e negue recursos.", " A strong laner: keep the wave near your tower and ask for pulls.":" É forte na rota: mantenha a onda perto da sua torre e peça para puxarem os neutros.","":""}[e]??unmatched(e))],
 [/^Often loses the lane \((\d+%)\): help with pulls, stacks and rotations so they are not starved\.$/,(_,a)=>"Perde a rota com frequência ("+a+"): ajude puxando e acumulando neutros ou fazendo rotações para que o aliado não fique sem recursos."],
 [/^Usually holds or wins the lane \((\d+%) won, (\d+%) lost\): they can be left alone more than most\.$/,(_,a,b)=>"Geralmente segura ou vence a rota ("+a+" de vitórias, "+b+" de derrotas): pode ficar sem ajuda por mais tempo que a maioria."],
 [/^Lane: high-level (.+) players win the lane in (\d+%) of games and lose it in (\d+%)\.$/,(_,a,b,c,n)=>"Rota: jogadores de nível alto de "+n(a)+" vencem a rota em "+b+" das partidas e perdem em "+c+"."],
 [/^Farm: (\d+) last hits at 5:00, (\d+) at 10:00, (\d+) at 15:00 and (\d+) at 20:00 are the medians as (.*?) \((\d+) (top-bracket|pro) games\)\.$/,(_,a,b,c,d,e,f,g)=>"Finalizações: as medianas como "+roles[e]+" são "+a+" finalizações aos 5:00, "+b+" aos 10:00, "+c+" aos 15:00 e "+d+" aos 20:00 ("+f+" partidas "+where[g]+")."],
 [/^Early spike: at level (\d+) \(around ([\d:]+)\) they join kills ([\d.]+) times as often as other (.*?) heroes\. Play back until it passes\.$/,(_,a,b,c,d)=>"Pico de força inicial: no nível "+a+" (por volta de "+b+"), participa de abates "+c+" vezes mais frequentemente do que outros heróis na função "+roles[d]+". Jogue recuado até passar."],
 [/^Strongest early at level (\d+), around ([\d:]+): that is the moment to go for a kill with them\.$/,(_,a,b)=>"Pico de força inicial no nível "+a+", por volta de "+b+": é a hora de buscar um abate com esse aliado."],
 [/^Early spike: level (\d+), around ([\d:]+)\. High-level players join ([\d.]+) times as many kills as other (.*?) heroes then, so look for a kill\.$/,(_,a,b,c,d)=>"Pico de força inicial: nível "+a+", por volta de "+b+". Jogadores de nível alto participam de "+c+" vezes o número de abates dos demais heróis na função "+roles[d]+". Procure uma oportunidade de abate."],
 [/^Ganks: joins a kill in another lane before 10:00 in (\d+%) of games \(other (.*?) heroes: (\d+%)\), first around ([\d:]+)(?:, most often (.*))?\. Call them missing\.$/,(_,a,b,c,d,e)=>"Rotações: participa de um abate em outra rota antes dos 10:00 em "+a+" das partidas (outros heróis na função "+roles[b]+": "+c+"). A primeira rotação ocorre por volta de "+d+(e?", geralmente "+(zones[e]??unmatched(e)):"")+". Avise se o inimigo sumir."],
 [/^Rotations: high-level players leave lane for a kill before 10:00 in (\d+%) of games, first around ([\d:]+)\.$/,(_,a,b)=>"Rotações: jogadores de nível alto saem da rota para buscar um abate antes dos 10:00 em "+a+" das partidas. A primeira rotação ocorre por volta de "+b+"."],
 [/^Rotates early \(first around ([\d:]+)\): have the lane ready for their gank\.$/,(_,a)=>"Faz rotações cedo (a primeira por volta de "+a+"): prepare a rota para a chegada do aliado."],
 [/^Stays in lane: joins a kill in another lane before 10:00 in only (\d+%) of games \(other (.*?) heroes: (\d+%)\)\.$/,(_,a,b,c)=>"Fica na rota: participa de um abate em outra rota antes dos 10:00 em apenas "+a+" das partidas (outros heróis na função "+roles[b]+": "+c+")."],
 [/^Level 6 around ([\d:]+); first (.+?) (almost at once|about \d+ min later), used about ([\d.]+) times per 10 minutes, (\d+%) of casts in a fight with a kill\.(.*)$/,(_,a,b,c,d,e,f,n)=>"Chega ao nível 6 por volta de "+a+"; usa "+n(b)+" pela primeira vez "+(c==="almost at once"?"quase imediatamente":"cerca de "+c.match(/\d+/)[0]+" min depois")+". Usa a habilidade cerca de "+d+" vezes a cada 10 min; "+e+" dos usos ocorrem em lutas com abate."+({" Expect it the moment a fight starts.":" Espere que use logo que a luta começar."," It is mostly a farming, pushing or escape tool.":" Geralmente usa para farmar, avançar rotas ou fugir.","":""}[f]??unmatched(f))],
 [/^Ultimate: high-level players reach 6 around ([\d:]+) and cast (.+?) about ([\d.]+) times per 10 minutes, (\d+%) of the time in a fight with a kill\.$/,(_,a,b,c,d,n)=>"Habilidade suprema: jogadores de nível alto chegam ao nível 6 por volta de "+a+" e usam "+n(b)+" cerca de "+c+" vezes a cada 10 min; "+d+" desses usos ocorrem em lutas com abate."],
 [/^(.+) is up around ([\d:]+) and is used in fights \((\d+%) of casts\): plan fights around its cooldown\.$/,(_,a,b,c,n)=>n(a)+" fica disponível por volta de "+b+" e é usada em lutas ("+c+" dos usos): planeje as lutas conforme o tempo de recarga."],
 [/^Level 6 around ([\d:]+)(?:: (.+?) becomes available)?\.$/,(_,a,b,n)=>"Chega ao nível 6 por volta de "+a+(b?", quando "+n(b)+" fica disponível":"")+"."],
 [/^Level 6 usually comes around ([\d:]+)\.$/,(_,a)=>"O nível 6 costuma chegar por volta de "+a+"."],
 [/^Item timings: (.*) \((\d+) (top-bracket|pro) games\)\.$/,(_,a,b,c,n)=>"Tempos de compra: "+n(a)+" ("+b+" partidas "+where[c]+")."],
 [/^Build and timings to match: (.*)\.$/,(_,a,n)=>"Itens e tempos de compra como referência: "+n(a)+"."],
 [/^Item power spike: (.*?) around ([\d:]+)\. They join ([\d.]+) kills in the four minutes after it, against ([\d.]+) before\. Fight before it, not after\.$/,(_,a,b,c,d,n)=>"Pico de força com item: "+n(a)+" por volta de "+b+". Participa de "+c+" abates nos quatro minutos seguintes, contra "+d+" nos quatro anteriores. Lute antes disso."],
 [/^Their (.*?) \(around ([\d:]+)\) is the signal to fight: kills joined go from ([\d.]+) to ([\d.]+) per four minutes\.$/,(_,a,b,c,d,n)=>"A chegada de "+n(a)+" (por volta de "+b+") é o sinal para lutar: a participação em abates passa de "+c+" para "+d+" a cada quatro minutos."],
 [/^Your power spike is (.*?): high-level players go from ([\d.]+) to ([\d.]+) kills joined per four minutes once they have it\.$/,(_,a,b,c,n)=>"Seu pico de força vem com "+n(a)+": jogadores de nível alto passam de "+b+" para "+c+" abates com participação a cada quatro minutos."],
 [/^Fights most: (.*?) \(kill involvement at least (1\.3) times the (.*?) norm\)\. Keep a TP ready then\.$/,(_,a,b,c)=>"Luta mais entre "+a+" (participação em abates de pelo menos "+b+" vezes a média da função "+roles[c]+"). Tenha um teletransporte pronto."],
 [/^Wants to fight (.*?): be nearby to follow up\.$/,(_,a)=>"Costuma lutar entre "+a+": fique perto para acompanhar."],
 [/^High-level players are most active (.*?)\.$/,(_,a)=>"Jogadores de nível alto são mais ativos entre "+a+"."],
 [/^Farms and avoids fights: (.*?)\. Pressure them there or take objectives on the other side\.$/,(_,a)=>"Farma e evita lutas entre "+phase(a)+". Pressione o herói nessa área ou faça objetivos no outro lado."],
 [/^Usually farming (.*?): make space elsewhere and do not count on them in fights\.$/,(_,a)=>"Costuma farmar entre "+phase(a)+": abra espaço em outra área e não conte com esse herói nas lutas."],
 [/^High-level players farm through (.*?)\.$/,(_,a)=>"Jogadores de nível alto costumam farmar entre "+phase(a)+"."],
 [/^Most killable: (.*?), when they die ([\d.]+) times on average \(([\d.]+) times the (.*?) norm\)\. Hunt them then\.$/,(_,a,b,c,d)=>"Mais vulnerável entre "+a+", quando morre "+b+" vezes em média ("+c+" vezes a média da função "+roles[d]+"). Aproveite para buscar um abate."],
 [/^Danger window: (.*?)\. High-level players die ([\d.]+) times there, ([\d.]+) times the norm, so buy your defensive item and watch your position\.$/,(_,a,b,c)=>"Momento de maior risco: "+a+". Jogadores de nível alto morrem "+b+" vezes nesse intervalo ("+c+" vezes a média). Compre seu item defensivo e cuide do posicionamento."],
 [/^Game length: wins (only )?(\d+%) of games that end before 30:00 but (\d+%) (?:of games )?past 40:00\. (.*)$/,(_,only,a,b,c)=>"Duração: vence "+(only?"só ":"")+a+" das partidas que terminam antes dos 30:00, contra "+b+" depois dos 40:00. "+({"Survive the early game and drag it out.":"Sobreviva ao início e prolongue a partida.","End the game before they come online.":"Encerre antes que o herói fique forte."}[c]??unmatched(c))],
 [/^Game length: (\d+%) wins before 30:00, (\d+%) past 40:00\. (.*)$/,(_,a,b,c)=>"Duração: "+a+" de vitórias antes dos 30:00; "+b+" depois dos 40:00. "+({"Press your lead and end early.":"Aproveite sua vantagem e encerre cedo.","Stay alive and farm: time is on your side.":"Fique vivo e farme: o tempo joga a seu favor."}[c]??unmatched(c))],
 [/^Better early \((\d+%) wins under 30:00, (\d+%) past 40:00\): fight and push with them before the game goes late\.$/,(_,a,b)=>"Mais forte no início ("+a+" de vitórias antes dos 30:00 e "+b+" depois dos 40:00): lute e avance as rotas com o aliado antes da fase final."],
 [/^Scales late \((\d+%) wins past 40:00, (\d+%) under 30:00\): protect them and buy time\.$/,(_,a,b)=>"Ganha força no fim ("+a+" de vitórias depois dos 40:00 e "+b+" antes dos 30:00): proteja o aliado e ganhe tempo."],
 [/^Counter items: (.*) \((\d+) games\)\.$/,(_,a,b,n)=>"Itens contra o herói: "+a.split("; ").map(s=>{const m=s.match(/^(.*?) is bought ([\d.]+) times as often against them, usually by ([\d:]+)$/); if(!m)return unmatched(s);return n(m[1])+" é comprado "+m[2]+" vezes mais frequentemente contra ele, geralmente até "+m[3];}).join("; ")+" ("+b+" partidas)."],
 [/^Counter picks: (.*?)\. Points of win rate beyond what both heroes' strength predicts\.$/,(_,a,n)=>"Boas escolhas contra o herói: "+n(a)+". Os pontos percentuais são o que excede a taxa de vitórias esperada pela força individual dos dois heróis."],
 [/^They are strongest against: (.*?)\. Expect a harder game on those heroes\.$/,(_,a,n)=>"Este herói é mais forte contra: "+n(a)+". Espere uma partida mais difícil se jogar com esses heróis."],
 [/^Best against: (.*?)\. Worst against: (.*?)\.$/,(_,a,b,n)=>"Melhor contra: "+n(a)+". Pior contra: "+n(b)+"."],
 [/^Best partners: (.*?)\.$/,(_,a,n)=>"Melhores aliados: "+n(a)+"."],
];

function unmatched(value) { throw new Error("Padrão de texto sem tradução: " + value); }
function phase(value) { return value.replace(/\(mostly (.*?)\)/g, (_, area) => "(principalmente " + (zones[area]??unmatched(area)) + ")"); }
function compileNames(labels, abilities, builds) {
  const byText = new Map();
  const add = (from, to) => { if (from && to && from !== to) byText.set(from, to); };
  for (const [key, hero] of Object.entries(abilities.heroes)) {
    add(hero.name, labels.heroes[key]);
    for (const spell of hero.skills) add(spell.name, labels.abilities[spell.id]);
  }
  for (const [key, translated] of Object.entries(labels.items)) {
    add(key.replace(/_/g, " ").replace(/\b[a-z]/g, ch => ch.toUpperCase()), translated);
    add(abilities.items[key]?.name, translated);
    add(builds.items[key]?.name, translated);
  }
  // Names are touched only in template slots meant for a game label. Longer aliases win.
  const safe = txt => txt.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&");
  if (!byText.size) return txt => txt;
  const rx = new RegExp("(?<![\\p{L}\\p{N}])(?:" + [...byText.keys()].sort((a,b)=>b.length-a.length).map(safe).join("|") + ")(?![\\p{L}\\p{N}])","gu");
  return txt => txt.replace(rx, m => byText.get(m));
}
function translate(line, names) {
  if (Object.hasOwn(str, line)) return str[line];
  for (const [pattern, render] of templates) {
    const match = pattern.exec(line);
    if (match) {
      // render arity determines which regex groups it uses; the final parameter for
      // templates with a name slot is supplied after all captures (including absent groups).
      const pt = render(...match, names);
      if (pt.includes("undefined")) unmatched(line);
      return pt.replace(/(?<=\d)\.(?=\d)/g, ",");
    }
  }
  return unmatched(line);
}

function main() {
  const source = read("guides.json");
  const labels = process.argv.includes("--patterns-only") ? {heroes:{},abilities:{},items:{}} : read("names.pt-BR.json");
  const names = compileNames(labels, read("abilities.json"), read("builds.json"));
  let count = 0;
  for (const [key, hero] of Object.entries(source.heroes)) {
    hero.name = labels.heroes[key] || hero.name;
    for (const rows of Object.values(hero.matchups || {})) for (const row of rows) row.name = labels.heroes[row.hero] || row.name;
    for (const role of Object.values(hero.roles)) {
      for (const item of role.charts.items || []) item.name = labels.items[item.item] || names(item.name);
      for (const kind of ["against","with","playing"]) {
        role[kind] = role[kind].map(line => { count++; return translate(line,names); });
      }
    }
  }
  if (!process.argv.includes("--patterns-only")) fs.writeFileSync(path.join(root,"guides.pt-BR.json"), JSON.stringify(source)+"\n");
  console.log("Traduzidas todas as "+count+" linhas dos guias de "+Object.keys(source.heroes).length+" heróis.");
}

if (require.main === module) main();
module.exports = { compileNames, translate };
