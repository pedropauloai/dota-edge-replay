"use strict";
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const assert = require("node:assert/strict");
const data = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const companion = path.resolve(__dirname,"..");
const read = (p) => fs.readFileSync(path.join(companion,p));
const bytes = (res, type, body) => { res.setHeader("Content-Type",type); res.end(body); };
let connections = new Set(), disconnected = false;
const server = http.createServer((req,res) => {
  const p = new URL(req.url,"http://127.0.0.1").pathname;
  if (p === "/overlay") return bytes(res,"text/html; charset=utf-8",read("web/overlay.html"));
  if (p === "/") return bytes(res,"text/html; charset=utf-8",read("web/index.html"));
  if (p === "/api/state") return bytes(res,"application/json",JSON.stringify(data.hud));
  if (p === "/api/heroes") return bytes(res,"application/json",JSON.stringify(data.labels));
  if (p === "/api/guide") return bytes(res,"application/json",JSON.stringify(data.guides));
  if (p === "/web/formuladota-mark.png") return bytes(res,"image/png",read("web/formuladota-mark.png"));
  if (p === "/events" && !disconnected) {
    res.writeHead(200, {"Content-Type":"text/event-stream","Cache-Control":"no-store"});
    res.write(": teste local\n\n"); connections.add(res);
    req.once("close",()=>connections.delete(res));
    return;
  }
  res.writeHead(p === "/events" ? 503 : 404).end();
});
const pause = (ms) => new Promise(r=>setTimeout(r,ms));
const send = (type,data) => { for(const res of connections) res.write("data: " + JSON.stringify({type,data}) + "\n\n"); };
async function wait(win, check) {
  for (let n=0;n<80;n++) { const value = await win.webContents.executeJavaScript(check); if(value) return value; await pause(100); }
  throw Error("Estado não apareceu: " + check);
}
(async()=>{
 await app.whenReady();
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const view = new BrowserWindow({show:false,width:1600,height:900,webPreferences:{sandbox:true,backgroundThrottling:false,partition:"fixture-ptbr"}});
 const url = "http://127.0.0.1:"+server.address().port;
 try {
   await view.loadURL(url+"/");
   const settings = await wait(view,"document.querySelector('#keylist').textContent.includes('Padrão') && document.body.innerText");
   for (const label of ["Função", "Rota difícil", "Histórico", "Escolher heróis inimigos", "próximas notas"]) {
     assert(settings.toLocaleLowerCase("pt-BR").includes(label.toLocaleLowerCase("pt-BR")), "Rótulo local ausente: " + label);
   }
   await view.webContents.executeJavaScript("document.getElementById('test').click()");
   await wait(view,"document.getElementById('now').textContent.includes('Runa de poder às 6:00')");
   await view.loadURL(url+"/overlay");
   assert.equal(await view.webContents.executeJavaScript("document.characterSet"), "UTF-8");
   const hud = await wait(view,"document.querySelector('#strip').textContent.includes('Explosão de Gelo') && document.querySelector('#strip').textContent");
   assert(hud.includes("Adaga de Translocação"));
   assert(!hud.includes("Ice Blast"));
   const enemy = await wait(view,"[...document.querySelectorAll('#enemies [title]')].map(x=>x.title).find(x=>x.includes('Lâmina de Abate'))");
   assert(enemy);
   send("alert",{kind:"enemy",text:data.skillAlert});
   await wait(view,"document.querySelector('#toast').textContent.includes('Lâmina de Abate')");
   send("alert",{kind:"enemy",text:data.itemAlert});
   await wait(view,"document.querySelector('#toast').textContent.includes('Bastão Preto da Realeza')");
   send("status",{...data.hud.status, state:"DOTA_GAMERULES_STATE_HERO_SELECTION", draft:{...data.hud.status.draft,active:true,phase:"HERO_SELECTION",elapsed:22}});
   const reason = await wait(view,"[...document.querySelectorAll('.sug span')].map(x=>x.textContent).find(x=>x.includes('de vitórias'))");
   assert(!reason.includes("win rate"));
   disconnected = true;
   for(const res of connections) res.end();
   await wait(view,"!document.querySelector('#hud').classList.contains('live') && !st.connected");
   await view.loadFile(path.join(companion,"overlay","license.html"));
   const licenseUi = read("overlay/license-ui.js").toString("utf8");
   await view.webContents.executeJavaScript(
     'window.overlayLicense = { status: async()=>({status:"offline"}), watch:(cb)=>{window.fixturePaint=cb;} }; (()=>{'+licenseUi+'})();'
   );
   await wait(view,"document.getElementById('title').textContent === 'Não deu para verificar'");
   const paused = await wait(view,"document.getElementById('message').textContent.includes('Confira a internet')");
   assert(paused);
   await view.webContents.executeJavaScript('window.fixturePaint({status:"runtime"})');
   await wait(view,"document.getElementById('title').textContent === 'O overlay não conseguiu iniciar'");
   console.log("PASS Windows Electron: HUD, ameaças, recargas, avisos, sugestões, perda de conexão e ativação em pt-BR.");
   view.destroy();
   app.exit(0);
 } catch(e) { console.error(e); if(!view.isDestroyed()) view.destroy(); app.exit(1); }
})().catch(e=>{console.error(e);app.exit(1);});
