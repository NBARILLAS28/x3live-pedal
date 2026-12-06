// Prueba en jsdom del envío de la perilla Drive a la pedalera (paso 1). Uso: node tests/test_live_write.js
const fs=require("fs"), path=require("path"), {JSDOM}=require("jsdom");
const html=fs.readFileSync(path.join(__dirname,"../gui/my-xpedal.html"),"utf8");
const ctl={write:false, knobs:[], escr:[], headers:[], fail:false, live:{seq:10,perillas:[{bloque:0,grupo:3,tag:0x3f100003,valor:0.4}],params:{},tones:["Clean"],switches:[]}};
const dom=new JSDOM(html,{runScripts:"dangerously",pretendToBeVisual:true,url:"http://localhost/",beforeParse(w){
  w.Element.prototype.scrollIntoView=function(){};
  w.fetch=(url,opt)=>{
    const post=opt&&opt.method==="POST", body=post?JSON.parse(opt.body):null;
    const res=(o,st=200)=>Promise.resolve({ok:st<300,status:st,json:()=>Promise.resolve(o)});
    if(post){
      if(/\/sonda$/.test(url)) return res({ok:true,valores:ctl.sonda||{}}); ctl.headers.push(opt.headers["X-Xpedal"]);
      if(/\/escritura$/.test(url)){ ctl.escr.push(body.on); ctl.write=body.on; return res({ok:true,msg:"ok",write:{activada:ctl.write}}); }
      if(/\/knob$/.test(url)){ if(!ctl.write) return res({ok:false,msg:"escritura apagada",write:{activada:false}},409);
        if(ctl.fail){ ctl.write=false; return res({ok:false,msg:"se perdió la pedalera",write:{activada:false}},409); }
        ctl.knobs.push(body); return res({ok:true,msg:"ok",write:{activada:true}}); } }
    if(/\/status$/.test(url)) return res({online:true,devices:[],bundle:null,live:{available:true,connected:true,error:""},write:{activada:ctl.write,permitidas:[]}});
    if(/\/live\?desde=/.test(url)) return res(ctl.live);
    return res({},404);
  };
}});
const w=dom.window, d=w.document; let bad=0; const ok=(c,m)=>{ if(!c){bad++;console.log("FALLA:",m);} };
const $=(i)=>d.getElementById(i), wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const ev=(t,y)=>{ const e=new w.MouseEvent(t,{bubbles:true,cancelable:true,clientY:y}); return e; };
(async()=>{
  await wait(300); await wait(3200);
  ok(!$("live").hidden,"franja visible");
  ok(/SOLO LECTURA/.test($("lv-tag").textContent),"empieza en solo lectura");
  ok($("lk0").querySelector("b").textContent==="40%","Drive leído 40%");
  // arrastrar sin activar: no manda nada
  $("lk0").dispatchEvent(ev("pointerdown",300)); w.dispatchEvent(ev("pointermove",250)); w.dispatchEvent(ev("pointerup",250));
  await wait(100); ok(ctl.knobs.length===0 && ctl.escr.length===0,"sin activar, arrastrar no envía nada");
  // activar
  $("lv-wr").click(); await wait(100);
  ok(ctl.escr.join()==="true" && ctl.headers[0]==="1","POST /escritura on con cabecera X-Xpedal");
  ok(/ENVIANDO/.test($("lv-tag").textContent) && !$("lv-rs").hidden,"la etiqueta cambia y aparece Restaurar");
  // arrastrar 75 px hacia arriba = +0.5 -> 0.9
  $("lk0").dispatchEvent(ev("pointerdown",300)); w.dispatchEvent(ev("pointermove",225)); await wait(120); w.dispatchEvent(ev("pointerup",225));
  const u=ctl.knobs[ctl.knobs.length-1];
  ok(u && u.bloque===0 && u.grupo===3 && u.tag===0x3f100003 && Math.abs(u.valor-0.9)<1e-6,"envía Drive=0.9: "+JSON.stringify(u));
  ok($("lk0").querySelector("b").textContent==="90%","el dial muestra lo enviado");
  await wait(400); ok($("lk0").querySelector("b").textContent==="90%","el sondeo no pisa lo enviado mientras la perilla física no se mueve");
  // límites
  $("lk0").dispatchEvent(ev("pointerdown",300)); w.dispatchEvent(ev("pointermove",-500)); await wait(120); w.dispatchEvent(ev("pointerup",0));
  ok(ctl.knobs[ctl.knobs.length-1].valor===1,"se limita a 1");
  // ritmo: 50 movimientos seguidos no mandan 50 mensajes
  const n0=ctl.knobs.length; $("lk0").dispatchEvent(ev("pointerdown",300));
  for(let i=0;i<50;i++) w.dispatchEvent(ev("pointermove",300-i)); await wait(150); w.dispatchEvent(ev("pointerup",250));
  ok(ctl.knobs.length-n0<=8,"limita el ritmo: "+(ctl.knobs.length-n0));
  // restaurar al original (0.4)
  $("lv-rs").click(); await wait(150);
  ok(Math.abs(ctl.knobs[ctl.knobs.length-1].valor-0.4)<1e-6 && $("lk0").querySelector("b").textContent==="40%","Restaurar manda el valor original 0.4");
  // la perilla física se mueve: manda la pedalera
  ctl.live={...ctl.live,seq:11,perillas:[{bloque:0,grupo:3,tag:0x3f100003,valor:0.7}]}; await wait(500);
  ok($("lk0").querySelector("b").textContent==="70%","si se mueve la perilla física, el dial la sigue");
  // apagar
  $("lv-wr").click(); await wait(100);
  ok(ctl.escr[ctl.escr.length-1]===false && /SOLO LECTURA/.test($("lv-tag").textContent) && $("lv-rs").hidden,"se apaga y vuelve a solo lectura");
  const n1=ctl.knobs.length; $("lk0").dispatchEvent(ev("pointerdown",300)); w.dispatchEvent(ev("pointermove",200)); w.dispatchEvent(ev("pointerup",200)); await wait(100);
  ok(ctl.knobs.length===n1,"apagado: no envía");
  // error del auxiliar durante el envío -> se apaga y avisa
  $("lv-wr").click(); await wait(100); ctl.fail=true;
  $("lk0").dispatchEvent(ev("pointerdown",300)); w.dispatchEvent(ev("pointermove",250)); await wait(120); w.dispatchEvent(ev("pointerup",250)); await wait(100);
  ok(/SOLO LECTURA/.test($("lv-tag").textContent) && $("lv-wmsg").classList.contains("bad") && /pedalera/.test($("lv-wmsg").textContent),"un error apaga el envío y se muestra: "+$("lv-wmsg").textContent);
  // el auxiliar apaga la escritura por su cuenta (p. ej. se desconectó la pedalera): la interfaz lo refleja
  ctl.fail=false; $("lv-wr").click(); await wait(100); ok(/ENVIANDO/.test($("lv-tag").textContent),"reactivado");
  ctl.write=false; await wait(3200);
  ok(/SOLO LECTURA/.test($("lv-tag").textContent),"si el auxiliar apaga el envío, la interfaz vuelve a solo lectura");
  console.log(bad?("FALLARON "+bad):"LIVE WRITE OK"); process.exit(bad?1:0);
})();
