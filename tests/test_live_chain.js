// Prueba en jsdom: los pedales EN VIVO (Stomp/Mod/Delay/Comp) se pintan en la cadena del tone que suena. Uso: node tests/test_live_chain.js <bundle.x3m>
const fs=require("fs"), path=require("path"), {JSDOM}=require("jsdom");
const html=fs.readFileSync(path.join(__dirname,"../gui/my-xpedal.html"),"utf8");
const bytes=fs.readFileSync(process.argv[2]);
const ctl={live:{perillas:[],params:{},tones:[],switches:[],seq:1}};
const dom=new JSDOM(html,{runScripts:"dangerously",pretendToBeVisual:true,url:"http://localhost/",beforeParse(w){
  w.Element.prototype.scrollIntoView=function(){};
  w.fetch=(url)=>{
    if(/\/status$/.test(url)) return Promise.resolve({ok:true,json:()=>Promise.resolve({online:true,devices:[],bundle:{name:"POD X3-2026-Nov-29(16).x3m",mtime:1796000000,size:bytes.length},live:{available:true,connected:true,error:""}})});
    if(/\/bundle$/.test(url)) return Promise.resolve({ok:true,arrayBuffer:()=>Promise.resolve(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length))});
    if(/\/live\?desde=/.test(url)) return Promise.resolve({ok:true,json:()=>Promise.resolve(ctl.live)});
    return Promise.resolve({ok:false,status:404});
  };
}});
const w=dom.window, d=w.document; let bad=0; const ok=(c,m)=>{ if(!c){bad++;console.log("FALLA:",m);} };
const $=(i)=>d.getElementById(i), wait=(ms)=>new Promise(r=>setTimeout(r,ms));
const tiles=(nm)=>[...d.querySelectorAll('#edit .lane .tw[data-nm="'+nm+'"]')];
(async()=>{
  await wait(3500);
  const lane=d.querySelector("#edit .lane"); ok(!!lane,"hay cadena de tones");
  const name=lane.dataset.tname; ok(!!name,"el tone tiene nombre: "+name);
  ok(![...d.querySelectorAll(".tw.lvon,.tw.lvoff")].length,"sin lectura en vivo no pinta nada");
  ctl.live={perillas:[],params:{},seq:2,tones:["Otro tone"],switches:[{clase:19,bloque:3,grupo:2,valor:1,seq:1000}]};
  await wait(4500);
  ok(![...d.querySelectorAll(".tw.lvon,.tw.lvoff")].length,"si el tone que suena no coincide, no pinta");
  ctl.live={perillas:[],params:{},seq:3,tones:[name],switches:[{clase:19,bloque:3,grupo:2,valor:1,seq:1000},{clase:19,bloque:3,grupo:5,valor:0,seq:1001},{clase:19,bloque:4,grupo:5,valor:1,seq:1002}]};
  await wait(500);
  const nStomp=tiles("stomp").length, nMod=tiles("mod").length;
  console.log("bloques en la cadena -> stomp:",nStomp,"mod:",nMod,"delay:",tiles("delay").length,"comp:",tiles("comp").length);
  ok(lane.classList.contains("lv"),"la fila del tone que suena queda marcada EN VIVO");
  tiles("stomp").filter(t=>t.closest(".lane")===lane).forEach(t=>ok(t.classList.contains("lvon"),"Stomp encendido en vivo"));
  tiles("mod").filter(t=>t.closest(".lane")===lane).forEach(t=>ok(t.classList.contains("lvoff"),"Mod apagado en vivo"));
  tiles("delay").filter(t=>t.closest(".lane")===lane).forEach(t=>ok(t.classList.contains("lvon"),"Delay encendido en vivo"));
  tiles("comp").filter(t=>t.closest(".lane")===lane).forEach(t=>ok(!t.classList.contains("lvon") && !t.classList.contains("lvoff"),"Comp sin estado conocido: no se toca"));
  ok(!tiles("amp").some(t=>t.classList.contains("lvon")||t.classList.contains("lvoff")),"el amp no se toca");
  // seguir pintando después de que el editor se redibuja (p. ej. al cambiar de bloque)
  const t0=tiles("stomp").find(t=>t.closest(".lane")===lane); if(t0) t0.click(); await wait(200);
  tiles("stomp").filter(t=>t.closest(".lane")===lane).forEach(t=>ok(t.classList.contains("lvon"),"sigue encendido tras redibujar"));
  // el estado del archivo NO cambia
  ok(!/modificado/.test($("file-info").textContent),"no marca el archivo como modificado: "+$("file-info").textContent);
  console.log(bad?bad+" FALLAS":"LIVE CHAIN OK"); process.exit(bad?1:0);
})();
