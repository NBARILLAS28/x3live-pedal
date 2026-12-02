// core.js — lógica sin DOM: .x3m y .l6t (port de x3lib.py / l6t.py). Todo lo no modificado se conserva byte a byte.
const HDR = 16, REC = 2048, NREC = 256, BLK0 = 228, BLKSZ = 140, MAXPAIRS = 16, SIZE = HDR + NREC * REC;
const CHN = "ABCD";
const TAG0 = 0x3f100000;
const CAT = { AMP_GTR: 2, AMP_BASS: 3, PREAMP: 4, CAB_GTR: 258, CAB_BASS: 259, MISC: 523 };
// cat -> bloques cuyos modelos viven en esa categoría (para los menús de modelo)
const BLOCK_CATS = { stomp: [512, 517, 522], mod: [515], delay: [514], reverb: [516], wah: [518], vol: [519], eq: [524] };
const MISC_ID = { gate: 0, comp: 1, fxloop: 10 };
// posición en la cadena: [grupo, slot]. Grupo 2 = antes del amp, 3 = amp/cab/EQ, 5 = después.
const POS = {
  mod: { pre: [2, 4], post: [5, 3] }, delay: { pre: [2, 5], post: [5, 4] }, reverb: { pre: [2, 6], post: [5, 5] },
  vol: { pre: [2, 1], post: [5, 2] }, fxloop: { pre: [2, 12], post: [5, 9] },
};

const rdv = (rec) => new DataView(rec.buffer, rec.byteOffset, rec.byteLength);
const chIndex = (bank, c, tone) => ((bank - 1) * 4 + c) * 2 + (tone - 1);
const chLabel = (ch) => String(Math.floor(ch / 4) + 1).padStart(2, "0") + CHN[ch % 4];

// ---- Bundle -------------------------------------------------------------------------------------
class Bundle {
  constructor(buf) {
    const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    if (u.length !== SIZE || String.fromCharCode(u[0], u[1], u[2], u[3]) !== "X3MM")
      throw new Error("No es un .x3m válido (tamaño o cabecera incorrectos).");
    this.header = u.slice(0, HDR);
    this.recs = [];
    for (let i = 0; i < NREC; i++) this.recs.push(u.slice(HDR + i * REC, HDR + (i + 1) * REC));
  }
  toBytes() {
    const out = new Uint8Array(SIZE);
    out.set(this.header, 0);
    this.recs.forEach((r, i) => out.set(r, HDR + i * REC));
    return out;
  }
}

// ---- Campos del tone ----------------------------------------------------------------------------
const Tone = {
  name(rec) { let s = ""; for (let i = 0; i < 16 && rec[i]; i++) s += String.fromCharCode(rec[i]); return s; },
  setName(rec, s) { for (let i = 0; i < 16; i++) { const c = s.charCodeAt(i); rec[i] = i < s.length ? (c < 256 ? c : 63) : 0; } },
  isEmpty(rec) { return rec.every((b) => b === 0); },
  dual(rec) { return !!rec[85]; }, setDual(rec, v) { rec[85] = v ? 1 : 0; },
  pedal(rec) { return rec[54]; }, setPedal(rec, v) { rec[54] = v; },
  fs(rec) { return rec[87]; }, setFs(rec, v) { rec[87] = v; },
  tempo(rec) { return rdv(rec).getFloat32(56, true); }, setTempo(rec, v) { rdv(rec).setFloat32(56, v, true); },
  delayNote(rec) { return rec[81]; }, setDelayNote(rec, v) { rec[81] = v; },
};
// Subdivisión del delay (byte 81; medido en GearBox 3.72): índice -> [nombre, pulsos]. 0 = Off (Time en ms).
const DELAY_NOTES = [["Off", 0], ["Whole", 4], ["Half (dot)", 3], ["Half", 2], ["Half (3)", 4 / 3], ["Quarter (dot)", 1.5], ["Quarter", 1],
  ["Quarter (3)", 2 / 3], ["8th (dot)", 0.75], ["8th", 0.5], ["8th (3)", 1 / 3], ["16th (dot)", 0.375], ["16th", 0.25], ["16th (3)", 1 / 6]];
