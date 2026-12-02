// Prueba de interfaz en jsdom (requiere: npm i jsdom). Uso: node tests/test_ui.js <bundle.x3m> <carpeta con .l6t>
const fs=require("fs"), path=require("path"), {JSDOM}=require("jsdom");
const html=fs.readFileSync(path.join(__dirname,"../gui/my-xpedal.html"),"utf8");
const [bundle, l6dir]=[process.argv[2], process.argv[3]];
const dom=new JSDOM(html,{runScripts:"dangerously",pretendToBeVisual:true,url:"http://localhost/"});
const w=dom.window, d=w.document; let bad=0; const ok=(c,m)=>{ if(!c){bad++;console.log("FALLA:",m);} };
w.Element.prototype.scrollIntoView=function(){};
const downloads=[]; w.URL.createObjectURL=(b)=>{downloads.push(b);return "blob:x";};
w.HTMLAnchorElement.prototype.click=function(){ downloads.push({name:this.download}); };
function mkFile(p,name){ const buf=fs.readFileSync(p); return new w.File([buf],name||path.basename(p)); }
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
(async()=>{
  const $=(i)=>d.getElementById(i);
  // abrir bundle
  const inp=$("f-x3m"); Object.defineProperty(inp,"files",{value:[mkFile(bundle)],configurable:true}); inp.dispatchEvent(new w.Event("change")); await wait(300);
  ok(d.querySelectorAll(".row").length>0,"lista de tones");
  ok(!$("b-exp").disabled,"botón exportar habilitado");
  // exportar
  $("b-exp").click(); await wait(50);
  const dn=downloads.find(x=>x.name); ok(dn && /\.l6t$/.test(dn.name),"descarga .l6t "+(dn&&dn.name));
  const blob=downloads.find(x=>x.size); ok(blob && blob.size>1500,"blob l6t");
  // biblioteca: guardar tone actual y aplicar
  $("tab-l").click(); ok(!$("libp").hidden && $("list").hidden,"pestaña biblioteca");
  $("l-cur").click(); ok($("llist").querySelectorAll(".litem").length===1,"tone actual en biblioteca");
  // agregar .l6t del disco
  const files=fs.readdirSync(l6dir).filter(f=>f.endsWith(".l6t")).slice(0,3).map(f=>mkFile(l6dir+"/"+f));
  const lf=$("f-lib"); Object.defineProperty(lf,"files",{value:files,configurable:true}); lf.dispatchEvent(new w.Event("change")); await wait(200);
  ok($("llist").querySelectorAll(".litem").length===1+files.length,"agregados "+files.length);
  // aplicar el 2º al tone actual
  const before=$("tname").value; const btn=$("llist").querySelectorAll(".litem")[1].querySelector("button.pri"); ok(!btn.disabled && /Destino: 01A/.test($("ldest").textContent),"Aplicar habilitado y destino visible");
  btn.click(); ok(/Aplicado/.test($("lmsg").textContent),"mensaje aplicado"); ok($("tname").value!==before,"nombre cambió a "+$("tname").value);
  ok(!$("b-undo").disabled,"deshacer disponible"); $("b-undo").click(); ok($("tname").value===before,"deshacer restaura");
  // drag&drop de bloques
  $("tab-b").click();
  const dt=()=>({types:["text/plain"],_d:{},setData(k,v){this._d[k]=v},getData(k){return this._d[k]},effectAllowed:"",dropEffect:""});
  const ev=(type,data)=>{ const e=new w.Event(type,{bubbles:true,cancelable:true}); e.dataTransfer=data; return e; };
  const lane=d.querySelector(".lane.sel"); const tiles=[...lane.querySelectorAll(".tw[draggable=true]")];
  ok(tiles.length>0,"hay bloques movibles ("+tiles.length+")");
  const pre=lane.querySelector(".grp.pre"), post=lane.querySelector(".grp.post"); ok(pre&&post,"grupos pre/post");
  const inPre=[...pre.querySelectorAll(".tw")].length, inPost=[...post.querySelectorAll(".tw")].length;
  const src=tiles.find(t=>["mod","delay","reverb","vol","fxloop","comp"].includes(t.dataset.nm)), srcInPre=pre.contains(src), tgt=srcInPre?post:pre;
  const D=dt(); src.dispatchEvent(ev("dragstart",D));
  const over=ev("dragover",D); tgt.dispatchEvent(over); ok(over.defaultPrevented,"dragover acepta destino contrario");
  const same=ev("dragover",D); (srcInPre?pre:post).dispatchEvent(same); ok(same.defaultPrevented,"dragover acepta la misma zona (reordenar)");
  tgt.dispatchEvent(ev("drop",D)); await wait(20);
  const lane2=d.querySelector(".lane.sel"); const pre2=lane2.querySelector(".grp.pre"), post2=lane2.querySelector(".grp.post");
  const n2=[ [...pre2.querySelectorAll(".tw")].length, [...post2.querySelectorAll(".tw")].length ];
  ok(srcInPre? (n2[0]===inPre-1 && n2[1]===inPost+1) : (n2[0]===inPre+1 && n2[1]===inPost-1),"el bloque cambió de grupo "+[inPre,inPost]+"->"+n2);
  ok(!$("b-undo").disabled,"drop deja deshacer"); $("b-undo").click();
  const lane3=d.querySelector(".lane.sel"); ok([...lane3.querySelectorAll(".grp.pre .tw")].length===inPre,"deshacer devuelve el bloque");
  // reordenar dentro de la misma zona: soltar el ÚLTIMO bloque de DESPUÉS sobre el primero (mitad izquierda) lo deja primero
  { const lp=d.querySelector(".lane.sel .grp.post"); const ts=[...lp.querySelectorAll(".tw")];
    if (ts.length>=2) { const nm=ts[ts.length-1].dataset.nm, D2=dt();
      ts[ts.length-1].dispatchEvent(ev("dragstart",D2));
      const e2=ev("drop",D2); e2.clientX=-1e6; ts[0].dispatchEvent(e2); await wait(20);   // jsdom: rect en 0 → clientX negativo = mitad izquierda
      const nuevo=[...d.querySelectorAll(".lane.sel .grp.post .tw")].map(t=>t.dataset.nm);
      ok(nuevo[0]===nm && nuevo.length===ts.length,"reordenar en la misma zona: "+nm+" queda primero ("+nuevo+")");
      ok(!!d.getElementById("toast") && d.getElementById("toast").classList.contains("on"),"avisa que es experimental");
      $("b-undo").click(); } }
  // soltar un efecto junto al amp: sobre la mitad derecha del AMP queda entre amp y cab
  { const lp=d.querySelector(".lane.sel"); const fx=[...lp.querySelectorAll(".grp.post .tw, .grp.pre .tw")].find(t=>["mod","delay","reverb","vol","fxloop"].includes(t.dataset.nm));
    if (fx) { const nm=fx.dataset.nm, D3=dt(); fx.dispatchEvent(ev("dragstart",D3));
      const amp=lp.querySelector('.grp.amp .tw[data-nm="amp"]'), e3=ev("drop",D3); e3.clientX=1e6; amp.dispatchEvent(e3); await wait(20);
      const g3=[...d.querySelectorAll(".lane.sel .grp.amp .tw")].map(t=>t.dataset.nm);
      ok(g3.join()===["amp",nm,"cab","eq"].join(),"efecto junto al amp: "+g3);
      $("b-undo").click(); } }
  // subdivisión del delay: selector en el panel del delay
  { const lane=d.querySelector(".lane.sel"); const del=[...lane.querySelectorAll(".tw")].find(t=>/^DELAY/.test(t.title));
    ok(!!del,"hay bloque delay"); del.click(); await wait(20);
    const sel=[...d.querySelectorAll(".panel select")].find(x=>x.options.length===14 && x.options[0].text==="Off");
    ok(!!sel,"selector de subdivisión (14 opciones)");
    if(sel){ const was=sel.value; sel.value="9"; sel.dispatchEvent(new w.Event("change")); await wait(20);
      const sel2=[...d.querySelectorAll(".panel select")].find(x=>x.options.length===14&&x.options[0].text==="Off");
      ok(sel2.value==="9","subdivisión 8th aplicada"); $("b-undo").click(); await wait(20);
      const sel3=[...d.querySelectorAll(".panel select")].find(x=>x.options.length===14&&x.options[0].text==="Off");
      ok(sel3.value===was,"deshacer restaura la subdivisión"); } }
  // soltar un .l6t en la ventana -> biblioteca
  $("tab-l").click(); const n0=$("llist").querySelectorAll(".litem").length;
  const dropEv=new w.Event("drop",{bubbles:true,cancelable:true}); dropEv.dataTransfer={types:["Files"],files:files.slice(0,2)};
  d.body.dispatchEvent(dropEv); await wait(200);
  ok($("llist").querySelectorAll(".litem").length===n0+2,"soltar 2 .l6t los agrega a la biblioteca");
  ok(!$("libp").hidden,"se abre la biblioteca");
  console.log(bad?bad+" FALLAS":"UI OK");
  process.exit(bad?1:0);
})();
