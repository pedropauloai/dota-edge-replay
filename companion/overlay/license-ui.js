"use strict";
const $ = (id) => document.getElementById(id);
const api = window.overlayLicense;
const copy = {
  checking: ["Verificando assinatura", "Um instante.", []],
  connecting: ["Gerando código", "Um instante.", []],
  unpaired: ["Ative o overlay neste PC", "Gere um código, abra o site oficial e confirme com sua conta do FORMULADOTA.", ["pair"]],
  pairing: ["Confirme seu código", "Entre na sua conta no site e digite este código. O app aguarda a confirmação.", ["approval", "pair"]],
  expired: ["O código expirou", "Gere outro código para tentar novamente.", ["pair"]],
  inactive: ["Battle Pass inativo", "O overlay está bloqueado. Após renovar sua assinatura, verifique novamente.", ["verify", "signout"]],
  offline: ["Não deu para verificar", "O site não respondeu. Confira a internet e tente de novo.", ["verify", "pair", "signout"]],
  paused: ["Não deu para verificar", "O overlay está pausado e volta sozinho quando o site responder. Não precisa ativar de novo.", ["verify", "signout"]],
  runtime: ["O overlay não conseguiu iniciar", "Feche outras versões do overlay e verifique novamente.", ["verify", "signout"]],
  storage: ["Proteção local indisponível", "Não foi possível guardar ou apagar a ativação neste usuário do Windows.", ["pair", "signout"]],
  active: ["Overlay ativo", "Este PC está autorizado. Você pode fechar esta janela e manter o overlay aberto.", ["signout"]],
};
function paint(s) {
 const [title, message, buttons] = copy[s.status === "offline" && s.paired ? "paused" : s.status] || copy.offline;
 $("title").textContent = title;
 $("message").textContent = message;
 $("code").hidden = !s.userCode;
 $("code").textContent = s.userCode || "";
 for (const id of ["pair", "approval", "verify", "signout"]) $(id).hidden = !buttons.includes(id);
 $("pair").textContent = s.status === "pairing" ? "Gerar outro código" : "Gerar código";
}
for (const id of ["pair","approval","verify","signout"]) $(id).onclick = () => api[id]().catch(() => paint({status:"offline"}));
document.getElementById("quit").onclick = () => api.quit();
api.watch(paint);
api.status().then(paint).catch(() => paint({status:"offline"}));