// Con una nota, GearBox fija Time = 60000/BPM x pulsos (20-2000 ms). Devuelve true si cambió el Time.
function syncDelayTime(rec) {
  const n = rec[81], d = DATA.blocks.indexOf("delay"), h = Blk.head(rec, d);
  if (!(n >= 1 && n < DELAY_NOTES.length) || h.cat !== 514 || !Blk.params(rec, d).some((p) => p[0] === TAG0)) return false;
  const ms = Math.min(2000, Math.max(20, 60000 / Tone.tempo(rec) * DELAY_NOTES[n][1]));
  Blk.setParam(rec, d, TAG0, Math.fround((ms - 20) / 1980)); return true;
}

// ---- Bloques ------------------------------------------------------------------------------------
const Blk = {
  base: (n) => BLK0 + BLKSZ * n,
  head(rec, n) {
    const b = Blk.base(n), v = rdv(rec);
    return { id: v.getUint16(b, true), cat: v.getUint16(b + 2, true), slot: v.getUint16(b + 4, true),
             group: v.getUint16(b + 6, true), on: !!rec[b + 8] };
  },
  setIdCat(rec, n, cat, id) { const b = Blk.base(n), v = rdv(rec); v.setUint16(b, id, true); v.setUint16(b + 2, cat, true); },
  setOn(rec, n, on) { rec[Blk.base(n) + 8] = on ? 1 : 0; },
  setPos(rec, n, group, slot) { const b = Blk.base(n), v = rdv(rec); v.setUint16(b + 4, slot, true); v.setUint16(b + 6, group, true); },
  params(rec, n) {            // [[tag, valor], ...] en el orden almacenado
    const v = rdv(rec), out = []; let o = Blk.base(n) + 12;
    for (let i = 0; i < MAXPAIRS; i++, o += 8) {
      const t = v.getUint32(o, true); if (t === 0) break;
      out.push([t, v.getFloat32(o + 4, true)]);
    }
    return out;
  },
  setParams(rec, n, pairs) {
    if (pairs.length > MAXPAIRS - 1) throw new Error("demasiados parámetros");
    const b = Blk.base(n), v = rdv(rec); let o = b + 12;
    for (const [t, f] of pairs) { v.setUint32(o, t, true); v.setFloat32(o + 4, f, true); o += 8; }
    rec.fill(0, o, b + BLKSZ);
    rec[b + 11] = pairs.length;
  },
  setParam(rec, n, tag, val) {
    const p = Blk.params(rec, n); const hit = p.find((x) => x[0] === tag);
    if (hit) hit[1] = val; else p.push([tag, val]);
    Blk.setParams(rec, n, p);
  },
};

