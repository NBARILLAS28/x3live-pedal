// Prueba en jsdom: lo que se edita en el tone abierto se manda en vivo a la pedalera. Uso: node tests/test_live_edit.js <bundle.x3m>
const fs=require("fs"), path=require("path"), {JSDOM}=require("jsdom");
const html=fs.readFileSync(path.join(__dirname,"../gui/my-xpedal.html"),"utf8");
const ctl={write:false, posts:[], tones:["x"], live:null};
const mk=()=>({seq:10,perillas:[],params:{},tones:ctl.tones,switches:[]});
const dom=new JSDOM(html,{runScripts:"dangerously",pretendToBeVisual:true,url:"http://localhost/",beforeParse(w){
  w.Element.prototype.scrollIntoView=function(){};
  w.fetch=(url,opt)=>{
    const post=opt&&opt.method==="POST", body=post?JSON.parse(opt.body):null;
    const res=(o,st=200)=>Promise.resolve({ok:st<300,status:st,json:()=>Promise.resolve(o)});
    if(post){
      if(/\/escritura$/.test(url)){ ctl.write=body.on; return res({ok:true,write:{activada:ctl.write}}); }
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
  // cambio de modelo: no se manda, avisa
  ctl.posts.length=0; ctl.tones=[n1]; await wait(500);
  const cat=h.cat, otro=E("modelOptions(0).find(o=>o.id!==Blk.head(S.bundle.recs[0],0).id||o.cat!==Blk.head(S.bundle.recs[0],0).cat)");
  E("pushUndo([0]);changeModel(S.bundle.recs[0],0,"+otro.cat+","+otro.id+");touched(0)"); await wait(100);
  ok(ctl.posts.filter(p=>p.ruta==="knob"&&p.bloque===h.slot&&p.grupo===h.group).length===0 && /modelo/.test($("lv-wmsg").textContent),"cambio de modelo no se envía y avisa: "+$("lv-wmsg").textContent+" / "+ctl.posts.length);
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
  d.querySelector("#dlg .box button").click();
  // apagar: no manda
  $("lv-wr").click(); await wait(100); ctl.posts.length=0; edit("Blk.setOn(S.bundle.recs[0],7,"+on7+")"); await wait(100);
  ok(ctl.posts.length===0,"apagado no manda");
  console.log(bad?("FALLARON "+bad):"LIVE EDIT OK"); process.exit(bad?1:0);
})();
