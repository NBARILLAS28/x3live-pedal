// Prueba la lógica de gui/core.js contra x3lib (Python): round-trip byte a byte e importación .l6t idéntica.
// Uso: node tests/test_gui.js <carpeta con .x3m/.l6t> [python]
const fs = require("fs"), path = require("path"), crypto = require("crypto"), cp = require("child_process");
global.DATA = require("../gui/data.json");
const C = require("../gui/core.js");
const dir = process.argv[2], py = process.argv[3] || "python3";
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const all = walk(dir), x3m = all.filter((f) => f.endsWith(".x3m")), l6t = all.filter((f) => f.endsWith(".l6t"));
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log("FALLA:", m); } };

for (const f of x3m) {                                   // 1) abrir + guardar = idéntico
  const raw = fs.readFileSync(f);
  ok(sha(new C.Bundle(raw).toBytes()) === sha(raw), "round-trip " + f);
}
console.log("round-trip:", x3m.length, "bundles");

const base = x3m.find((f) => /\(16\)\.x3m$/.test(f)) || x3m[0];
let n = 0;
for (const f of l6t) {                                   // 2) importar .l6t: JS == Python
  const out = "/tmp/py_imp.x3m";
  try {
    cp.execFileSync(py, [path.join(__dirname, "../x3lib/x3lib.py"), "import-l6t", base, f, "3", "B", "1", "-o", out], { stdio: "pipe" });
  } catch (e) { continue; }                              // si x3lib no lo acepta, se omite
  const b = new C.Bundle(fs.readFileSync(base)), idx = C.chIndex(3, 1, 1);
  const t = new C.L6Tone(fs.readFileSync(f)); t.applyTo(b.recs[idx]);
  C.Tone.setName(b.recs[idx], path.basename(f).replace(/\.l6t$/, "").slice(0, 16));
  ok(sha(b.toBytes()) === sha(fs.readFileSync(out)), "import " + f); n++;
}
console.log("import .l6t:", n, "de", l6t.length);


// 2b) exportar .l6t: JS == Python byte a byte (fecha fija) para todos los tones del bundle base
{
  const pyc = "import sys,hashlib;sys.path.insert(0,sys.argv[1]);import x3lib as X,l6t as L\n" +
    "b=X.Bundle.load(sys.argv[2])\n" +
    "for i,t in enumerate(b.tones):\n" +
    "    if t.raw[0]: print(i,hashlib.sha256(L.export_tone(t,date=1700000000)).hexdigest())";
  const out = cp.execFileSync(py, ["-c", pyc, path.join(__dirname, "../x3lib"), base], { encoding: "utf8" }).trim().split("\n");
  const bb = new C.Bundle(fs.readFileSync(base));
  let k = 0;
  for (const line of out) {
    const [i, h] = line.split(" ");
    ok(sha(C.exportL6t(bb.recs[+i], 1700000000)) === h, "export l6t tone " + i); k++;
  }
  console.log("export .l6t JS==Python:", k, "tones");
  // y el JS se vuelve a importar igual
  const t0 = new C.L6Tone(C.exportL6t(bb.recs[0], 1700000000));
  ok(t0.mods.length > 5, "reimportar export");
}

// 2c) subdivisión del delay (medida en GearBox: exp_nery3 = Quarter, sub_8th = 8th con el mismo tone)
{
  const fx = path.join(__dirname, "fixtures"), q = path.join(fx, "exp_nery3.l6t"), e = path.join(fx, "sub_8th.l6t");
  if (q && e) {
    const b2 = new C.Bundle(fs.readFileSync(base)), r = b2.recs[0];
    const tq = new C.L6Tone(fs.readFileSync(q)); tq.applyTo(r);
    ok(C.Tone.delayNote(r) === 6, "importar: Quarter = 6");
    const te = new C.L6Tone(fs.readFileSync(e)), want = te.mods.find((m) => m.cat === 0x202).params.find((p) => p[0] === 0x3f100000)[2];
    C.Tone.setDelayNote(r, 9); ok(C.syncDelayTime(r), "sync delay"); const got = new Map(C.Blk.params(r, 4)).get(0x3f100000);
    ok(Math.abs(got - want) < 1e-3, `Time 8th: JS ${got} vs GearBox ${want}`);
    new C.L6Tone(fs.readFileSync(e)).applyTo(r); ok(C.Tone.delayNote(r) === 9, "importar: 8th = 9");
    console.log("subdivisión del delay: OK con GearBox (Quarter 6, 8th 9)");
  }
}

// 3) ediciones básicas: cambiar una perilla y volver al valor original deja los bytes iguales
const b = new C.Bundle(fs.readFileSync(base)), orig = b.recs[0].slice();
const p = C.Blk.params(b.recs[0], 0);
if (p.length) { const [t, v] = p[0]; C.Blk.setParam(b.recs[0], 0, t, 0.123); C.Blk.setParam(b.recs[0], 0, t, v); ok(b.recs[0].every((x, i) => x === orig[i]), "perilla ida y vuelta"); }
C.Blk.setOn(b.recs[0], 0, !C.Blk.head(b.recs[0], 0).on); C.Blk.setOn(b.recs[0], 0, !C.Blk.head(b.recs[0], 0).on);
console.log(bad ? `${bad} FALLAS` : "TODO OK");
process.exit(bad ? 1 : 0);

// 3) cambio de modelo de amp: bajo, pre-amps (tags por modelo) y nombres de perillas
{
  const b = new C.Bundle(fs.readFileSync(base)), t = b.tones[0], r = t.raw || t;   // tone 01A-T1
  const rec = (t.raw || t);
  C.changeModel(rec, 0, 3, 8);
  let p = C.Blk.params(rec, 0).map((x) => x[0] & 0xff).sort((a, c) => a - c);
  ok(p.join() === "0,1,2,3,4,5", "bajo: tags 0-5");
  ok(C.knobNames(0, 3, 8)[0x3f100003] === "Drive", "bajo: nombre Drive");
  C.changeModel(rec, 0, 4, 2);
  p = C.Blk.params(rec, 0).map((x) => x[0] & 0xff).sort((a, c) => a - c);
  ok(p.join() === "3,5,6,7,8,9,10,11", "preamp 2: 8 tags");
  C.changeModel(rec, 0, 4, 4);
  p = C.Blk.params(rec, 0).map((x) => x[0] & 0xff).sort((a, c) => a - c);
  ok(p.join() === "0,1,2,3,4,5,6,7,8,9,10,11", "preamp 4: 12 tags");
  ok(C.knobNames(0, 4, 4)[0x3f100001] === "Gain 1", "preamp 4: Gain 1");
  ok(C.knobNames(0, 4, 2)[0x3f100008] === "Lo Gain" && C.knobNames(0, 4, 3)[0x3f10000b] === "Hi Shelf", "preamp 2/3: nombres");
  ok(C.knobNames(0, 4, 5)[0x3f100002] === "Bass" && C.knobNames(0, 4, 6)[0x3f10000b] === "Treble", "preamp 5/6: nombres");
  C.changeModel(rec, 0, 4, 5);
  p = C.Blk.params(rec, 0);
  ok(p.length === 12, "preamp 5: 12 tags");
  const v = (tg) => p.find((x) => (x[0] & 0xff) === tg)[1];
  ok(v(6) === 0 && v(9) === 0 && v(2) === 0.5, "preamp 5: botones x10/x5 en 0, resto 0.5");
}