// ---- Nombres y modelos --------------------------------------------------------------------------
const effKey = (cat, id) => cat + "," + id;
function modelName(n, cat, id) {
  if (n === 0) {
    if (cat === 2 && id === 0) return "No Amp";
    const t = { 2: DATA.ampsGtr, 3: DATA.ampsBass, 4: DATA.preamps }[cat] || {};
    return t[id] || `amp cat${cat} id${id}`;
  }
  if (n === 1) {
    const t = { 258: DATA.cabsGtr, 259: DATA.cabsBass }[cat] || {};
    return t[id] || (id === 0 ? "No Cabinet" : `cab cat${cat} id${id}`);
  }
  const e = DATA.effects[effKey(cat, id)];
  return e ? e[0] : `cat${cat} id${id}`;
}
function knobNames(n, cat, id) {          // { tag: nombre }
  if (n === 0 && cat === 4) return id === 1 || id === 4 ? DATA.knobPre : DATA.knobPreOther[id] || {};
  if (n === 0) return { 2: DATA.knobGtr, 3: DATA.knobBass }[cat] || {};
  if (n > 1) { const e = DATA.effects[effKey(cat, id)]; return e ? e[1] : {}; }
  return {};
}
function modelOptions(n) {                // [{group, label, cat, id}]
  const name = DATA.blocks[n], out = [];
  const add = (group, cat, tbl) => Object.keys(tbl).map(Number).sort((a, b) => a - b)
    .forEach((id) => out.push({ group, label: tbl[id], cat, id }));
  if (name === "amp") {
    out.push({ group: "Guitarra", label: "No Amp", cat: 2, id: 0 });
    add("Guitarra", 2, DATA.ampsGtr); add("Bajo", 3, DATA.ampsBass); add("Pre-amps", 4, DATA.preamps);
  } else if (name === "cab") {
    out.push({ group: "Guitarra", label: "No Cabinet", cat: 258, id: 0 });
    add("Guitarra", 258, DATA.cabsGtr); add("Bajo", 259, DATA.cabsBass);
  } else if (name in MISC_ID) {
    out.push({ group: "", label: modelName(n, CAT.MISC, MISC_ID[name]), cat: CAT.MISC, id: MISC_ID[name] });
  } else {
    const gl = { 512: "Compresores", 517: "Distorsiones", 522: "Octava / Synth / Wah-FX" };
    for (const cat of BLOCK_CATS[name]) {
      Object.entries(DATA.effects).filter(([k]) => +k.split(",")[0] === cat)
        .sort((a, b) => +a[0].split(",")[1] - +b[0].split(",")[1])
        .forEach(([k, e]) => out.push({ group: gl[cat] || "", label: e[0], cat, id: +k.split(",")[1] }));
    }
  }
  return out;
}
// orden de perillas: Mix al final, el resto por tag (igual que x3lib)
const knobOrder = (a, b) => (((a >>> 16) === 0x3f01) - ((b >>> 16) === 0x3f01)) || a - b;
// cambia el modelo de un bloque conservando los valores de las perillas que coinciden por tag
function changeModel(rec, n, cat, id) {
  const old = new Map(Blk.params(rec, n));
  Blk.setIdCat(rec, n, cat, id);
  if (n === 1) return;                                  // la cabina no tiene perillas conocidas
  let names = knobNames(n, cat, id);
  let tags = Object.keys(names).map(Number).filter((t) => !String(names[t]).endsWith("?"));
  if (n === 0 && cat === 4 && DATA.preTags[id]) tags = DATA.preTags[id].slice();
  else if (n === 0 && ![2, 3].includes(cat)) tags = old.size ? [...old.keys()] : [0, 1, 2, 3, 4, 5].map((k) => TAG0 + k);
  tags.sort(knobOrder);
  const dflt = (t) => (names[t] === "Max Vol" ? 1.0 : /^Shape|x10$|x5$/.test(names[t] || "") ? 0.0 : 0.5);
  Blk.setParams(rec, n, tags.map((t) => [t, old.has(t) ? old.get(t) : dflt(t)]));
}
function chainOrder(rec) {                // bloques ordenados (grupo, slot) para dibujar la cadena
  const rank = { 2: 0, 3: 1, 5: 2 };
  return DATA.blocks.map((nm, n) => ({ n, nm, ...Blk.head(rec, n) }))
    .sort((a, b) => ((rank[a.group] ?? 9) - (rank[b.group] ?? 9)) || a.slot - b.slot || a.n - b.n);
}
const f32 = (x) => Math.fround(x);
const delayMs = (v) => 20 + 1980 * v, modHz = (v) => 0.10 + 14.9 * v, eqDb = (v) => -12.8 + 25.4 * v;
function unitText(n, cat, name, v) {      // texto con unidades para perillas medidas en GearBox
  const b = DATA.blocks[n];
  if (b === "delay" && name === "Time") return delayMs(v).toFixed(0) + " ms";
  if (b === "mod" && name === "Speed") return modHz(v).toFixed(2) + " Hz";
  if (b === "eq" && /^Gain/.test(name)) return eqDb(v).toFixed(1) + " dB";
  return (100 * v).toFixed(0) + " %";
}

