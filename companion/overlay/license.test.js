"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { mkdtemp, readFile, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { createAPI, createSession, createStorage } = require("./license");

const token = "demo_token_123456789abcd";
const deviceCode = "demo_device_123456789abcd";
const verificationUrl = "https://www.formuladota.com.br/overlay/ativar";

test("protocol blocks unauthorized status and never follows redirects", async () => {
  const calls = [];
  const api = createAPI(async (url, o) => {
    calls.push({ url, o });
    if (url.endsWith("start")) return new Response(JSON.stringify({ deviceCode, userCode:"ABCD-1234", expiresIn:600,pollInterval:5,verificationUrl }));
    if (url.endsWith("poll")) return new Response(JSON.stringify({ status:"approved", token }));
    return new Response(JSON.stringify({active:true}), { status:403 });
  });
  const d=await api.start();
  assert.equal(d.interval,5000);
  assert.deepEqual(await api.poll(deviceCode),{status:"approved",token});
  assert.equal(await api.check(token),"inactive");
  assert.ok(calls.every(c=>c.o.redirect==="error" && c.url.startsWith("https://www.formuladota.com.br/")));
  assert.equal(calls[2].o.headers.Authorization,"Bearer "+token);
  assert.ok(!calls[0].o.headers.Authorization);
  assert.equal((JSON.parse(calls[1].o.body)).deviceCode,deviceCode);
});

test("pairing cannot open a lookalike origin or redirect query", async () => {
  for (const url of ["https://www.formuladota.com.br.evil.test/overlay/ativar","https://www.formuladota.com.br/overlay/ativar?redirect=https://evil.test","http://www.formuladota.com.br/overlay/ativar"]) {
    const api=createAPI(async()=>new Response(JSON.stringify({deviceCode,userCode:"ABCD-1234",expiresIn:600,pollInterval:5,verificationUrl:url})));
    await assert.rejects(api.start(), /URL de ativação inválida/);
  }
});

test("starts only after active subscription; pairing code is public but bearer is not; revocation kills runtime", async () => {
  const states=[], effects=[];
  let timeout, now=0, saved=null, answer="active";
  const session=createSession({
    api:{ start:async()=>({deviceCode,userCode:"ABCD-1234",expires:600000,interval:5000,url:verificationUrl}),
      poll:async(d)=>{ assert.equal(d,deviceCode);return {status:"approved",token}; },
      check:async(t)=>{assert.equal(t,token);return answer;} },
    storage:{ read:async()=>saved, write:async(t)=>{saved=t;},clear:async()=>{saved=null;} },
    setStatus:(s)=>states.push(s), enable:(t)=>{assert.equal(t,token);effects.push("enable");}, disable:()=>effects.push("disable"),
    now:()=>now, later:(fn)=>{timeout=fn;return 1;},cancel:()=>{timeout=null;},
  });
  await session.init();
  assert.equal(session.state().status,"unpaired");
  await session.pair();
  assert.equal(session.state().userCode,"ABCD-1234");
  assert.equal(session.approval(),verificationUrl);
  assert.ok(!effects.includes("enable"));
  now=5000; await timeout();
  assert.equal(session.state().status,"active");
  assert.equal(effects.at(-1),"enable");
  assert.equal(saved,token);
  assert.ok(!JSON.stringify(states).includes(token));
  answer="inactive"; now=65000; await timeout();
  assert.equal(session.state().status,"inactive");
  assert.equal(effects.at(-1),"disable");
  assert.equal(timeout,null);
  await session.signOut();
  assert.equal(saved,null);
  assert.equal(session.state().status,"unpaired");
});

test("unknown check result or offline server never enables overlay", async () => {
  let final, enables=0;
  const session=createSession({api:{check:async()=>{throw Error("network");}},storage:{read:async()=>token},
    setStatus:(s)=>{final=s;},enable:()=>enables++,disable:()=>{}});
  await session.init();
  assert.equal(final.status,"offline");
  assert.equal(enables,0);
  session.dispose();
  const api=createAPI(async()=>new Response("{}"));
  await assert.rejects(api.check(token));
});

test("site fora do ar no meio da partida: o overlay continua, e uma recusa desliga na hora", async () => {
  const HORA=60*60000, effects=[], states=[];
  let now=0, next=null, answer="active";
  const session=createSession({
    api:{ check:async()=>{ if(answer==="fora") throw Error("503"); return answer; } },
    storage:{ read:async()=>token, clear:async()=>{} },
    setStatus:(s)=>states.push(s.status), enable:()=>effects.push("liga"), disable:()=>effects.push("desliga"),
    now:()=>now, later:(fn,ms)=>{next={fn,at:now+ms};return next;}, cancel:(t)=>{if(t&&t===next) next=null;},
  });
  const passa=async(ate)=>{ while(next&&next.at<=ate){ const t=next; next=null; now=t.at; await t.fn(); } now=ate; };
  await session.init();
  answer="fora"; await passa(HORA-60000);
  assert.deepEqual(effects,["liga"]);                 // 59 minutos sem o site: nada muda para quem joga
  assert.equal(session.state().status,"active");
  answer="active"; await passa(HORA+60000);
  answer="fora"; await passa(2*HORA);
  assert.deepEqual(effects,["liga"]);                 // cada resposta boa renova o prazo
  await passa(3*HORA);
  assert.deepEqual(effects,["liga","desliga"].concat(effects.slice(2)));
  assert.equal(session.state().status,"offline");
  assert.equal(effects.filter(e=>e==="liga").length,1);
  answer="active"; await passa(3*HORA+60000);
  assert.equal(session.state().status,"active");      // o site voltou: o overlay volta sozinho
  assert.equal(effects.at(-1),"liga");
  answer="invalid"; await passa(3*HORA+120000);
  assert.equal(effects.at(-1),"desliga");             // outro computador ativado: desliga na primeira resposta
  assert.equal(session.state().status,"unpaired");
  assert.equal(next,null);
});

test("storage calls safeStorage and fails closed if encryption is unavailable", async () => {
 const dir=await mkdtemp(join(tmpdir(),"fd-lic-test-"));
 try {
   const encryptString=(s)=>Buffer.from("test-dpapi-placeholder:"+Buffer.from(s).toString("base64"));
   const decryptString=(b)=>Buffer.from(b.toString().split(":")[1],"base64").toString();
   const store=createStorage(dir,{isEncryptionAvailable:()=>true,encryptString,decryptString});
   await store.write(token);
   assert.equal(await store.read(),token);
   assert.ok(!(await readFile(join(dir,"overlay-license.bin"))).includes(token));
   await store.clear();
   assert.equal(await store.read(),null);
   const bad=createStorage(dir,{isEncryptionAvailable:()=>false});
   await assert.rejects(bad.write(token));
   assert.equal(await bad.read(),null);
 } finally { await rm(dir,{recursive:true,force:true}); }
});
