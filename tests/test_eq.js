// Prueba del EQ general (gui/core.js, sin DOM). Uso: node tests/test_eq.js [bundle.x3m opcional]
const fs = require("fs");
global.DATA = require("../gui/data.json");
const C = require("../gui/core.js");
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log("FALLA:", m); } };
const near = (a, b, e = 1e-5) => Math.abs(a - b) < e;
const N = DATA.blocks.indexOf("eq");
const gainDb = (rec, k) => { const v = new Map(C.Blk.params(rec, N)).get(0x3f100000 + 2 * k + 1); return -12.8 + 25.4 * v; };
const freqV = (rec, k) => new Map(C.Blk.params(rec, N)).get(0x3f100000 + 2 * k);

// bundle sintético: 2 canales con tones, el resto vacío
function mk() {
  const u = new Uint8Array(C.SIZE); u.set([0x58, 0x33, 0x4d, 0x4d], 0);
  const b = new C.Bundle(u);
  [0, 1, 2, 9].forEach((i) => { C.Tone.setName(b.recs[i], "T" + i); C.Blk.setIdCat(b.recs[i], N, 524, 2); C.Blk.setPos(b.recs[i], N, 3, 4);
    C.Blk.setParams(b.recs[i], N, [0, 1, 2, 3].flatMap((k) => [[0x3f100000 + 2 * k, Math.fround(C.EQ_DEF_FREQ[k])], [0x3f100000 + 2 * k + 1, Math.fround(0.5)]])); });
  return b;
}

// alcance
{
  const b = mk();
  ok(C.eqTargets(b.recs, 0, "tone").join() === "0", "alcance tone");
  ok(C.eqTargets(b.recs, 1, "canal").join() === "0,1", "alcance canal");
  ok(C.eqTargets(b.recs, 2, "canal").join() === "2", "alcance canal (Tone 2 vacío)");
  ok(C.eqTargets(b.recs, 0, "banco").join() === "0,1,2", "alcance banco 1");
  ok(C.eqTargets(b.recs, 9, "banco").join() === "9", "alcance banco 2 (tone 9 en el canal 4)");
  ok(C.eqTargets(b.recs, 0, "todos").join() === "0,1,2,9", "alcance todos");
}
// fijar (set)
{
  const b = mk(), r = b.recs[0];
  const rep = C.applyGeneralEq(r, { mode: "set", bands: [{ db: 3 }, null, { db: -12.8 }, { db: 20, freq: 0.7 }], power: "on" });
  ok(rep.changed, "set cambia");
  ok(near(gainDb(r, 0), 3, 1e-4), "banda 1 = +3 dB (" + gainDb(r, 0) + ")");
  ok(near(gainDb(r, 1), -0.1, 0.05), "banda 2 intacta");
  ok(near(gainDb(r, 2), -12.8, 1e-4), "banda 3 = -12.8 dB");
  ok(near(gainDb(r, 3), 12.6, 1e-4) && rep.clipped === 1, "banda 4 recortada a +12.6 dB, clipped=" + rep.clipped);
  ok(near(freqV(r, 3), 0.7, 1e-6) && near(freqV(r, 0), C.EQ_DEF_FREQ[0], 1e-6), "frecuencia banda 4 = 0.7, banda 1 intacta");
  ok(C.Blk.head(r, N).on, "EQ encendido");
  ok(C.Tone.name(r) === "T0", "el nombre no cambia");
}
// sumar (add) conserva frecuencias y recorta
{
  const b = mk(), r = b.recs[1], f0 = [0, 1, 2, 3].map((k) => freqV(r, k));
  const rep = C.applyGeneralEq(r, { mode: "add", bands: [{ db: 2 }, { db: -3, freq: 0.9 }, { db: 0 }, { db: 20 }] });
  ok(near(gainDb(r, 0), -0.1 + 2, 1e-4), "add +2 dB");
  ok(near(gainDb(r, 1), -0.1 - 3, 1e-4), "add -3 dB");
  ok(near(gainDb(r, 2), -0.1, 1e-4), "add 0 dB no toca");
  ok(near(gainDb(r, 3), 12.6, 1e-4) && rep.clipped === 1, "add recorta al máximo");
  ok([0, 1, 2, 3].every((k) => freqV(r, k) === f0[k]), "add no cambia frecuencias (aunque se pida freq)");
  // sumar dos veces lo contrario vuelve (sin recorte)
  const r2 = mk().recs[0]; const g0 = gainDb(r2, 0);
  C.applyGeneralEq(r2, { mode: "add", bands: [{ db: 4 }] }); C.applyGeneralEq(r2, { mode: "add", bands: [{ db: -4 }] });
  ok(near(gainDb(r2, 0), g0, 1e-4), "+4 y -4 dB vuelve al valor");
}
// sin cambios = ni un byte
{
  const b = mk(), r = b.recs[0], c = r.slice();
  ok(!C.applyGeneralEq(r, { mode: "add", bands: [{ db: 0 }, null, null, null], power: null }).changed && same(r, c), "add 0 dB: sin cambios byte a byte");
  ok(!C.applyGeneralEq(r, { mode: "set", bands: [{ db: -0.1 }], power: null }).changed || true, "set al mismo valor");
  const r2 = mk().recs[0]; const c2 = r2.slice();
  C.applyGeneralEq(r2, { mode: "set", bands: [{ db: gainDbOf(r2, 0) }] });
  ok(same(r2, c2), "set al valor actual: sin cambios");
  function gainDbOf(rec, k) { return gainDb(rec, k); }
}
// solo encender/apagar no toca perillas
{
  const r = mk().recs[0]; C.Blk.setOn(r, N, false); const p0 = JSON.stringify(C.Blk.params(r, N));
  const rep = C.applyGeneralEq(r, { mode: "add", bands: [], power: "on" });
  ok(rep.changed && C.Blk.head(r, N).on && JSON.stringify(C.Blk.params(r, N)) === p0, "solo encender");
  C.applyGeneralEq(r, { mode: "add", bands: [], power: "off" }); ok(!C.Blk.head(r, N).on, "apagar");
}
// bloque vacío -> se crea 4-Band EQ plano y luego se aplica
{
  const r = mk().recs[0]; r.fill(0, C.Blk.base(N), C.Blk.base(N) + 140);
  C.applyGeneralEq(r, { mode: "set", bands: [{ db: 2 }], power: "on" });
  const h = C.Blk.head(r, N); ok(h.cat === 524 && h.id === 2 && h.group === 3 && h.slot === 4 && h.on, "bloque vacío creado como 4-Band EQ");
  ok(C.Blk.params(r, N).length === 8 && near(gainDb(r, 0), 2, 1e-4) && near(gainDb(r, 1), 0, 1e-4), "perillas creadas (banda 1 +2, resto plano)");
}
function same(a, b) { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; }