// ---- EQ general: bloque EQ de cada tone (cat 524, id 2, 4 bandas; medido en GearBox) ---------------
// Banda k: Freq = TAG0+2k, Gain = TAG0+2k+1. Gain: dB = -12.8 + 25.4·v (0 dB = v 0.50394). Freq: rangos medidos (v=0 -> v=1); la curva
// intermedia no es lineal salvo en la banda 1, así que la frecuencia se maneja como posición 0-100 %.
const EQ_CAT = 524, EQ_ID = 2, EQ_DB_MIN = -12.8, EQ_DB_MAX = 12.6, EQ_FLAT = 12.8 / 25.4;
const EQ_BANDS = [["Banda 1", "50 – 690 Hz"], ["Banda 2", "50 Hz – 6 kHz"], ["Banda 3", "100 Hz – 11.3 kHz"], ["Banda 4", "500 Hz – 9.3 kHz"]];
const EQ_DEF_FREQ = [0.079, 0.22, 0.283, 0.512];          // posiciones que traen tus tones
const eqFreqTag = (k) => TAG0 + 2 * k, eqGainTag = (k) => TAG0 + 2 * k + 1;
const dbToEq = (db) => f32(Math.min(1, Math.max(0, (db + 12.8) / 25.4)));
// Registros afectados: "tone" (el actual), "canal" (Tone 1 + 2), "banco" (4 canales) o "todos". Solo tones con contenido.
function eqTargets(recs, cur, kind) {
  const ch = cur >> 1, b0 = (ch >> 2) << 2, out = [];
  const add = (i) => { if (!Tone.isEmpty(recs[i])) out.push(i); };
  if (kind === "tone") add(cur);
  else if (kind === "canal") { add(ch * 2); add(ch * 2 + 1); }
  else if (kind === "banco") { for (let c = b0; c < b0 + 4; c++) { add(c * 2); add(c * 2 + 1); } }
  else for (let i = 0; i < recs.length; i++) add(i);
  return out;
}
// opt = { mode: "set" | "add", bands: [{ db, freq } x4] (null/undefined = no tocar), power: "on" | "off" | null }
//   set: fija la ganancia (dB) y/o la posición de frecuencia (0-1). add: suma dB a lo que ya tiene el tone y conserva sus frecuencias.
// Devuelve { changed, clipped }; si no hay nada que cambiar no escribe ni un byte.
function applyGeneralEq(rec, opt) {
  const n = DATA.blocks.indexOf("eq"), rep = { changed: false, clipped: 0 };
  const bands = opt.bands || [], touches = bands.some((b) => b && ((b.db != null && (opt.mode !== "add" || b.db !== 0)) || (opt.mode !== "add" && b.freq != null)));
  const before = new Uint8Array(rec.subarray(Blk.base(n), Blk.base(n) + BLKSZ));   // copia real (Buffer.slice de Node es una vista)
  if (touches) {
    const h = Blk.head(rec, n);
    if (h.cat !== EQ_CAT || h.id !== EQ_ID) {            // bloque vacío o de otro modelo: se deja como 4-Band EQ plano
      Blk.setIdCat(rec, n, EQ_CAT, EQ_ID); Blk.setPos(rec, n, 3, 4);
      Blk.setParams(rec, n, [0, 1, 2, 3].flatMap((k) => [[eqFreqTag(k), f32(EQ_DEF_FREQ[k])], [eqGainTag(k), f32(EQ_FLAT)]]));
    }
    const cur = new Map(Blk.params(rec, n)), val = (t, d) => (cur.has(t) ? cur.get(t) : d);
    bands.slice(0, 4).forEach((b, k) => {
      if (!b) return;
      if (b.db != null) {
        const t = eqGainTag(k), v0 = val(t, EQ_FLAT);
        let v;
        if (opt.mode === "add") {
          if (!b.db) return;
          const raw = v0 + b.db / 25.4; v = f32(Math.min(1, Math.max(0, raw))); if (raw < 0 || raw > 1) rep.clipped++;
        } else { const raw = (b.db + 12.8) / 25.4; v = dbToEq(b.db); if (raw < 0 || raw > 1) rep.clipped++; }
        if (Math.abs(v - v0) > 1e-7 || !cur.has(t)) Blk.setParam(rec, n, t, v);
      }
      if (opt.mode !== "add" && b.freq != null) {
        const t = eqFreqTag(k), v = f32(Math.min(1, Math.max(0, b.freq)));
        if (Math.abs(v - val(t, -1)) > 1e-7) Blk.setParam(rec, n, t, v);
      }
    });
  }
  if (opt.power === "on" || opt.power === "off") Blk.setOn(rec, n, opt.power === "on");
  rep.changed = !same8(before, rec.subarray(Blk.base(n), Blk.base(n) + BLKSZ));
  return rep;
}
function same8(a, b) { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; }

