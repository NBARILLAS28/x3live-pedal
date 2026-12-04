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
  const src=tiles[0], srcInPre=pre.contains(src), tgt=srcInPre?post:pre;
  const D=dt(); src.dispatchEvent(ev("dragstart",D));
  const over=ev("dragover",D); tgt.dispatchEvent(over); ok(over.defaultPrevented,"dragover acepta destino contrario");
  const same=ev("dragover",D); (srcInPre?pre:post).dispatchEvent(same); ok(!same.defaultPrevented,"dragover rechaza mismo grupo");
  tgt.dispatchEvent(ev("drop",D)); await wait(20);
  const lane2=d.querySelector(".lane.sel"); const pre2=lane2.querySelector(".grp.pre"), post2=lane2.querySelector(".grp.post");
  const n2=[ [...pre2.querySelectorAll(".tw")].length, [...post2.querySelectorAll(".tw")].length ];
  ok(srcInPre? (n2[0]===inPre-1 && n2[1]===inPost+1) : (n2[0]===inPre+1 && n2[1]===inPost-1),"el bloque cambió de grupo "+[inPre,inPost]+"->"+n2);
  ok(!$("b-undo").disabled,"drop deja deshacer"); $("b-undo").click();
  const lane3=d.querySelector(".lane.sel"); ok([...lane3.querySelectorAll(".grp.pre .tw")].length===inPre,"deshacer devuelve el bloque");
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
  // EQ general: diálogo, aplicar a todos los tones, deshacer
  { const eqOf=(i)=>Array.from(w.eval("S.bundle.recs["+i+"]")).slice(1348,1348+140).join();
    const all=w.eval("S.bundle.recs.map((r,i)=>i).filter(i=>!Tone.isEmpty(S.bundle.recs[i]))"); const before=all.map(eqOf), nonEq=(i)=>Array.from(w.eval("S.bundle.recs["+i+"]")).slice(0,1348).join();
    const ne0=all.map(nonEq);
    ok(!$("b-eq").disabled,"botón EQ general habilitado");
    $("b-eq").click(); const box=d.querySelector("#dlg .box"); ok(d.getElementById("dlg").style.display==="flex" && /EQ general/.test(box.textContent),"se abre el diálogo EQ general");
    const pre=[...box.querySelectorAll(".pre button")].find(b=>b.textContent==="Más brillo"); ok(!!pre,"preset Más brillo"); pre.click();
    const chk=[...box.querySelectorAll(".grid input[type=checkbox]")]; ok(chk.length===4 && !chk[0].checked && chk[2].checked && chk[3].checked,"preset marca las bandas 3 y 4");
    const cn=box.querySelector(".cnt").textContent; ok(new RegExp("Se modificarán "+all.length+" tone").test(cn),"cuenta de tones: "+cn);
    const ap=box.querySelector(".acts button.pri"); ok(!ap.disabled,"Aplicar habilitado"); ap.click();
    ok(/EQ general aplicado/.test(d.querySelector("#dlg .box").textContent),"informe del EQ general");
    const after=all.map(eqOf); ok(after.filter((a,k)=>a!==before[k]).length>=all.length-2,"el EQ cambió en casi todos los tones");
    ok(all.every((i,k)=>nonEq(i)===ne0[k]),"fuera del bloque EQ no cambió nada");
    ok(/tone\(s\) modificado/.test($("file-info").textContent),"el archivo figura modificado");
    $("dlg").style.display="none"; $("b-undo").click(); await wait(20);
    ok(all.every((i,k)=>eqOf(i)===before[k]),"un solo Deshacer revierte el EQ en todos los tones");
    ok(/sin cambios/.test($("file-info").textContent),"tras deshacer: "+$("file-info").textContent); }
  console.log(bad?bad+" FALLAS":"UI OK");
  process.exit(bad?1:0);
})();
