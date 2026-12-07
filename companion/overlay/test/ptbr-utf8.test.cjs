"use strict";
// Check the exact bytes the companion/Electron embed, not console-rendered Windows text.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const companion = join(__dirname, "..", "..");
const targets = {
  "web/index.html": ["Função","Rota difícil","Histórico","nova combinação","Escolher heróis inimigos","próximas notas","Padrão","Runa de poder às 6:00"],
  "web/overlay.html": ["Orientação básica","ameaças inimigas","Botões sempre clicáveis","início da partida","próximos lembretes","Seleção de heróis"],
  "overlay/license.html": ["Ativação","Gerar código","aprovação","não exige digitar senha"],
  "overlay/license-ui.js": ["Não deu para verificar","está pausado","Proteção local indisponível"],
  "overlay/main.js": ["Ativação do Battle Pass","Espaço","Atualização"],
  "main.go": ["Função %d sugerida","Solicitação inválida","Você já tem ouro","de vitórias"],
  "rules.go": ["Você está sem detecção","recompra","Você renasce"],
  "rules.json": ["Poço de Lótus às {at}","Runa de água às {at}","Santuário da Sabedoria às {at}"],
  "tips.json": ["Fragmento de Aghanim","Pó da Revelação","habilidade suprema"],
  "names.pt-BR.json": ["Égide do Imortal","Adaga de Translocação","Bastão Preto da Realeza"],
  "guides.pt-BR.json": ["Finalizações","partidas de nível alto"],
  "profiles.pt-BR.json": ["nível 6","Translocação"],
};
for (const [file, labels] of Object.entries(targets)) test(file + " stays canonical UTF-8 with Portuguese accents", () => {
  const source = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(join(companion, file)));
  assert.equal(source, source.normalize("NFC"));
  assert.doesNotMatch(source, /\uFFFD|[ÃÂ][\p{P}\p{S}\u0080-\u00bf]|â(?:€[™œ“”]|[\u0080-\u00bf]{2})/u, file + " has garbled text");
  if (file.endsWith(".html")) assert.match(source, /lang="pt-BR"/);
  for (const label of labels) assert(source.includes(label), label);
});