// ---- .l6t ---------------------------------------------------------------------------------------
const L6_TEMPO = 0x3f200001;
const L6_CATBLOCK = { 2: "amp", 3: "amp", 4: "amp", 0x102: "cab", 0x103: "cab", 0x200: "stomp", 0x205: "stomp", 0x20a: "stomp",
                      0x203: "mod", 0x202: "delay", 0x204: "reverb", 0x206: "wah", 0x207: "vol", 0x20c: "eq" };
class L6Tone {
  constructor(buf) {
    const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    this.b = u; this.v = new DataView(u.buffer, u.byteOffset, u.byteLength);
    const tag = (o) => String.fromCharCode(u[o], u[o + 1], u[o + 2], u[o + 3]);
    this.tag = tag;
    if (tag(0) !== "FORM" || tag(8) !== "L6PA") throw new Error("No es un .l6t (FORM/L6PA).");
    this.tempo = null; this.modules = []; this.date = ""; this.ampName = "";
    this._walk(12, 8 + this.v.getUint32(4), null);
  }
  _utf16(o, n) { let s = ""; for (let i = 0; i + 1 < n; i += 2) s += String.fromCharCode(this.v.getUint16(o + i)); return s.replace(/\0+$/, ""); }
  _walk(o, end, cur) {
    const { v, tag } = this;
    while (o + 8 <= end) {
      const t = tag(o), n = v.getUint32(o + 4), body = o + 8;
      if (t === "FORM" || t === "LIST") {
        const isModl = tag(o + 8) === "MODL";
        if (isModl) cur = { minf: null, parms: [] };
        this._walk(o + 12, o + 8 + n, cur);
        if (isModl) { this._close(cur); cur = null; }
      } else if (t === "MINF" && cur && n >= 12) {
        cur.minf = [0, 1, 2, 3, 4, 5].map((i) => v.getUint16(body + 2 * i));
      } else if (t === "PARM" && cur && n === 12) {
        const tg = v.getUint32(body), fl = v.getUint32(body + 4);
        cur.parms.push([tg, fl, fl === 1 ? v.getFloat32(body + 8) : v.getUint32(body + 8)]);
      } else if (t === "IDAT") this.date = this._utf16(body, n);
      else if (t === "IAMP") this.ampName = this._utf16(body, n);
      o += 8 + n + (n & 1);
    }
  }
  _close(cur) {
    const m = cur.minf; if (!m) return;
    if (!this.modules.length && this.tempo === null && m[0] === 0x3e70) {
      for (const [t, , val] of cur.parms) if (t === L6_TEMPO) this.tempo = val;
      this.modules.push(null); return;
    }
    this.modules.push({ cat: m[0], id: m[1], group: m[2], slot: m[3], c: m[4], on: !!m[5], params: cur.parms });
  }
  get mods() { return this.modules.filter((m) => m); }
  static blockOf(m) {
    if (m.cat === 0x20b) return { 0: "gate", 1: "comp", 10: "fxloop" }[m.id];
    return L6_CATBLOCK[m.cat];
  }
  static allowed(m) {
    if (m.cat === 2) return new Set(Object.keys(DATA.knobGtr).map(Number));
    if (m.cat === 3 || m.cat === 4) return new Set([...Array(12).keys()].map((k) => TAG0 + k));
    if (m.cat === 0x102 || m.cat === 0x103) return new Set();
    const e = DATA.effects[effKey(m.cat === 0x20b ? 523 : m.cat, m.cat === 0x207 ? 0 : m.id)];
    return new Set(e ? Object.keys(e[1]).map(Number) : []);
  }
  // Escribe el .l6t sobre un registro de tone (Uint8Array de 2048 bytes). Devuelve el informe de lo no mapeado.
  applyTo(rec) {
    const rep = { unmapped: [], intParams: [], dropped: [], filled: [], absentOff: [] };
    const seen = new Set();
    for (const m of this.mods) {
      const blk = L6Tone.blockOf(m);
      if (!blk || seen.has(blk)) { rep.unmapped.push(`cat 0x${m.cat.toString(16)} id ${m.id} grupo ${m.group} slot ${m.slot}`); continue; }
      seen.add(blk);
      const n = DATA.blocks.indexOf(blk), cat = m.cat !== 0x20b ? m.cat : 523, mid = m.cat === 0x207 ? 0 : m.id;  // GearBox nuevo: Volume Pedal id 3; el .x3m usa 0
      Blk.setIdCat(rec, n, cat, mid); Blk.setOn(rec, n, m.on); Blk.setPos(rec, n, m.group, m.slot);
      const allowed = L6Tone.allowed(m), fl = new Map();
      for (const [t, f, val] of m.params) {
        if (f !== 1 && m.cat === 0x202 && t === 0x3f200000 && val < DELAY_NOTES.length) rec[81] = val;      // subdivisión del delay
        else if (f !== 1) rep.intParams.push(`${blk} 0x${t.toString(16)}=${val}`);
        else if (allowed.has(t)) fl.set(t, f32(val));
        else rep.dropped.push(`${blk} 0x${t.toString(16)}=${val.toFixed(3)}`);
      }
      const e = DATA.effects[effKey(cat, mid)];
      if (e) for (const [t, nm] of Object.entries(e[1])) {
        const tn = +t;
        if (!fl.has(tn) && !nm.endsWith("?")) { fl.set(tn, nm === "Max Vol" ? 1.0 : 0.5); rep.filled.push(`${blk} ${nm}`); }
      }
      Blk.setParams(rec, n, [...fl.entries()]);
    }
    for (const nm of DATA.blocks) if (!seen.has(nm) && nm !== "fxloop") { Blk.setOn(rec, DATA.blocks.indexOf(nm), false); rep.absentOff.push(nm); }
    if (this.tempo) Tone.setTempo(rec, this.tempo);
    return rep;
  }
}


