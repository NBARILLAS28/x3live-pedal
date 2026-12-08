// moveBlock: reordenar bloques dentro de ANTES/DESPUÉS del amp y cruzar al otro lado, reparte los mismos slots y es reversible.
global.DATA = require("../gui/data.json");
const C = require("../gui/core.js"), fs = require("fs");
const b = new C.Bundle(new Uint8Array(fs.readFileSync(process.argv[2])));
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log("FALLA:", m); } };
const idx = (nm) => DATA.blocks.indexOf(nm);
const ord = (r, g) => C.chainOrder(r).filter((x) => x.group === g).map((x) => x.nm).join(",");
let n = 0;
for (const r0 of b.recs) {
  if (C.Tone.isEmpty(r0)) continue;
  const r = r0.slice(), orig = r0.slice();
  const post = C.chainOrder(r).filter((x) => x.group === 5);
  if (post.length < 3) continue;
  n++;
  const slots = post.map((x) => x.slot).sort((a, c) => a - c).join();
  // último de la zona al principio
  const ultimo = post[post.length - 1];
  C.moveBlock(r, ultimo.n, 5, 0);
  const nuevo = C.chainOrder(r).filter((x) => x.group === 5);
  ok(nuevo[0].nm === ultimo.nm, `${ultimo.nm} queda primero`);
  ok(nuevo.map((x) => x.slot).sort((a, c) => a - c).join() === slots, "se reparten los mismos slots");
  ok(nuevo.slice(1).map((x) => x.nm).join() === post.slice(0, -1).map((x) => x.nm).join(), "los demás conservan su orden relativo");
  // volver a ponerlo al final deja el tone idéntico
  C.moveBlock(r, ultimo.n, 5, post.length - 1);
  ok(Buffer.compare(Buffer.from(r), Buffer.from(orig)) === 0, "volver al orden original = idéntico byte a byte");
  // cruzar: un bloque con POS (el primero que lo tenga) pasa al otro lado, en el medio, y regresa
  const mv = post.find((x) => C.POS[x.nm]);
  if (mv) {
    const pre0 = ord(r, 2);
    C.moveBlock(r, mv.n, 2, 1);
    const pre = C.chainOrder(r).filter((x) => x.group === 2);
    ok(pre[1].nm === mv.nm, `${mv.nm} entra en 2.ª posición de ANTES`);
    ok(!ord(r, 5).split(",").includes(mv.nm), "ya no está en DESPUÉS");
    const slotsPre = pre.map((x) => x.slot); ok(new Set(slotsPre).size === slotsPre.length, "sin slots repetidos");
    C.moveBlock(r, mv.n, 5, post.findIndex((x) => x.n === mv.n));
    ok(Buffer.compare(Buffer.from(r), Buffer.from(orig)) === 0, "ida y vuelta al otro lado = idéntico byte a byte");
  }
  // junto al amp: meter el bloque entre amp y cab (grupo 3), luego mandarlo a su sitio de fábrica = idéntico
  if (mv) {
    C.moveBlock(r, mv.n, 3, 1);
    const g3 = C.chainOrder(r).filter((x) => x.group === 3).map((x) => x.nm);
    ok(g3.join() === ["amp", mv.nm, "cab", "eq"].join(), `${mv.nm} entre amp y cab (${g3})`);
    const sl = C.chainOrder(r).filter((x) => x.group === 3).map((x) => x.slot); ok(new Set(sl).size === sl.length, "grupo 3 sin slots repetidos");
    C.moveBlock(r, mv.n, 3, 0); ok(C.chainOrder(r).filter((x) => x.group === 3)[0].nm === mv.nm, "también puede ir antes del amp dentro del grupo 3");
    C.moveCanon(r, mv.n, 5);
    ok(Buffer.compare(Buffer.from(r), Buffer.from(orig)) === 0, "volver desde el grupo 3 a su sitio de fábrica = idéntico byte a byte");
  }
  // un bloque sin POS no cruza
  const fijo = C.chainOrder(r).find((x) => x.group === 2 && !C.POS[x.nm]);
  let err = false; try { C.moveBlock(r, fijo.n, 5, 0); } catch (e) { err = true; }
  ok(err, "un bloque sin posición alterna (" + fijo.nm + ") no cruza el amp");
  if (n >= 40) break;
}
ok(n > 0, "se probó al menos un tone");
console.log(bad ? "HAY FALLAS" : `MOVER BLOQUES OK (${n} tones)`); process.exit(bad ? 1 : 0);
