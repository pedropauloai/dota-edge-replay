"use strict";
// Translate existing replay-derived templates, without regenerating or changing their measurements.
const fs = require("node:fs");
const path = require("node:path");
const base = path.resolve(__dirname, "..");
const read = (f) => JSON.parse(fs.readFileSync(path.join(base, f), "utf8"));
const roles = {carry:"carregador",mid:"meio",offlane:"trilha difícil","soft support":"suporte 4","hard support":"suporte 5"};
const zones = {"their own jungle":"na própria selva","your side of the map":"no seu lado do mapa","their safe lane":"na trilha segura deles","their off lane":"na trilha difícil deles","mid lane":"na trilha do meio"};
const route = {"their safe lane, which is your off lane":"pela trilha segura do inimigo, que é a sua trilha difícil","their off lane, which is your safe lane":"pela trilha difícil do inimigo, que é a sua trilha segura","your off lane":"pela sua trilha difícil","your safe lane":"pela sua trilha segura","mid lane":"pela trilha do meio"};
const round = s => s.replace(".", ",");
const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const interval = s => s.replace("-", " e ");
const ago = s => s === "minute" ? "minuto" : s.replace("minutes","minutos");
const sample = s => s === "pro" ? "partidas profissionais" : "partidas de alto nível";
const shortRules = [
 [/^@H@: very active (\d+-\d+) min, keep a TP ready$/, (x)=>"@H@: mais atividade entre "+interval(x)+" min, deixe um TP pronto"],
 [/^@H@: farming (\d+-\d+) min, pressure them$/, (x)=>"@H@: farma entre "+interval(x)+" min, pressione"],
 [/^@H@: most killable (\d+-\d+) min, set up a kill$/, (x)=>"@H@: mais vulnerável entre "+interval(x)+" min, prepare uma emboscada"],
 [/^You: danger window (\d+-\d+) min, play safe$/, (x)=>"Você: mais vulnerável entre "+interval(x)+" min, jogue com segurança"],
 [/^@H@: weak laner \((\d+)% lost\), pressure early$/, (x)=>"@H@: perde "+x+"% das rotas; pressione cedo"],
 [/^@H@: strong laner \((\d+)% won\), farm near your tower$/, (x)=>"@H@: vence "+x+"% das rotas; farme perto da sua torre"],
 [/^@H@: (?!level 6 )(.+) ~(\d+:\d+)(, power spike: fight before it)?$/, (x,t,sp,ctx)=>"@H@: "+ctx.item(x)+" por volta de "+t+(sp?", lute antes desse pico de força":"")],
 [/^Ally @H@: (.+) ~(\d+:\d+)(, group up then)?$/, (x,t,sp,ctx)=>"Aliado @H@: "+ctx.item(x)+" por volta de "+t+(sp?", reúnam-se nesse momento":"")],
 [/^You: (.+) by (\d+:\d+) is the usual pace$/, (x,t,ctx)=>"Você: a meta habitual é ter "+ctx.item(x)+" até "+t],
 [/^@H@: brief spike at level (\d+) \(~(\d+:\d+)\), back off for it$/, (l,t)=>"@H@: pico breve no nível "+l+" (por volta de "+t+"); recue"],
 [/^@H@: dangerous at level (\d+) \(~(\d+:\d+)\), play back$/, (l,t)=>"@H@: ameaça no nível "+l+" (por volta de "+t+"); recue"],
 [/^You: spike at level (\d+) \(~(\d+:\d+)\), look for a kill$/, (l,t)=>"Você: pico de força no nível "+l+" (por volta de "+t+"); procure um abate"],
 [/^@H@: ganks from ~(\d+:\d+)(?:, (.+))?, call missing$/, (t,r)=>"@H@: rotações a partir de "+t+(r?", "+route[r]:"")+", avise se sumir"],
 [/^@H@: level 6 ~(\d+:\d+), first (.+) ~(\d+:\d+)$/, (t,u,f,ctx)=>"@H@: nível 6 por volta de "+t+", primeiro uso de "+ctx.skill(u)+" por volta de "+f],
 [/^@H@: level 6 ~(\d+:\d+), (.+) up$/, (t,u,ctx)=>"@H@: nível 6 por volta de "+t+", "+ctx.skill(u)+" disponível"],
 [/^Ally @H@: level 6 ~(\d+:\d+), fight around (.+)$/, (t,u,ctx)=>"Aliado @H@: nível 6 por volta de "+t+"; lute com "+ctx.skill(u)+" disponível"],
];
const textRules = [
 [/^From (\d+:\d+) @H@ usually gets very active: until (\d+:\d+) they join a kill about every (.+)\. Expect ganks, keep a TP ready and do not farm alone \((\d+) high-level games\)$/, (a,b,e,n)=>"Entre "+a+" e "+b+", @H@ costuma participar de um abate a cada "+ago(e)+". Espere rotações, deixe um TP pronto e não farme sozinho ("+n+" partidas de alto nível)"],
 [/^From (\d+:\d+) to (\d+:\d+) @H@ usually farms and rarely fights(?:, (\d+)% of the time in (.+?))?\. Plan pressure on them now, or an objective on the other side \((\d+) high-level games\)$/, (a,b,p,z,n)=>"Entre "+a+" e "+b+", @H@ costuma farmar e raramente luta"+(z?", com "+p+"% do tempo "+zones[z]:"")+". Pressione ou busque um objetivo no outro lado ("+n+" partidas de alto nível)"],
 [/^From (\d+:\d+) to (\d+:\d+) @H@ is at their most killable: they die ([\d.]+) times in that window, ([\d.]+) times the (.+) norm\. Set up a kill on them \((\d+) games\)$/, (a,b,d,r,p,n)=>"@H@ fica mais vulnerável entre "+a+" e "+b+": morre "+round(d)+" vezes nesse intervalo, "+round(r)+" × a média da posição "+roles[p]+". Prepare uma emboscada ("+n+" partidas)"],
 [/^Your danger window is (\d+:\d+) to (\d+:\d+): high-level @H@ players die ([\d.]+) times there, ([\d.]+) times the norm\. Watch your position and finish a defensive item$/, (a,b,d,r)=>"Seu período de risco é de "+a+" a "+b+": jogadores de alto nível de @H@ morrem "+round(d)+" vezes nesse intervalo, "+round(r)+" × a média. Cuide do posicionamento e termine um item defensivo"],
 [/^@H@ loses the lane in (\d+)% of (\d+) (top-bracket|pro) games\. Pressure them from the first wave(?:\. The exception is level (\d+), around (\d+:\d+): back off for that level, then pressure again)?$/, (p,n,w,l,t)=>"@H@ perde a rota em "+p+"% de "+n+" "+sample(w)+". Pressione desde a primeira onda"+(l?". A exceção é o nível "+l+", por volta de "+t+": recue nesse momento e depois volte a pressionar":"")],
 [/^@H@ wins the lane in (\d+)% of (\d+) (top-bracket|pro) games\. Keep the wave near your tower, farm safely and ask your support for pulls$/, (p,n,w)=>"@H@ vence a rota em "+p+"% de "+n+" "+sample(w)+". Mantenha a onda perto da sua torre, farme com segurança e peça ao suporte para puxar a onda para o acampamento"],
 [/^Coming up: @H@ usually has (.+) around (\d+:\d+) \((\d+)% of (\d+) games\)(?:\. It is a power spike: they join ([\d.]+) kills in the four minutes after it, against ([\d.]+) before\. Fight before it lands)?$/, (i,t,p,n,a,b,ctx)=>"A seguir: @H@ costuma ter "+ctx.item(i)+" por volta de "+t+" ("+p+"% de "+n+" partidas)"+(a?". É um pico de força: participa de "+round(a)+" abates nos quatro minutos depois da compra, contra "+round(b)+" antes. Lute antes de o item sair":"")],
 [/^Your @H@ usually has (.+) around (\d+:\d+)\. (They fight much more once they have it: be ready to group up|Plan your next fight around it)$/, (i,t,s,ctx)=>"Seu aliado @H@ costuma ter "+ctx.item(i)+" por volta de "+t+". "+(s.startsWith("They")?"A frequência de lutas aumenta depois da compra: prepare-se para reunir o time":"Planeje a próxima luta para quando o item estiver pronto")],
 [/^High-level @H@ players have (.+) by (\d+:\d+)$/, (i,t,ctx)=>"Jogadores de alto nível de @H@ costumam ter "+ctx.item(i)+" até "+t],
 [/^Careful soon: @H@ reaches level (\d+) around (\d+:\d+) and is dangerous then, joining kills ([\d.]+) times as often as other (.+) heroes at that level\. (They are a weak laner otherwise, so only back off for this level, then go back to pressuring them|Play back until it passes) \((\d+) games\)$/, (l,t,r,p,s,n)=>"Cuidado: @H@ chega ao nível "+l+" por volta de "+t+" e participa de abates "+round(r)+" × a frequência de outros heróis da posição "+roles[p]+" nesse nível. "+(s.startsWith("They")?"Fora desse pico, @H@ é fraco na rota; recue só nesse nível e volte a pressionar":"Recue até passar o pico")+" ("+n+" partidas)"],
 [/^Your early spike is level (\d+), around (\d+:\d+): high-level @H@ players join ([\d.]+) times as many kills as other (.+) heroes then\. Set up a kill for it$/, (l,t,r,p)=>"Seu primeiro pico de força é no nível "+l+", por volta de "+t+": jogadores de alto nível de @H@ participam de "+round(r)+" × o número de abates de outros heróis da posição "+roles[p]+". Prepare uma emboscada para esse momento"],
 [/^@H@ usually starts ganking around (\d+:\d+): in (\d+)% of (\d+) high-level games they join a kill in another lane before 10:00(?:, most often to (.+))?\. Ward the river and call them missing$/, (t,p,n,z)=>"@H@ costuma começar a fazer rotações por volta de "+t+": em "+p+"% de "+n+" partidas de alto nível participa de um abate em outra rota antes de 10:00"+(z?", mais frequentemente "+route[z]:"")+". Coloque uma sentinela no rio e avise se sumir"],
 [/^@H@ usually reaches level 6 around (\d+:\d+)\. (.+) will be available$/, (t,u,ctx)=>"@H@ costuma chegar ao nível 6 por volta de "+t+". "+ctx.skill(u)+" fica disponível"],
 [/^@H@ usually reaches level 6 around (\d+:\d+) and casts the first (.+) around (\d+:\d+)\. By (\d+:\d+) they have typically used it ([\d.]+) times?(?:, (only )?(\d+)% of casts (?:in a fight with a kill: expect it the moment a fight starts|with a kill: it is mostly a farming, pushing or escape tool))? \((\d+) games\)$/, (t,u,f,b,c,o,p,n,ctx)=>"@H@ costuma chegar ao nível 6 por volta de "+t+" e usar "+ctx.skill(u)+" pela primeira vez por volta de "+f+". Até "+b+", costuma ter usado a habilidade "+round(c)+(c==="1"?" vez":" vezes")+(p?o?", com abates em apenas "+p+"% dos usos: serve principalmente para farmar, avançar a rota ou escapar":", em "+p+"% dos usos houve luta com abate: conte com ela assim que a luta começar":"")+" ("+n+" partidas)"],
 [/^Your @H@ usually reaches level 6 around (\d+:\d+)\. (.+) will be up: set up a fight for it$/, (t,u,ctx)=>"Seu aliado @H@ costuma chegar ao nível 6 por volta de "+t+". Prepare uma luta para quando "+ctx.skill(u)+" estiver disponível"],
];