// ---- Exportar un tone .x3m -> .l6t (port de l6t.export_tone; mismos bytes) -----------------------
const L6_EXTRA_INT = { 512: [0x3f100003, 0x3f100004, 0x3f100005], 522: [0x3f100003, 0x3f100004, 0x3f100005], 514: [0x3f200000], 515: [0x3f200000] };
const L6_PINF = "00000002000c00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001150000";
function l6Concat(parts) {
  let n = 0; for (const p of parts) n += p.length;
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
const l6Ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const l6U32 = (x) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, x >>> 0); return b; };
function l6Chunk(tag, body) { return l6Concat([l6Ascii(tag), l6U32(body.length), body, body.length & 1 ? new Uint8Array(1) : new Uint8Array(0)]); }
function l6List(kind, children) { const body = l6Concat([l6Ascii(kind), ...children]); return l6Concat([l6Ascii("LIST"), l6U32(body.length), body]); }
function l6Modl(cat, id, group, slot, on, params) {
  const mi = new Uint8Array(12), dv = new DataView(mi.buffer);
  [cat, id, group, slot, 0, on ? 1 : 0].forEach((x, i) => dv.setUint16(2 * i, x));
  const ch = [l6Chunk("MINF", mi)];
  for (const [t, fl, val] of params) {
    const b = new Uint8Array(12), d = new DataView(b.buffer);
    d.setUint32(0, t >>> 0); d.setUint32(4, fl);
    if (fl === 1) d.setFloat32(8, val); else d.setUint32(8, val >>> 0);
    ch.push(l6Chunk("PARM", b));
  }
  return l6List("MODL", ch);
}
function l6ToneParms(rec) {
  const v = rdv(rec), fl = (o) => v.getFloat32(o, true), z = (x) => (Math.abs(x) < 1e-6 ? 0.0 : x), u = (o) => rec[o];
  return [[0x3f200001, 1, fl(56)], [0x3f200006, 0, 0], [0x3f200016, 0, 0], [0x3f200017, 1, fl(100)], [0x3f200018, 0, 0],
    [0x3f20001e, 0, u(85)], [0x3f20001f, 1, z(fl(60))], [0x3f200020, 0, u(87)], [0x3f200021, 0, 6], [0x3f200022, 0, u(86)],
    [0x3f200023, 0, 0x3f010001], [0x3f200024, 0, u(54)], [0x3f200025, 1, fl(96)], [0x3f200026, 1, 0.0], [0x3f200027, 0, 0]];
}
function exportL6t(rec, date) {
  const v = rdv(rec), mods = [], blocks = DATA.blocks;
  blocks.forEach((nm, n) => {
    const h = Blk.head(rec, n);
    if (nm === "fxloop" && !(h.cat === CAT.MISC && h.id === 10)) return;
    if (h.cat === 0 && h.id === 0 && nm !== "amp") return;
    let ps = [...new Map(Blk.params(rec, n)).entries()].map(([t, f]) => [t, 1, f]);   // Map = dict de Python (tag repetido: queda el último valor)
    const have = new Set(ps.map((p) => p[0]));
    for (const t of L6_EXTRA_INT[h.cat] || []) if (!have.has(t)) ps.push([t, 0, 0]);
    if ((h.cat === 258 || h.cat === 259) && !ps.length) ps = [[0x3f000000, 0, rec[82]]];
    if (h.cat === 514) ps = ps.map(([t, f, val]) => [t, f, t === 0x3f200000 ? rec[81] : val]);
    const mid = h.cat === 519 ? 3 : h.id;
    mods.push([h.group, h.slot, n, l6Modl(h.cat, mid, h.group, h.slot, h.on, ps)]);
    if (nm === "cab") mods.push([3, 3, 99, l6Modl(0x20b, 2, 3, 3, true, [[0x3f100000, 1, v.getFloat32(68, true)]])]);
  });
  [[12, [9, 10], [rec[40], rec[41]]], [13, [11, 12, 13], [rec[43], rec[44], rec[45]]], [14, [14, 15, 16, 17], [rec[46], rec[47], rec[48], 0]]]
    .forEach(([mid, tags, vals], i) => mods.push([2, 13 + i, 98, l6Modl(0x20b, mid, 2, 13 + i, true, tags.map((t, k) => [0x3f200000 + t, 0, vals[k]]))]));
  const rank = { 2: 0, 3: 1, 5: 2 };
  mods.sort((a, b) => ((rank[a[0]] ?? 9) - (rank[b[0]] ?? 9)) || (a[1] - b[1]) || (a[2] - b[2]));
  const amp = Blk.head(rec, blocks.indexOf("amp"));
  const tbl = { 2: DATA.ampsGtr, 3: DATA.ampsBass, 4: DATA.preamps }[amp.cat] || {};
  const u16 = (s) => { const b = new Uint8Array(s.length * 2); for (let i = 0; i < s.length; i++) { b[2 * i] = s.charCodeAt(i) >> 8; b[2 * i + 1] = s.charCodeAt(i) & 255; } return b; };
  const unfo = l6List("UNFO", [l6Chunk("IDAT", u16(String(Math.floor(date ?? Date.now() / 1000)))), l6Chunk("IAMP", u16(tbl[amp.id] || "")),
    l6Chunk("IAPP", u16("GearBox")), l6Chunk("IAPV", u16("3.72"))]);
  const patc = l6List("PATC", [l6Modl(0x3e70, 2, 1, 0, true, l6ToneParms(rec)), ...mods.map((m) => m[3])]);
  const body = l6Concat([l6Ascii("L6PA"), l6Chunk("PINF", Uint8Array.from(L6_PINF.match(/../g), (h) => parseInt(h, 16))), patc, unfo]);
  return l6Concat([l6Ascii("FORM"), l6U32(body.length), body]);
}

if (typeof module !== "undefined") module.exports = { Bundle, Tone, Blk, L6Tone, exportL6t, DELAY_NOTES, syncDelayTime, modelName, knobNames, modelOptions, changeModel,
  chainOrder, unitText, knobOrder, chIndex, chLabel, POS, SIZE, REC, HDR, NREC, applyGeneralEq, eqTargets, dbToEq, EQ_BANDS, EQ_DEF_FREQ, EQ_FLAT, EQ_DB_MIN, EQ_DB_MAX };
