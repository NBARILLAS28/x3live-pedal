// El Comp puede pasar a "antes del amp" (posición EXPERIMENTAL) y volver a su sitio original sin tocar nada más.
global.DATA = require("../gui/data.json");
const C = require("../gui/core.js"), fs = require("fs");
const b = new C.Bundle(new Uint8Array(fs.readFileSync(process.argv[2])));
const r = b.recs.find((x) => !C.Tone.isEmpty(x)), n = DATA.blocks.indexOf("comp");
const antes = r.slice();
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log("FALLA:", m); } };
ok(C.POS.comp && C.POS.comp.exp, "POS.comp definido y marcado experimental");
ok(C.Blk.head(r, n).group === 5, "el Comp empieza después del amp");
C.Blk.setPos(r, n, ...C.POS.comp.pre);
const h = C.Blk.head(r, n); ok(h.group === 2 && h.slot === 7, "el Comp pasa a (2,7)");
ok(C.chainOrder(r).filter((x) => x.group === 2).some((x) => x.nm === "comp"), "aparece en la zona ANTES");
C.Blk.setPos(r, n, ...C.POS.comp.post);
ok(Buffer.compare(Buffer.from(r), Buffer.from(antes)) === 0, "al volver queda byte a byte igual al original");
console.log(bad ? "HAY FALLAS" : "COMP POS OK"); process.exit(bad ? 1 : 0);