function localize(data, abilities, builds, catalog) {
  const rolesSeen = Object.keys(roles).map(escape).join("|"), knownNames = new Map(), unresolved = new Set();
  const labels = {blink:"Blink Dagger",black_king_bar:"Black King Bar",bfury:"Battle Fury",radiance:"Radiance",hand_of_midas:"Hand of Midas",manta:"Manta Style",ultimate_scepter:"Aghanim's Scepter",desolator:"Desolator",invis_sword:"Shadow Blade",silver_edge:"Silver Edge",sheepstick:"Scythe of Vyse",refresher:"Refresher Orb",sphere:"Linken's Sphere",aeon_disk:"Aeon Disk",orchid:"Orchid Malevolence",armlet:"Armlet",echo_sabre:"Echo Sabre",maelstrom:"Maelstrom",mjollnir:"Mjollnir",dragon_lance:"Dragon Lance",glimmer_cape:"Glimmer Cape",force_staff:"Force Staff",cyclone:"Eul's Scepter",mekansm:"Mekansm",pipe:"Pipe of Insight",aghanims_shard:"Aghanim's Shard",travel_boots:"Boots of Travel",octarine_core:"Octarine Core",kaya:"Kaya",meteor_hammer:"Meteor Hammer",rod_of_atos:"Rod of Atos",aether_lens:"Aether Lens",arcane_boots:"Arcane Boots",urn_of_shadows:"Urn of Shadows",solar_crest:"Solar Crest",pavise:"Pavise",tranquil_boots:"Tranquil Boots"};
  for(const [key, value] of Object.entries(catalog.items).sort(([a],[b]) => Number(/_\d+$/.test(a)) - Number(/_\d+$/.test(b)))) {
    const display = value;
    const normalized = key.replace(/^item_/,"");
    for(const raw of [normalized,normalized.replaceAll("_"," "), labels[normalized], abilities.items?.[normalized]?.name,builds.items?.[normalized]?.name]) {
      if(raw && !knownNames.has(raw.toLowerCase())) knownNames.set(raw.toLowerCase(),display);
    }
  }
  const lookup = (names, raw, kind) => {
    const found = names.get(raw.toLowerCase());
    if (!found) unresolved.add(kind + ": " + raw);
    return found || raw;
  };
  function transform(s,rules,names,pt,ctx) {
    if(!s) return s;
    let role;
    const masked = s.replace(new RegExp(escape(names) + "(?: as (" + rolesSeen + "))?"), (whole,p) => { role=p; return "@H@"; });
    for (const [pattern,replace] of rules) {
      const fields = masked.match(pattern);
      if(fields) {
        const translated = replace(...fields.slice(1),ctx).replaceAll("@H@",pt+(role?" na função de "+roles[role]:""));
        if (translated.includes("undefined")) throw Error("Unknown vocabulary: "+s);
        if ((masked.match(/\d+/g)||[]).join() !== (translated.replaceAll(pt,"@H@").match(/\d+/g)||[]).join()) {
          // Translation can move clocks/sample counts. Compare their values without imposing text order.
          // Role labels are independently translated by this exact dictionary and may gain a number.
          const normalized = translated.replaceAll(pt,"@H@").replace(/suporte [45]/g,"SUPORTE");
          if ((masked.match(/\d+/g)||[]).sort().join() !== (normalized.match(/\d+/g)||[]).sort().join())
            throw Error("Changed numeric values: "+s+" -> "+translated);
        }
        return translated;
      }
    }
    throw Error("Untranslated note: "+s);
  }
  let count=0;
  for(const [hero,h] of Object.entries(data.heroes)) {
    const english = h.name, pt = catalog.heroes[hero] || english;
    const skillNames = new Map((abilities.heroes?.[hero]?.skills||[]).map(a=>[a.name.toLowerCase(),catalog.abilities[a.id]||a.name]));
    const ctx={skill:x=>lookup(skillNames,x,"habilidade"),item:x=>lookup(knownNames,x,"item")};
    h.name=pt;
    for(const notes of [h.enemy,h.own,h.ally,...Object.values(h.by_role).flatMap(r=>[r.enemy,r.own])]) for(const note of notes) {
      note.short = transform(note.short,shortRules,english,pt,ctx);
      note.text = transform(note.text,textRules,english,pt,ctx);
      count++;
    }
  }
  return {data,count,unresolved:[...unresolved].sort()};
}
if(require.main===module){
  const result=localize(read("profiles.json"),read("abilities.json"),read("builds.json"),read(process.argv[2]||"names.pt-BR.json"));
  if (result.unresolved.length) throw Error("Official labels missing: " + result.unresolved.join(", "));
  fs.writeFileSync(path.join(base,"profiles.pt-BR.json"), JSON.stringify(result.data)+"\n", "utf8");
  console.log(JSON.stringify({notes:result.count,unresolved:result.unresolved},null,2));
}
module.exports={localize};
