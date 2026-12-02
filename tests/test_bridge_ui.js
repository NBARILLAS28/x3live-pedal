// Prueba en jsdom de la detección de la pedalera y la carga automática del respaldo. Uso: node tests/test_bridge_ui.js <bundle.x3m>
const fs=require("fs"), path=require("path"), {JSDOM}=require("jsdom");
const html=fs.readFileSync(path.join(__dirname,"../gui/my-xpedal.html"),"utf8");
const bytes=fs.readFileSync(process.argv[2]);
const ctl={mode:"none", name:"POD X3-2026-Nov-29(16).x3m", mtime:1796000000, hits:{status:0,bundle:0}};
const dom=new JSDOM(html,{runScripts:"dangerously",pretendToBeVisual:true,url:"http://localhost/",beforeParse(w){
  w.Element.prototype.scrollIntoView=function(){};
  w.fetch=(url)=>{
    if(ctl.mode==="none") return Promise.reject(new Error("ECONNREFUSED"));
    if(/\/status$/.test(url)){ ctl.hits.status++; return Promise.resolve({ok:true,json:()=>Promise.resolve({online:ctl.mode==="on",devices:[],bundle:{name:ctl.name,mtime:ctl.mtime,size:bytes.length}})}); }
    if(/\/bundle$/.test(url)){ ctl.hits.bundle++; return Promise.resolve({ok:true,arrayBuffer:()=>Promise.resolve(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length))}); }
    return Promise.resolve({ok:false,status:404});
  };
}});
const w=dom.window, d=w.document; let bad=0; const ok=(c,m)=>{ if(!c){bad++;console.log("FALLA:",m);} };
const $=(i)=>d.getElementById(i), wait=(ms)=>new Promise(r=>setTimeout(r,ms));
(async()=>{
  await wait(300);
  ok(/sin auxiliar/.test($("pedal").textContent),"sin auxiliar: "+$("pedal").textContent);
  ok($("b-ped").hidden,"botón oculto sin auxiliar");
  ctl.mode="off"; await wait(8500);
  ok(/desconectada/.test($("pedal").textContent),"desconectada: "+$("pedal").textContent);
  ok(!$("file-info").textContent.includes("POD X3"),"no carga nada si está desconectada");
  ctl.mode="on"; await wait(3200);
  ok(/EN LÍNEA/.test($("pedal").textContent) && $("pedal").className.includes("on"),"en línea");
  ok(ctl.hits.bundle===1,"descargó el respaldo una vez: "+ctl.hits.bundle);
  ok($("file-info").textContent.includes(ctl.name) && /respaldo de GearBox/.test($("file-info").textContent),"file-info: "+$("file-info").textContent);
  ok(d.querySelectorAll(".row").length>0,"lista de tones cargada");
  ok(!$("b-ped").hidden,"botón visible en línea");
  // editar -> pasar a desconectada y volver: NO debe reemplazar los cambios
  const nm=$("tname"); nm.value="EDITADO"; nm.dispatchEvent(new w.Event("input")); nm.dispatchEvent(new w.Event("change")); await wait(50);
  ctl.mode="off"; await wait(3000); ctl.mode="on"; await wait(3200);
  ok(ctl.hits.bundle===1,"con cambios sin guardar no vuelve a cargar: "+ctl.hits.bundle);
  ok(/modificado/.test($("file-info").textContent),"el cambio sigue ahí: "+$("file-info").textContent);
  ok($("b-ped").classList.contains("pulse"),"botón resaltado en vez de reemplazar");
  console.log(bad?bad+" FALLAS":"BRIDGE UI OK"); process.exit(bad?1:0);
})();