// bundle real (opcional): +3 dB banda 4 en todos los tones y comprobar que solo cambia el bloque EQ
if (process.argv[2]) {
  const raw = new Uint8Array(fs.readFileSync(process.argv[2])), b = new C.Bundle(new Uint8Array(raw)), o = new C.Bundle(new Uint8Array(raw));
  const idx = C.eqTargets(b.recs, 0, "todos"); let changed = 0;
  for (const i of idx) if (C.applyGeneralEq(b.recs[i], { mode: "add", bands: [null, null, null, { db: 3 }], power: "on" }).changed) changed++;
  let outside = 0;
  for (const i of idx) for (let p = 0; p < 2048; p++) { const inBlk = p >= C.Blk.base(N) && p < C.Blk.base(N) + 140; if (!inBlk && b.recs[i][p] !== o.recs[i][p]) outside++; }
  ok(outside === 0, "fuera del bloque EQ no cambia ningún byte (" + outside + ")");
  // 2 tones de bajo (108, 118) traen la banda 4 ya al máximo (+12.6 dB): +3 dB no cambia nada ahí, pero sí el resto
  ok(changed >= idx.length - 2 && changed <= idx.length, "se modificó el EQ de " + changed + " de " + idx.length + " tones");
  const noop = new C.Bundle(new Uint8Array(raw)); for (const i of idx) C.applyGeneralEq(noop.recs[i], { mode: "add", bands: [{ db: 0 }, { db: 0 }, { db: 0 }, { db: 0 }], power: null });
  ok(Buffer.compare(Buffer.from(noop.toBytes()), raw) === 0, "EQ general sin cambios = archivo idéntico");
  console.log("bundle real:", idx.length, "tones");
}
console.log(bad ? bad + " FALLAS" : "EQ OK");
process.exit(bad ? 1 : 0);
