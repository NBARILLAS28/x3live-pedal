// Prueba en jsdom: al conectar (o con «Leer pedalera») el editor carga la escena que tiene la pedalera: perillas, pedales encendidos/apagados, modelos y orden.
// Uso: node tests/test_live_scene.js <bundle.x3m>
const fs=require("fs"), path=require("path"), {JSDOM}=require("jsdom");
const html=fs.readFileSync(path.join(__dirname,"../gui/my-xpedal.html"),"utf8");
const bytes=fs.readFileSync(process.argv[2]);
const ctl={write:false, posts:[], escena:null, lecturas:0, conectado:true, canales:null, lecIdx:[]};
const dom=new JSDOM(html,{runScripts:"dangerously",pretendToBeVisual:true,url:"http://localhost/",beforeParse(w){
  w.Element.prototype.scrollIntoView=function(){};
  w.fetch=(url,opt)=>{
    const post=opt&&opt.method==="POST", body=post?JSON.parse(opt.body):null;
    const res=(o,st=200)=>Promise.resolve({ok:st<300,status:st,json:()=>Promise.resolve(o),arrayBuffer:()=>Promise.resolve(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length))});
    if(post){
      if(/\/sonda$/.test(url)){ ctl.sondaN=(ctl.sondaN||0)+1; return res({ok:true,valores:ctl.sonda||{}}); }
      if(/\/escritura$/.test(url)){ ctl.write=body.on; return res({ok:true,write:{activada:ctl.write}}); }
      if(/\/escena$/.test(url) && Number.isInteger(body.idx) && body.idx<128){            // lectura de un canal concreto (la pedalera lo contesta con SU contenido)
        ctl.lecIdx.push(body.idx); const c=ctl.canales&&ctl.canales[body.idx];
        return res(c?{ok:true,write:{activada:ctl.write},t1:c[0],t2:c[1],sel:null,idx:body.idx,seq:9}:{ok:false,msg:"sin canal",write:{activada:ctl.write}},c?200:409);
      }
      if(/\/escena$/.test(url)){ ctl.lecturas++; return res(ctl.escena?{ok:true,write:{activada:ctl.write},...ctl.escena}:{ok:false,msg:"sin escena",write:{activada:ctl.write}},ctl.escena?200:409); }
      ctl.posts.push({ruta:url.replace(/.*\//,""),...body}); return res({ok:true,confirmado:true,write:{activada:true}});
    }
    if(/\/status$/.test(url)) return res({online:true,devices:[],bundle:{name:"POD X3-2026-Nov-29(16).x3m",mtime:1796000000,size:bytes.length},live:{available:true,connected:ctl.conectado,error:""},write:{activada:ctl.write}});
    if(/\/bundle$/.test(url)) return res({});
    if(/\/live\?desde=/.test(url)) return res({seq:5,perillas:[],params:{},tones:[],switches:[]});
    return res({},404);
  };
}});
const w=dom.window, d=w.document; let bad=0; const ok=(c,m)=>{ if(!c){bad++;console.log("FALLA:",m);} };
const $=(i)=>d.getElementById(i), wait=(ms)=>new Promise(r=>setTimeout(r,ms)), E=(c)=>w.eval(c);
const b64=(a)=>Buffer.from(a).toString("base64");
(async()=>{
  await wait(3500);                                                   // el respaldo se carga solo
  // al conectar, sin tocar nada: lee la escena y la muestra (reintenta mientras la pedalera aún no contesta)
  const aN=E("Tone.name(S.bundle.recs[14]).trim()"), aEsc=E("(()=>{const r=S.bundle.recs[14].slice();Blk.setOn(r,2,!Blk.head(r,2).on);return Array.from(r)})()"), aOn=E("Blk.head(S.bundle.recs[14],2).on");
  ctl.escena={t1:b64(aEsc),t2:b64(E("Array.from(S.bundle.recs[15])")),sel:0,idx:4294967295,seq:1}; ctl.lecturas=0;
  await wait(4500);
  ok(ctl.lecturas>=1 && E("S.ch")===7 && E("Blk.head(S.bundle.recs[14],2).on")===!aOn,"al conectar lee solo la escena de la pedalera y la muestra (canal "+E("S.ch")+", lecturas "+ctl.lecturas+")");
  const nLect=ctl.lecturas; await wait(2500); ok(ctl.lecturas===nLect,"y no sigue leyendo sin parar ("+nLect+" -> "+ctl.lecturas+")");
  E("undo()"); ctl.escena=null;
  const ch=5, i0=ch*2, nom=E("Tone.name(S.bundle.recs["+i0+"]).trim()"); ok(nom,"el canal de la prueba tiene un tone: "+nom);
  // la pedalera tiene el mismo tone pero con otra perilla de Drive, un bloque apagado y el Tone 2 seleccionado
  const r1=E("Array.from(S.bundle.recs["+i0+"])"), r2=E("Array.from(S.bundle.recs["+(i0+1)+"])");
  const drive=E("Blk.params(S.bundle.recs["+i0+"],0)[0][0]");
  const m1=E("(()=>{const r=S.bundle.recs["+i0+"].slice();Blk.setParam(r,0,"+drive+",0.123);Blk.setOn(r,3,!Blk.head(r,3).on);return Array.from(r)})()");
  const on3=E("Blk.head(S.bundle.recs["+i0+"],3).on");
  ctl.escena={t1:b64(m1),t2:b64(r2),sel:1,idx:4294967295,seq:1};
  E("selectCh(0)"); ctl.posts.length=0; ctl.lecturas=0;
  $("lv-rd").click(); await wait(300);
  ok(ctl.lecturas===1,"«Leer pedalera» pide la escena");
  ok(E("S.ch")===ch,"selecciona el canal que tiene ese tone: "+E("S.ch"));
  ok(E("S.tone")===(Buffer.from(r2).some(x=>x)&&E("Tone.name(S.bundle.recs["+(i0+1)+"]).trim()")?1:0),"selecciona el tone que la pedalera tiene seleccionado");
  ok(Math.abs(E("Blk.params(S.bundle.recs["+i0+"],0).find(p=>p[0]==="+drive+")[1]")-0.123)<1e-6,"la perilla de la pedalera aparece en el editor");
  ok(E("Blk.head(S.bundle.recs["+i0+"],3).on")===!on3,"el pedal encendido/apagado de la pedalera aparece en el editor");
  ok(E("S.dirty.has("+i0+")"),"el tone figura como distinto del respaldo (●)");
  ok(ctl.posts.length===0,"leer NO manda nada de vuelta a la pedalera: "+JSON.stringify(ctl.posts.map(p=>p.ruta)));
  E("undo()"); ok(E("Blk.head(S.bundle.recs["+i0+"],3).on")===on3,"se puede deshacer la lectura");
  // con el envío activado, lo leído tampoco se devuelve y los cambios siguientes sí salen
  $("lv-rd").click(); await wait(300);
  $("lv-wr").click(); await wait(150); ctl.posts.length=0;
  $("lv-rd").click(); await wait(300);
  ok(ctl.posts.length===0,"con el envío activo, leer tampoco manda nada: "+JSON.stringify(ctl.posts.map(p=>p.ruta)));
  E("pushUndo(["+i0+"]);Blk.setParam(S.bundle.recs["+i0+"],0,"+drive+",0.5);touched("+i0+")"); await wait(150);
  ok(ctl.posts.filter(p=>p.ruta==="knob").length===1 && ctl.posts[0].tag===drive,"un cambio hecho después sí se envía (solo esa perilla): "+JSON.stringify(ctl.posts));
  $("lv-wr").click(); await wait(150);
  // un tone que no está en el respaldo va a un canal vacío del editor (si lo hay)
  const vacios=E("Array.from({length:128},(_,c)=>c).filter(c=>Tone.isEmpty(S.bundle.recs[2*c])&&Tone.isEmpty(S.bundle.recs[2*c+1]))");
  const nuevo=E("(()=>{const r=S.bundle.recs[0].slice();for(let i=0;i<16;i++)r[i]=0;'ZZ Nuevo'.split('').forEach((c,i)=>r[i]=c.charCodeAt(0));return Array.from(r)})()");
  ctl.escena={t1:b64(nuevo),t2:b64(new Uint8Array(2048)),sel:0,idx:4294967295,seq:2};
  $("lv-rd").click(); await wait(300);
  if(vacios.length){ ok(E("S.ch")===vacios[0] && E("Tone.name(S.bundle.recs["+(2*vacios[0])+"])")==="ZZ Nuevo","tone que no está en el respaldo -> primer canal vacío ("+vacios[0]+")"); }
  else console.log("(el respaldo de prueba no tiene canales vacíos: se omite esa comprobación)");
  // tone que NO está en el respaldo y la pedalera está en el canal 3A (8): el editor lo busca leyendo canales de la pedalera y se pone en 3A (no en 1A ni en un vacío)
  { E("LV.scanAt=0"); E("LV.escenaPend=false"); for(let k=0;k<60&&E("LV.rd");k++) await wait(200); E("selectCh(0)"); E("LV.pedalCh=null");
    const nombre=(rec,n)=>E("(()=>{const r=Uint8Array.from("+JSON.stringify(Array.from(rec))+");Tone.setName(r,'"+n+"');return Array.from(r)})()");
    const r8a=E("Array.from(S.bundle.recs[16])"), r8b=E("Array.from(S.bundle.recs[17])"), x1=nombre(r8a,"NERY-ROCK"), x2=nombre(r8b,"NERY-ROCK-FX");
    ctl.canales={}; for(let c=0;c<128;c++) ctl.canales[c]=[b64(c===8?x1:E("Array.from(S.bundle.recs["+2*c+"])")),b64(c===8?x2:E("Array.from(S.bundle.recs["+(2*c+1)+"])"))];
    ctl.escena={t1:b64(x1),t2:b64(x2),sel:0,idx:4294967295,seq:3}; ctl.lecIdx.length=0; ctl.posts.length=0;
    $("lv-rd").click(); await wait(6500);
    ok(E("S.ch")===8,"tone nuevo: lo busca en la pedalera y selecciona el canal 3A (8), no 1A: "+E("S.ch")+" leyó "+ctl.lecIdx.length+" canales");
    ok(E("Tone.name(S.bundle.recs[16]).trim()")==="NERY-ROCK","el editor muestra en 3A lo que la pedalera tiene ahí");
    ok(ctl.lecIdx.length<=10,"y no lee todos los canales cuando lo encuentra pronto ("+ctl.lecIdx.length+")");
    ok(ctl.posts.length===0,"buscar el canal no manda nada a la pedalera");
    E("undo()"); ctl.canales=null; }
  // la pedalera contesta su canal (consulta 0x21 arg 8): el editor lo usa sin leer canales a ciegas y la sigue cuando cambia de canal
  { E("LV.escenaPend=false"); for(let k=0;k<60&&E("LV.rd");k++) await wait(200);
    const par=(c)=>[b64(E("Array.from(S.bundle.recs["+2*c+"])")),b64(E("Array.from(S.bundle.recs["+(2*c+1)+"])"))];
    E("LV.canalMs=1500");                                                         // en la prueba se pregunta rápido (en la app real, cada ~20 s)
    ctl.canales=null; E("selectCh(0)"); E("LV.pedalCh=null"); E("LV.canalVisto=null"); ctl.lecIdx.length=0; ctl.posts.length=0;
    const p12=par(12); ctl.escena={t1:p12[0],t2:p12[1],sel:0,idx:4294967295,seq:5}; ctl.sonda={8:12};
    await wait(4500);
    ok(E("S.ch")===12,"consulta de canal: el editor queda en el canal que dice la pedalera ("+E("S.ch")+")");
    ok(ctl.lecIdx.length===0,"y sin leer canales a ciegas ("+ctl.lecIdx.length+")");
    const p14=par(14); ctl.escena={t1:p14[0],t2:p14[1],sel:0,idx:4294967295,seq:6}; ctl.sonda={8:14};
    await wait(7000);
    ok(E("S.ch")===14 && E("LV.pedalSel")===14,"la pedalera cambia de canal: el editor la sigue ("+E("S.ch")+")");
    ok(ctl.posts.every(p=>p.ruta!=="canal"&&p.ruta!=="knob"),"seguirla no manda nada a la pedalera: "+JSON.stringify(ctl.posts.map(p=>p.ruta)));
    E("LV.canalMs=0"); ctl.sonda=null; ctl.escena=null; }
  // el estado de STOMP / MOD / DELAY / COMP sale de la escena que lee de la pedalera (la pedalera no lo vuelve a avisar al cambiar de canal)
  { for(let k=0;k<60&&E("LV.rd");k++) await wait(200);
    const par=(c)=>[b64(E("Array.from(S.bundle.recs["+2*c+"])")),b64(E("Array.from(S.bundle.recs["+(2*c+1)+"])"))];
    const p=par(5), t1=Buffer.from(p[0],"base64"), n=E('DATA.blocks.indexOf("stomp")'), o=228+140*n+8;
    ok(E("Blk.head(S.bundle.recs[10],"+n+").cat")>0 || true,"(el canal 3 del respaldo puede no tener stomp)");
    for(const v of [1,0]){ t1[o]=v; ctl.escena={t1:t1.toString("base64"),t2:p[1],sel:0,idx:4294967295,seq:20+v}; ctl.sonda={8:5}; E("LV.pedalCh=5"); E("LV.escSeq=0");
      E("escenaLeer(false)"); await wait(1500);
      const tieneStomp=E("Blk.head(S.bundle.recs[10],"+n+").cat")>0;
      ok(tieneStomp,"el canal de prueba tiene un STOMP"); if(tieneStomp) ok($("lp1").classList.contains("on")===!!v && !$("lp1").classList.contains("un"),"STOMP "+(v?"encendido":"apagado")+" en la escena: el indicador lo refleja sin que se pise el pedal"); }
    ctl.sonda=null; ctl.escena=null; }
  // por defecto NO se pregunta el canal cada pocos segundos (colgaba la pedalera al cambiar de canal): solo tras un aviso, y esperando a que cargue el canal
  { for(let k=0;k<60&&E("LV.rd");k++) await wait(200);
    ctl.sondaN=0; const p16=(c=>[b64(E("Array.from(S.bundle.recs["+2*c+"])")),b64(E("Array.from(S.bundle.recs["+(2*c+1)+"])"))])(16);
    ctl.escena={t1:p16[0],t2:p16[1],sel:0,idx:4294967295,seq:7}; ctl.sonda={8:16}; E("LV.pedalCh=null"); E("LV.canalVisto=null"); E("LV.canalAt=0");
    await wait(2500); ok(ctl.sondaN<=1,"sin avisos, no se le pregunta el canal cada pocos segundos ("+ctl.sondaN+")");
    ctl.sondaN=0; E("LV.quietoHasta=Date.now()+3000"); E("LV.escenaPend=true"); E("LV.escenaN=0"); E("LV.escenaAt=Date.now()+3000");
    await wait(1500); ok(ctl.sondaN===0 && E("LV.rd")===false,"tras un aviso no manda nada en los primeros segundos ("+ctl.sondaN+")");
    ctl.sonda=null; ctl.escena=null; }
  // sin respuesta de la pedalera: avisa y no toca nada
  ctl.escena=null; for(let k=0;k<60&&E("LV.rd");k++) await wait(200); const antes=E("JSON.stringify(Array.from(S.bundle.recs[0]))"); $("lv-rd").click(); await wait(3000);
  ok(E("JSON.stringify(Array.from(S.bundle.recs[0]))")===antes && /sin escena/.test($("lv-wmsg").textContent),"si la pedalera no contesta, avisa y no cambia nada: "+$("lv-wmsg").textContent);
  console.log(bad?bad+" FALLAS":"LIVE SCENE OK"); process.exit(bad?1:0);
})();
