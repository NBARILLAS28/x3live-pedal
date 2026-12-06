// Prueba en jsdom: lo que se edita en el tone abierto se manda en vivo a la pedalera. Uso: node tests/test_live_edit.js <bundle.x3m>
const fs=require("fs"), path=require("path"), {JSDOM}=require("jsdom");
const html=fs.readFileSync(path.join(__dirname,"../gui/my-xpedal.html"),"utf8");
const ctl={write:false, posts:[], tones:["x"], live:null, escena:null, lecturas:0};
const mk=()=>({seq:10,perillas:[],params:{},tones:ctl.tones,switches:[],eventos:ctl.eventos||[]});
const dom=new JSDOM(html,{runScripts:"dangerously",pretendToBeVisual:true,url:"http://localhost/",beforeParse(w){
  w.Element.prototype.scrollIntoView=function(){};
  w.fetch=(url,opt)=>{
    const post=opt&&opt.method==="POST", body=post?JSON.parse(opt.body):null;
    const res=(o,st=200)=>Promise.resolve({ok:st<300,status:st,json:()=>Promise.resolve(o)});
    if(post){
      if(/\/sonda$/.test(url)) return res({ok:true,valores:ctl.sonda||{}});
      if(/\/escritura$/.test(url)){ ctl.write=body.on; return res({ok:true,write:{activada:ctl.write}}); }
      if(/\/escena$/.test(url)){ ctl.lecturas++; return res(ctl.escena?{ok:true,write:{activada:ctl.write},...ctl.escena}:{ok:false,msg:"sin escena",write:{activada:ctl.write}},ctl.escena?200:409); }
      if(/\/guardar\/preparar$/.test(url)){ ctl.posts.push({ruta:"preparar",...body}); return res(ctl.prepFalla?{ok:false,msg:"no pude leer el canal de destino"}:{ok:true,token:"0123456789abcdef",etiqueta:(Math.floor(body.idx/4)+1)+"ABCD"[body.idx%4],tone1:"Viejo uno",tone2:"Viejo dos",respaldo:"C:\\respaldos-canal\\r.bin"},ctl.prepFalla?409:200); }
      if(/\/guardar$/.test(url)){ ctl.posts.push({ruta:"guardar",...body}); return res({ok:true,confirmado:true,verificado:true,write:{activada:true}}); }
      if(/\/(mover|tone)$/.test(url)){ ctl.posts.push({ruta:url.replace(/.*\//,""),...body}); return res({ok:true,confirmado:true,write:{activada:true}}); }
      ctl.posts.push({ruta:url.replace(/.*\//,""),...body}); return res({ok:true,write:{activada:true}});
    }
    if(/\/status$/.test(url)) return res({online:true,devices:[],bundle:null,live:{available:true,connected:true,error:""},write:{activada:ctl.write}});
    if(/\/live\?desde=/.test(url)) return res(mk());
    return res({},404);
  };
}});
const w=dom.window, d=w.document; let bad=0; const ok=(c,m)=>{ if(!c){bad++;console.log("FALLA:",m);} };
const $=(i)=>d.getElementById(i), wait=(ms)=>new Promise(r=>setTimeout(r,ms)), E=(c)=>w.eval(c);
(async()=>{
  const f=new w.File([fs.readFileSync(process.argv[2])],"b.x3m"); const inp=$("f-x3m"); Object.defineProperty(inp,"files",{value:[f],configurable:true}); inp.dispatchEvent(new w.Event("change")); await wait(300);
  const n1=E("Tone.name(S.bundle.recs[0])"), n2=E("Tone.name(S.bundle.recs[1])"); ok(n1,"tone 1 con nombre: "+n1);
  const drive=E("Blk.params(S.bundle.recs[0],0)[0][0]"), h0=E("JSON.stringify(Blk.head(S.bundle.recs[0],0))"), h=JSON.parse(h0);
  const edit=(c)=>{ E("pushUndo([0]);"+c+";touched(0)"); };
  ctl.tones=["Otro tone"]; await wait(3500);
  edit("Blk.setParam(S.bundle.recs[0],0,"+drive+",0.2)"); await wait(150);
  ok(ctl.posts.length===0,"sin activar el envío no se manda nada");
  $("lv-wr").click(); await wait(100);
  edit("Blk.setParam(S.bundle.recs[0],0,"+drive+",0.3)"); await wait(150);
  ok(ctl.posts.length===0 && /no es el que suena/.test($("lv-wmsg").textContent),"si el tone del editor no es el que suena, no manda: "+$("lv-wmsg").textContent);
  ctl.tones=["Otro tone",n1]; await wait(500);          // la pedalera dice que suena n1
  ctl.posts.length=0;
  edit("Blk.setParam(S.bundle.recs[0],0,"+drive+",0.5)"); await wait(150);
  const k=ctl.posts.filter(p=>p.ruta==="knob");
  ok(k.length===1 && k[0].bloque===h.slot && k[0].grupo===h.group && k[0].tag===drive && Math.abs(k[0].valor-0.5)<1e-6 && k[0].target===0,"perilla del amp: "+JSON.stringify(k));
  // ráfaga: 30 cambios seguidos -> no 30 mensajes
  ctl.posts.length=0; for(let i=1;i<=30;i++) edit("Blk.setParam(S.bundle.recs[0],0,"+drive+","+(0.5+i/100)+")"); await wait(300);
  ok(ctl.posts.length<=3 && Math.abs(ctl.posts[ctl.posts.length-1].valor-0.8)<1e-6,"ráfaga coalescida ("+ctl.posts.length+" mensajes), el último valor es el final");
  // encender/apagar un bloque
  const h7=JSON.parse(E("JSON.stringify(Blk.head(S.bundle.recs[0],7))")), on7=h7.on; ctl.posts.length=0;
  edit("Blk.setOn(S.bundle.recs[0],7,"+(!on7)+")"); await wait(100);
  const b=ctl.posts.filter(p=>p.ruta==="bloque");
  ok(b.length===1 && b[0].slot===h7.slot && b[0].grupo===h7.group && b[0].valor===(on7?0:1) && b[0].target===0,"bloque on/off: "+JSON.stringify(b));
  // deshacer manda el valor anterior
  ctl.posts.length=0; E("undo()"); await wait(100);
  ok(ctl.posts.length===1 && ctl.posts[0].ruta==="bloque" && ctl.posts[0].valor===(on7?1:0),"deshacer vuelve a mandar lo anterior: "+JSON.stringify(ctl.posts));
  // tone 2
  ok(!!n2,"tone 2 con nombre"); if(n2){ ctl.tones=[n1,n2]; await wait(500); ctl.posts.length=0;
    E("pushUndo([1]);Blk.setParam(S.bundle.recs[1],0,"+drive+",0.11);touched(1)"); await wait(100);
    ok(ctl.posts.length===1 && ctl.posts[0].target===1,"Tone 2 usa target 1: "+JSON.stringify(ctl.posts));
    ctl.posts.length=0; E("pushUndo([1]);Tone.setDual(S.bundle.recs[1],!Tone.dual(S.bundle.recs[1]));touched(1)"); await wait(100);
    ok(ctl.posts.some(p=>p.ruta==="dual"),"Dual Tone se manda: "+JSON.stringify(ctl.posts)); }
  // cambio de modelo: se manda el tone completo (como GearBox) y el encendido del bloque
  ctl.posts.length=0; ctl.tones=[n1]; await wait(1800);          // deja pasar la lectura automática de la escena (aún sin escena que leer)
  const cat=h.cat, otro=E("modelOptions(0).find(o=>o.id!==Blk.head(S.bundle.recs[0],0).id||o.cat!==Blk.head(S.bundle.recs[0],0).cat)");
  const preRec=Buffer.from(E("Array.from(S.bundle.recs[0])")), preRec2=Buffer.from(E("Array.from(S.bundle.recs[1])")); const pedTmp=Buffer.from(preRec); pedTmp.writeFloatLE(4.5,96);
  ctl.escena={t1:pedTmp.toString("base64"),t2:preRec2.toString("base64"),sel:0,idx:4294967295,seq:1}; const lecAntes=ctl.lecturas;
  E("pushUndo([0]);changeModel(S.bundle.recs[0],0,"+otro.cat+","+otro.id+");touched(0)"); await wait(300);
  const tn=ctl.posts.filter(p=>p.ruta==="tone");
  // la pedalera tenía valores movidos por el usuario que el editor no conoce: Vol Trim (bytes 96-99, fuera de los bloques) y el Volume del amp (perilla 0x3F100005 del bloque 0)
  const prm=E("JSON.stringify(Blk.params(S.bundle.recs[0],0))"); // ya con el modelo nuevo
  ok(tn.length===1 && tn[0].n===0,"cambio de modelo: manda el tone completo del Tone 1");
  const enviado=Buffer.from(tn[0].rec,"base64");
  ok(enviado.length===2048 && enviado.readFloatLE(96)===4.5,"el tone enviado conserva el Vol Trim que tenía la pedalera (+4.5), no el del editor");
  ok(E("Blk.head(Uint8Array.from("+JSON.stringify(Array.from(enviado))+"),0).id")===otro.id && E("Blk.head(Uint8Array.from("+JSON.stringify(Array.from(enviado))+"),0).cat")===otro.cat,"y lleva el modelo nuevo del amp");
  ok(ctl.lecturas>lecAntes,"antes del tone lee el estado actual de la pedalera");
  ok(ctl.posts.filter(p=>p.ruta==="bloque").length===1 && ctl.posts[0].ruta==="bloque" && ctl.posts[ctl.posts.length-1].ruta==="tone","antes del tone manda el encendido del bloque (orden de GearBox): "+ctl.posts.map(p=>p.ruta));
  ok(/Modelo enviado/.test($("lv-wmsg").textContent),"avisa que el modelo se envió: "+$("lv-wmsg").textContent);
  ctl.posts.length=0; E("pushUndo([0]);Blk.setParam(S.bundle.recs[0],0,"+drive+",0.77);touched(0)"); await wait(100);
  ok(ctl.posts.length===1 && ctl.posts[0].ruta==="knob","después del cambio de modelo solo se manda la diferencia");
  E("undo()"); await wait(200); E("undo()"); await wait(300); ctl.posts.length=0;
  // orden de la cadena: antes <-> después del amp se manda como 0x12 (mover)
  const pos=JSON.parse(E("JSON.stringify(DATA.blocks.map((nm,n)=>({nm,n,...Blk.head(S.bundle.recs[0],n)})))")), md=pos.find(x=>x.nm==="mod");
  const lado=md.group===2?5:2;
  E("pushUndo([0]);Blk.setOn(S.bundle.recs[0],"+md.n+",false);touched(0)"); await wait(150); ctl.posts.length=0;          // Mod apagado: la pedalera lo enciende al moverlo
  E("pushUndo([0]);moveCanon(S.bundle.recs[0],"+md.n+","+lado+");touched(0)"); await wait(150);
  const mv=ctl.posts.filter(p=>p.ruta==="mover"), nuevo=JSON.parse(E("JSON.stringify(Blk.head(S.bundle.recs[0],"+md.n+"))"));
  ok(mv.length===1 && mv[0].target===0 && mv[0].de[0]===md.slot && mv[0].de[1]===md.group && mv[0].a[0]===nuevo.slot && mv[0].a[1]===nuevo.group,"mover Mod antes/después: "+JSON.stringify(mv));
  ok(/Orden de la cadena aplicado/.test($("lv-wmsg").textContent),"avisa que la pedalera confirmó el orden: "+$("lv-wmsg").textContent);
  const bl=ctl.posts.filter(p=>p.ruta==="bloque"); ok(bl.some(p=>p.slot===nuevo.slot&&p.grupo===nuevo.group&&p.valor===0),"al mover un bloque apagado vuelve a mandar su apagado (la pedalera lo enciende al moverlo): "+JSON.stringify(bl));
  ctl.posts.length=0; E("pushUndo([0]);moveCanon(S.bundle.recs[0],"+md.n+","+md.group+");touched(0)"); await wait(150);
  ok(ctl.posts.filter(p=>p.ruta==="mover").length===1,"y de vuelta a su lado");
  // un orden a la medida (dentro del grupo del amp) no tiene mensaje conocido: no se manda y avisa
  ctl.posts.length=0; const gt=pos.find(x=>x.nm==="gate");
  E("pushUndo([0]);Blk.setPos(S.bundle.recs[0],"+gt.n+","+gt.group+","+(gt.slot+7)+");touched(0)"); await wait(150);
  ok(ctl.posts.filter(p=>p.ruta==="mover").length===0 && /orden/.test($("lv-wmsg").textContent),"orden a la medida: no se envía y avisa: "+$("lv-wmsg").textContent);
  E("undo()"); await wait(100); E("LV.shadow={}");
  // Recetas de reverb: pestaña con 3 recetas; Cloud cambia Mod/Delay/Reverb, las perillas de la receta ganan sobre las de la pedalera y se manda un solo tone
  $("tab-r").click(); ok(!$("recp").hidden && $("list").hidden && d.querySelectorAll("#rlist .ritem").length===3,"pestaña Recetas con 3 recetas");
  E("S.ch=0;S.tone=0"); ctl.tones=[n1]; await wait(1800); ctl.posts.length=0;
  const recAntes=Buffer.from(E("Array.from(S.bundle.recs[0])")), rec2=Buffer.from(E("Array.from(S.bundle.recs[1])")); const pedR=Buffer.from(recAntes); pedR.writeFloatLE(3.5,96);
  ctl.escena={t1:pedR.toString("base64"),t2:rec2.toString("base64"),sel:0,idx:4294967295,seq:2};
  d.querySelectorAll("#rlist .ritem button")[0].click(); await wait(500);
  const tR=ctl.posts.filter(p=>p.ruta==="tone"); ok(tR.length===1,"la receta manda un solo tone completo: "+ctl.posts.map(p=>p.ruta));
  if(tR.length){ const rr=Uint8Array.from(Buffer.from(tR[0].rec,"base64")), idr=E("DATA.blocks.indexOf('reverb')"), hr=JSON.parse(E("JSON.stringify(Blk.head(Uint8Array.from("+JSON.stringify(Array.from(rr))+"),"+idr+"))"));
    ok(hr.cat===516 && hr.id===13 && hr.on,"Reverb = Cavernous encendido: "+JSON.stringify(hr));
    const pr=E("Blk.params(Uint8Array.from("+JSON.stringify(Array.from(rr))+"),"+idr+")"), dec=pr.find(x=>x[0]===0x3f100000);
    ok(dec && Math.abs(dec[1]-0.9)<1e-6,"la perilla Decay de la receta (0.9) gana sobre la de la pedalera: "+JSON.stringify(pr));
    ok(Buffer.from(rr).readFloatLE(96)===3.5,"y el Vol Trim de la pedalera se conserva"); }
  ok(/Aplicada «Cloud»/.test($("rmsg").textContent),"avisa: "+$("rmsg").textContent);
  E("undo()"); await wait(300); E("LV.shadow={}"); ctl.escena=null; $("tab-b").click();
  // la pedalera avisa (0x23/0x27) al cambiar de canal con sus botones: el editor vuelve a leer su escena
  ctl.escena={t1:Buffer.from(E("Array.from(S.bundle.recs[0])")).toString("base64"),t2:Buffer.from(E("Array.from(S.bundle.recs[1])")).toString("base64"),sel:0,idx:4294967295,seq:9};
  await wait(2200); const lecAv=ctl.lecturas; ctl.eventos=[{k:"aviso",clase:35,seq:500,t:1}]; await wait(2800);
  ok(ctl.lecturas>lecAv,"un aviso de cambio de canal de la pedalera hace que el editor lea su escena ("+(ctl.lecturas-lecAv)+" lecturas)");
  ctl.eventos=[]; ctl.escena=null;
  // el aviso 0x27 trae el canal seleccionado en la pedalera: el editor lo sigue por número, no por nombre (muchos canales se llaman «User»)
  ctl.escena={t1:Buffer.from(E("Array.from(S.bundle.recs[0])")).toString("base64"),t2:Buffer.from(E("Array.from(S.bundle.recs[1])")).toString("base64"),sel:0,idx:4294967295,seq:10};
  await wait(2200); ctl.eventos=[{k:"aviso",clase:35,seq:600,t:1},{k:"aviso",clase:39,idx:6,seq:601,t:1}]; await wait(2800);
  ok(E("S.ch")===6 && E("Array.from(S.bundle.recs[12])").join()===E("Array.from(S.bundle.recs[0])").join(),"el aviso con canal 6 (2C) lleva el editor a ese canal y le pone lo que tiene la pedalera: ch="+E("S.ch"));
  E("undo()"); ctl.eventos=[]; ctl.escena=null; E("selectCh(0)"); await wait(200);
  // si el canal lo cargué yo desde el editor, no se vuelve a leer encima de lo que tiene el editor
  ctl.escena={t1:Buffer.from(E("Array.from(S.bundle.recs[0])")).toString("base64"),t2:Buffer.from(E("Array.from(S.bundle.recs[1])")).toString("base64"),sel:0,idx:4294967295,seq:11};
  E("lvCanal(9)"); const lec9=ctl.lecturas; ctl.eventos=[{k:"aviso",clase:35,seq:700,t:1},{k:"aviso",clase:39,idx:9,seq:701,t:1}]; await wait(2800);
  ok(ctl.lecturas===lec9 && E("S.ch")===0,"el aviso de un canal que pedí yo no dispara una lectura que pise el editor ("+(ctl.lecturas-lec9)+" lecturas)");
  ctl.eventos=[]; ctl.escena=null; ctl.posts.length=0;
  // Guardar en la pedalera: respaldo + confirmación explícita antes de escribir
  ctl.posts.length=0; E("S.ch=3;S.tone=0");
  ok(!$("lv-sv").hidden,"con el envío activo aparece «Guardar en la pedalera»");
  // si la pedalera está en otro canal que el editor, Guardar se niega (no se guarda en el canal equivocado)
  { const ps=E("LV.pedalSel"), sc=E("S.ch"); E("LV.pedalSel="+((sc+1)%128)); ctl.posts.length=0; $("lv-sv").click(); await wait(150);
    ok(!ctl.posts.some(p=>p.ruta==="/guardar/preparar"||p.ruta==="guardar") && /equivocado/.test($("lv-wmsg").textContent),"Guardar se niega si la pedalera está en otro canal: "+$("lv-wmsg").textContent.slice(0,80));
    E("LV.pedalSel="+sc); }
  // un aviso de canal de la pedalera mueve el editor al instante, aunque la lectura de la escena falle
  { const esc=ctl.escena; ctl.escena=null; E("LV.avisoSeq=1000"); const to=(E("S.ch")+5)%128; ctl.eventos=[{k:"aviso",clase:35,seq:1001,t:1},{k:"aviso",clase:39,idx:to,seq:1002,t:1}]; await wait(900);
    ok(E("S.ch")===to && E("LV.pedalSel")===to,"el editor sigue el canal que elige la pedalera aunque no se pueda leer la escena (ch="+E("S.ch")+")"); ctl.eventos=[]; ctl.escena=esc; E("LV.pedalSel=S.ch"); }
  const chSv=E("S.ch"), recA=Buffer.from(E("Array.from(S.bundle.recs[2*S.ch])")), recB=Buffer.from(E("Array.from(S.bundle.recs[2*S.ch+1])"));
  ctl.prepFalla=true; $("lv-sv").click(); await wait(200);
  ok(ctl.posts.length===1 && ctl.posts[0].ruta==="preparar" && !ctl.posts.some(p=>p.ruta==="guardar") && /no pude leer/.test($("lv-wmsg").textContent) && d.querySelector("#dlg").style.display!=="flex","si no se puede respaldar el canal, no pide confirmar ni guarda: "+$("lv-wmsg").textContent);
  ctl.prepFalla=false; ctl.posts.length=0; $("lv-sv").click(); await wait(200);
  ok(ctl.posts.length===1 && ctl.posts[0].ruta==="preparar" && ctl.posts[0].idx===chSv,"primero pide el respaldo del canal de destino: "+JSON.stringify(ctl.posts));
  const dtxt=d.querySelector("#dlg .box").textContent; ok(d.querySelector("#dlg").style.display==="flex" && /Viejo uno/.test(dtxt) && /respaldos-canal/.test(dtxt) && /PERMANENTE/.test(dtxt) && /Sí, guardar en/.test(dtxt),"el cuadro dice qué se reemplaza, dónde quedó el respaldo y que es permanente: "+dtxt.slice(0,160));
  d.getElementById("dlg-no").click(); await wait(100);
  ok(!ctl.posts.some(p=>p.ruta==="guardar") && /cancelado/.test($("lv-wmsg").textContent),"cancelar: no se escribe nada");
  ctl.posts.length=0; $("lv-sv").click(); await wait(200); d.getElementById("dlg-si").click(); await wait(200);
  const gg=ctl.posts.filter(p=>p.ruta==="guardar");
  ok(gg.length===1 && gg[0].idx===chSv && gg[0].token==="0123456789abcdef" && gg[0].confirmar===(Math.floor(chSv/4)+1)+"ABCD"[chSv%4],"confirmar: manda el canal, el testigo y la etiqueta del canal: "+JSON.stringify(gg.map(x=>({idx:x.idx,c:x.confirmar}))));
  if(gg.length){ const a1=Buffer.from(gg[0].t1,"base64"), b1=Buffer.from(gg[0].t2,"base64");
    ok(a1.length===2048 && b1.length===2048 && a1.slice(16).equals(recA.slice(16)) && b1.slice(16).equals(recB.slice(16)),"se manda el Tone 1 y el Tone 2 del editor completos");
    ok(!a1.slice(0,16).includes(0) && a1.slice(0,16).toString("latin1").trimEnd()===E("Tone.name(S.bundle.recs[2*S.ch])").trimEnd(),"el nombre va relleno con espacios, como en la pedalera"); }
  ok(/verific/.test($("lv-wmsg").textContent) && !$("lv-wmsg").classList.contains("bad"),"avisa que se guardó y se verificó: "+$("lv-wmsg").textContent);
  // elegir un canal en el editor lo carga también en la pedalera (con el envío activo)
  ctl.posts.length=0; const otroCh=(chSv+1)%128; E("selectCh("+otroCh+")"); await wait(150);
  ok(ctl.posts.filter(p=>p.ruta==="canal").length===1 && ctl.posts.find(p=>p.ruta==="canal").idx===otroCh,"elegir un canal con el envío activo manda «cargar canal»: "+JSON.stringify(ctl.posts));
  ctl.posts.length=0; E("selectCh("+otroCh+")"); await wait(100); ok(!ctl.posts.some(p=>p.ruta==="canal"),"elegir el mismo canal otra vez no manda nada");
  E("selectCh("+chSv+")"); await wait(100);
  $("lv-wr").click(); await wait(100); ok($("lv-sv").hidden,"con el envío apagado se oculta el botón de guardar"); $("lv-wr").click(); await wait(100);
  // diagnóstico
  ctl.tones=[n1,n2||n1]; await wait(500); E("S.ch=0;S.tone=0"); ctl.posts.length=0;
  const antes=E("JSON.stringify(Array.from({length:12},(_,n)=>Blk.params(S.bundle.recs[0],n)))");
  $("lv-dg").click(); for(let i=0;i<60 && d.getElementById("dlg").style.display!=="flex";i++) await wait(500);
  ok(d.getElementById("dlg").style.display==="flex","el diagnóstico termina y muestra el informe");
  const txt=d.querySelector("#dlg .box").textContent; ok(/Diagnóstico de envío/.test(txt) && /perillas enviadas bien/.test(txt),"informe: "+txt.slice(0,120));
  const kn=ctl.posts.filter(p=>p.ruta==="knob"), nparams=JSON.parse(antes).reduce((a,x,n)=>a+(n===1?0:x.length),0);
  ok(kn.length===2*nparams,"cada perilla se mueve y se regresa ("+kn.length+" mensajes para "+nparams+" perillas)");
  const orig={}; JSON.parse(antes).forEach((ps,n)=>ps.forEach(([tag,v])=>{orig[n+":"+tag]=v;}));
  const ultimo={}; kn.forEach(p=>{ultimo[p.bloque+"/"+p.grupo+"/"+p.tag]=p.valor;});
  ok(Object.keys(ultimo).length>0 && ctl.posts.filter(p=>p.ruta==="bloque").length>0,"también prueba los interruptores de bloque");
  ok(E("JSON.stringify(Array.from({length:12},(_,n)=>Blk.params(S.bundle.recs[0],n)))")===antes,"el diagnóstico no cambia el tone del editor");
  // si no se puede leer el estado de la pedalera, no se manda el tone (no se pisa nada con datos viejos)
  const escGuard=ctl.escena; ctl.escena=null; ctl.posts.length=0;
  const otro2=E("modelOptions(0).find(o=>o.id!==Blk.head(S.bundle.recs[0],0).id||o.cat!==Blk.head(S.bundle.recs[0],0).cat)");
  E("pushUndo([0]);changeModel(S.bundle.recs[0],0,"+otro2.cat+","+otro2.id+");touched(0)"); await wait(300);
  ok(!ctl.posts.some(p=>p.ruta==="tone") && /No pude leer el estado actual/.test($("lv-wmsg").textContent),"sin lectura de la pedalera no manda el cambio de modelo: "+$("lv-wmsg").textContent);
  ctl.escena=escGuard;
  d.querySelector("#dlg .box button").click();
  // umbral del Noise Gate: perilla en dB (-96..0); nunca manda valores 0..1 (0 dB cierra la puerta y se queda sin sonido)
  { const gi=E("DATA.blocks.indexOf('gate')"); E("S.tone=0;S.blk="+gi+";renderEdit()"); await wait(100); ctl.posts.length=0;
    const ks=[...d.querySelectorAll("#edit .kn")].filter(x=>/Thresh|Umbral|Thr/i.test(x.title)||true);
    const gk=ks.find(x=>/dB$/.test(x.querySelector(".kv").textContent));
    ok(!!gk && /^-\d+ dB$/.test(gk.querySelector(".kv").textContent),"el umbral del gate se muestra en dB: "+(gk&&gk.querySelector(".kv").textContent));
    if (gk) { const h=gk.querySelector(".ks"); for(let i=0;i<5;i++) h.dispatchEvent(new d.defaultView.WheelEvent("wheel",{deltaY:-100,bubbles:true,cancelable:true})); await wait(300);
      const kp=ctl.posts.filter(p=>p.ruta==="knob"); ok(kp.length>0 && kp.every(p=>p.valor<=0 && p.valor>=-96),"el gate manda dB en rango: "+JSON.stringify(kp.map(p=>p.valor))); } }
  // apagar: no manda
  $("lv-wr").click(); await wait(100); ctl.posts.length=0; edit("Blk.setOn(S.bundle.recs[0],7,"+on7+")"); await wait(100);
  ok(ctl.posts.length===0,"apagado no manda");
  console.log(bad?("FALLARON "+bad):"LIVE EDIT OK"); process.exit(bad?1:0);
})();
