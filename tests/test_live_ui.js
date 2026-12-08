// Prueba en jsdom de la franja EN VIVO (solo lectura). Uso: node tests/test_live_ui.js
const fs=require("fs"), path=require("path"), {JSDOM}=require("jsdom");
const html=fs.readFileSync(path.join(__dirname,"../gui/my-xpedal.html"),"utf8");
const ctl={status:"none", live:{perillas:[],params:{},tones:[],seq:5}, liveHits:0, posts:0};
const dom=new JSDOM(html,{runScripts:"dangerously",pretendToBeVisual:true,url:"http://localhost/",beforeParse(w){
  w.Element.prototype.scrollIntoView=function(){};
  w.fetch=(url,opt)=>{
    if(opt&&opt.method&&opt.method!=="GET") ctl.posts++;
    if(ctl.status==="none") return Promise.reject(new Error("ECONNREFUSED"));
    if(/\/status$/.test(url)) return Promise.resolve({ok:true,json:()=>Promise.resolve({online:true,devices:[],bundle:null,live:{available:true,connected:ctl.status==="live",error:""}})});
    if(/\/live\?desde=/.test(url)){ ctl.liveHits++; ctl.lastUrl=url; return Promise.resolve({ok:true,json:()=>Promise.resolve(ctl.live)}); }
    return Promise.resolve({ok:false,status:404});
  };
}});
const w=dom.window, d=w.document; let bad=0; const ok=(c,m)=>{ if(!c){bad++;console.log("FALLA:",m);} };
const $=(i)=>d.getElementById(i), wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const knob=(b,g,t,v)=>({bloque:b,grupo:g,tag:t,valor:v});
(async()=>{
  await wait(300);
  ok($("live").hidden,"oculta sin auxiliar");
  ctl.status="on"; await wait(8600);                    // (tras un fallo el sondeo reintenta a los 8 s) auxiliar en línea pero sin lectura en vivo (driver de Line 6)
  ok($("live").hidden,"oculta si live.connected es false");
  ok(ctl.liveHits===0,"no consulta /live si no hay lectura en vivo: "+ctl.liveHits);
  ctl.status="live"; ctl.live={seq:10,perillas:[knob(0,3,0x3f100003,0.61),knob(0,3,0x3f100005,0.277),knob(5,5,0x3f010002,0.148),knob(0,3,0x3f100000,1.0),knob(0,3,0x3f100004,0.0)],params:{"37":-7},tones:["Analog Square","Clean Chorus"],seq:10,switches:[{clase:19,bloque:3,grupo:2,valor:1,seq:1000},{clase:19,bloque:4,grupo:5,valor:0,seq:1001}]};
  await wait(4500);
  ok(!$("live").hidden,"visible con lectura en vivo");
  const txt=(i)=>d.querySelector("#lk"+i+" b").textContent;
  ok(txt(0)==="61%","Drive 61%: "+txt(0));
  ok(txt(1)==="100%","Bass 100%: "+txt(1));
  ok(txt(2)==="—" && d.getElementById("lk2").classList.contains("na"),"Mid sin lectura: "+txt(2));
  ok(txt(4)==="0%","Pres 0%: "+txt(4));
  ok(txt(5)==="15%","Verb 15%: "+txt(5));
  ok(txt(6)==="28%","Tone Vol 28%: "+txt(6));
  ok($("lv-trim").textContent==="-7.0 dB","Vol Trim: "+$("lv-trim").textContent);
  ok($("lv-tone").textContent==="Clean Chorus","tone: "+$("lv-tone").textContent);
  const pl=(i)=>$("lp"+i).className;
  ok(/\bon\b/.test(pl(1)) && !/\bun\b/.test(pl(1)),"Stomp encendido: "+pl(1));
  ok(!/\bon\b/.test(pl(3)) && !/\bun\b/.test(pl(3)),"Delay apagado (conocido): "+pl(3));
  ok(/\bun\b/.test(pl(0)) && /\bun\b/.test(pl(2)) && /\bun\b/.test(pl(4)),"Tone 2, Mod y Comp aún sin estado conocido");
  ok(/desde=10$/.test(ctl.lastUrl),"pide solo lo nuevo: "+ctl.lastUrl);
  // una perilla se mueve
  ctl.live={...ctl.live,seq:11,perillas:[knob(0,3,0x3f100003,0.30),knob(0,3,0x3f100005,0.277),knob(5,5,0x3f010002,0.148),knob(0,3,0x3f100000,1.0),knob(0,3,0x3f100004,0.0)],params:{"37":8.5},switches:[{clase:19,bloque:3,grupo:2,valor:0,seq:1000},{clase:19,bloque:3,grupo:5,valor:1,seq:1001}]};
  await wait(400);
  ok(txt(0)==="30%","Drive pasa a 30%: "+txt(0));
  ok($("lk0").classList.contains("hot"),"la perilla movida se resalta");
  ok($("lv-trim").textContent==="+8.5 dB","Vol Trim +8.5: "+$("lv-trim").textContent);
  ok(!/\bon\b/.test($("lp1").className) && /\bon\b/.test($("lp2").className),"Stomp se apaga y Mod se enciende en vivo");
  // Mod ANTES del amp (19:4/2, visto en la pedalera real) y Delay antes del amp (19:5/2); gana el cambio más reciente entre las dos posiciones
  ctl.live={...ctl.live,seq:12,switches:[{clase:19,bloque:3,grupo:5,valor:1,seq:1003},{clase:19,bloque:4,grupo:2,valor:0,seq:1009},{clase:19,bloque:5,grupo:2,valor:1,seq:1008}]};
  await wait(400);
  ok(!/\bon\b/.test($("lp2").className) && !/\bun\b/.test($("lp2").className),"Mod antes del amp (19:4/2=0, más reciente) lo apaga");
  ok(/\bon\b/.test($("lp3").className),"Delay antes del amp (19:5/2=1) se enciende");
  ctl.live={...ctl.live,seq:13,switches:[{clase:19,bloque:3,grupo:5,valor:1,seq:1003},{clase:19,bloque:4,grupo:2,valor:1,seq:1012}]};
  await wait(400);
  ok(/\bon\b/.test($("lp2").className),"Mod antes del amp se enciende al pisarlo");
  await wait(800); ok(!$("lk0").classList.contains("hot"),"el resaltado se apaga");
  ok(ctl.posts===0,"nunca manda nada (solo GET)");
  ctl.status="on"; await wait(4500);
  ok($("live").hidden,"se oculta si se pierde la lectura en vivo");
  console.log(bad?bad+" FALLAS":"LIVE UI OK"); process.exit(bad?1:0);
})();
