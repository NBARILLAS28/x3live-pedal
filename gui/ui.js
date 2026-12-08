// ui.js — interfaz. Usa core.js (sin DOM). No envía nada a la pedalera: solo lee/escribe archivos .x3m locales.
const $ = (id) => document.getElementById(id);
function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === "class") e.className = v; else if (k === "text") e.textContent = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null) e.append(k);
  return e;
}
// ---- Iconos propios (trazos simples, 32x32) y colores por tipo de bloque -------------------------
const BLK = {
  amp: ["#ef4444", "AMP"], cab: ["#f43f5e", "CAB"], stomp: ["#eab308", "STOMP"], wah: ["#84cc16", "WAH"], vol: ["#14b8a6", "VOL"],
  mod: ["#22d3ee", "MOD"], delay: ["#4ade80", "DELAY"], reverb: ["#a78bfa", "REVERB"], gate: ["#94a3b8", "GATE"],
  comp: ["#fb923c", "COMP"], eq: ["#60a5fa", "EQ"], fxloop: ["#f472b6", "FX LOOP"],
};
const ICON = {
  amp: '<rect x="3.5" y="9" width="25" height="14" rx="2.5"/><circle cx="9" cy="16" r="1.7"/><circle cx="14.5" cy="16" r="1.7"/><circle cx="20" cy="16" r="1.7"/><path d="M24.5 13.5v5"/>',
  cab: '<rect x="4" y="4" width="24" height="24" rx="3"/><circle cx="16" cy="16" r="8"/><circle cx="16" cy="16" r="2.6"/>',
  stomp: '<rect x="9" y="3.5" width="14" height="25" rx="3"/><circle cx="16" cy="11" r="3"/><rect x="12" y="18.5" width="8" height="6" rx="1.2"/>',
  wah: '<path d="M5 25.5l22-9v5l-22 8z"/><path d="M9 21l2.5-1"/><path d="M5 14c3-4 7-6 11-6"/>',
  vol: '<path d="M6 27h20L22.5 8h-13z"/><path d="M16 12v10"/><path d="M13 15l3-3 3 3"/>',
  mod: '<path d="M3 16c3-9 7-9 10 0s7 9 10 0 4-6 6-3"/>',
  delay: '<circle cx="12" cy="16" r="6.5"/><path d="M12 12.5V16l2.4 1.6"/><path d="M21.5 9.5a9 9 0 010 13"/><path d="M25.5 6a14 14 0 010 20"/>',
  reverb: '<path d="M16 3.5l11 6v13l-11 6-11-6v-13z"/><path d="M5 9.5l11 6 11-6M16 15.5v13"/>',
  gate: '<path d="M3 21h7V10h6v11h6V10h7"/>',
  comp: '<path d="M6 25V11M12 25V7M18 25v-9M24 25v-6"/><path d="M4 28h24"/>',
  eq: '<path d="M8 5v22M16 5v22M24 5v22"/><rect x="5.5" y="10" width="5" height="4" rx="1" fill="currentColor"/><rect x="13.5" y="18" width="5" height="4" rx="1" fill="currentColor"/><rect x="21.5" y="13" width="5" height="4" rx="1" fill="currentColor"/>',
  fxloop: '<path d="M5 11h19M19 6l5 5-5 5"/><path d="M27 22H8M13 17l-5 5 5 5"/>',
};
function icon(nm, size) {
  const s = el("span", { style: "display:inline-flex;line-height:0" });
  s.innerHTML = `<svg viewBox="0 0 32 32" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[nm]}</svg>`;
  return s;
}
function note(msg) {                       // aviso breve, no bloquea
  let t = document.getElementById("toast");
  if (!t) { t = document.createElement("div"); t.id = "toast"; document.body.append(t); }
  t.textContent = msg; t.classList.add("on"); clearTimeout(note.h); note.h = setTimeout(() => t.classList.remove("on"), 7000);
}
const EXP_MSG = "Orden de la cadena cambiado. Es EXPERIMENTAL: no está confirmado que la pedalera respete un orden distinto del de fábrica. Úsalo en archivos de prueba; no lo envíes a la pedalera todavía.";
const SEG = { 2: ["pre", "ANTES DEL AMP"], 3: ["amp", "AMP · CAB · EQ"], 5: ["post", "DESPUÉS DEL AMP"] };

const LIB = { items: [], tab: "b", q: "", rep: null };
const S = { bundle: null, orig: null, fname: "", note: "", ch: 0, tone: 0, blk: 0, undo: [], q: "", dirty: new Set() };
const cur = () => S.ch * 2 + S.tone;
const rec = () => S.bundle.recs[cur()];
const same = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };

function recalc(i) { if (same(S.bundle.recs[i], S.orig[i])) S.dirty.delete(i); else S.dirty.add(i); }
function pushUndo(idxs) {
  S.undo.push(idxs.map((i) => [i, S.bundle.recs[i].slice()]));
  if (S.undo.length > 300) S.undo.shift();
  $("b-undo").disabled = false;
}
function status() {
  const n = S.dirty.size;
  $("file-info").textContent = S.bundle ? `${S.fname}${S.note ? " (" + S.note + ")" : ""} · ${n ? n + " tone(s) modificado(s)" : "sin cambios"}` : "Sin archivo";
  $("b-undo").disabled = !S.undo.length;
  $("b-revert").disabled = !S.bundle || !S.dirty.has(cur());
  $("b-save").disabled = !S.bundle;
  $("b-l6t").disabled = !S.bundle || Tone.isEmpty(rec());
  $("b-exp").disabled = !S.bundle || Tone.isEmpty(rec());
  $("l-cur").disabled = $("b-exp").disabled;
  const can = !$("b-exp").disabled; if (LIB.tab === "l" && LIB.can !== can) renderLib();
}
function touched(...idxs) {
  idxs.forEach(recalc);
  new Set(idxs.map((i) => i >> 1)).forEach(refreshRow);
  status();
  if (typeof vivoSync === "function" && typeof LV !== "undefined" && LV.wr) vivoSync(idxs);
  else if (typeof LV !== "undefined" && LV.conn && !LV.wr && typeof lvAvisoApagado === "function") lvAvisoApagado();
}

// ---- Biblioteca ---------------------------------------------------------------------------------
function rowContent(ch) {
  const a = S.bundle.recs[ch * 2], b = S.bundle.recs[ch * 2 + 1];
  const dirty = S.dirty.has(ch * 2) || S.dirty.has(ch * 2 + 1);
  return [el("span", { class: "id", text: chLabel(ch) }), el("span", { class: "nm", text: Tone.isEmpty(a) ? "(vacío)" : Tone.name(a) || "(sin nombre)" }),
    Tone.dual(b) && !Tone.isEmpty(b) ? el("span", { class: "t2", text: "+" + Tone.name(b) }) : null,
    el("span", { class: "dot", text: dirty ? "●" : "" })];
}
function refreshRow(ch) { const r = document.querySelector(`.row[data-ch="${ch}"]`); if (r) r.replaceChildren(...rowContent(ch)); }
function renderList() {
  const L = $("list"); L.replaceChildren(); if (!S.bundle) return;
  const q = S.q.trim().toLowerCase();
  for (let ch = 0; ch < 128; ch++) {
    const names = [0, 1].map((t) => Tone.name(S.bundle.recs[ch * 2 + t]).toLowerCase());
    if (q && !names.some((n) => n.includes(q)) && !chLabel(ch).toLowerCase().includes(q)) continue;
    if (!q && ch % 4 === 0) L.append(el("div", { class: "bank", text: "BANCO " + (ch / 4 + 1) }));
    L.append(el("div", { class: "row" + (ch === S.ch ? " sel" : ""), "data-ch": ch, "data-l": ch % 4, onclick: () => selectCh(ch) }, rowContent(ch)));
  }
}
function selectCh(ch, sinPedal) {
  const cambia = ch !== S.ch;
  S.ch = ch; S.tone = 0; S.blk = 0; document.querySelectorAll(".row").forEach((r) => r.classList.toggle("sel", +r.dataset.ch === ch)); renderEdit(); status();
  if (cambia && !sinPedal && typeof LV !== "undefined" && LV.wr && !LV.rd && S.bundle && !Tone.isEmpty(S.bundle.recs[2 * ch])) lvCanal(ch);          // con el envío activo, elegir un canal aquí también lo carga en la pedalera
}
// Elegir un canal en el editor lo selecciona también en la pedalera (el mismo mensaje que manda GearBox al cargar un canal). No escribe memoria: solo cambia el tone en edición.
// La pedalera pasa a tener lo que está guardado en ella en ese canal; las ediciones siguientes se envían respecto al respaldo abierto (como antes).
function lvCanal(ch) { LV.canalPedido = { idx: ch, t: Date.now() }; LV.pedalSel = ch; LV.sinc[ch] = false; LV.shadow[2 * ch] = LV.shadow[2 * ch + 1] = undefined; vivoCola("canal", "/canal", { idx: ch }); }

// ---- Edición ------------------------------------------------------------------------------------
function live(input, fn) {            // un solo punto de deshacer por gesto (tecleo)
  const idx = cur();
  input.addEventListener("input", () => { if (!input._s) { pushUndo([idx]); input._s = 1; } fn(input); touched(idx); });
  input.addEventListener("change", () => { input._s = 0; });
}
function act(fn, rerender = true) {
  const idx = cur(); pushUndo([idx]); fn(rec()); touched(idx); if (rerender) renderEdit();
}
function knobLabel(tag, names) { return names[tag] || (((tag & 0xffff0000) >>> 0) === 0x3f100000 ? "Perilla " + (tag & 0xff) : "0x" + tag.toString(16)); }

// perilla giratoria: arrastrar en vertical (Mayús = fino), rueda, flechas
const A0 = 135, SWEEP = 270;
const pt = (a, r) => [32 + r * Math.cos((a * Math.PI) / 180), 32 + r * Math.sin((a * Math.PI) / 180)];
function arc(v) {
  const e = A0 + SWEEP * v, [x0, y0] = pt(A0, 25), [x1, y1] = pt(e, 25);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A25 25 0 ${SWEEP * v > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}
function knob(label, v0, text, onStart, onChange) {
  let v = Math.min(1, Math.max(0, v0));
  const holder = el("div", { class: "ks" }), val = el("div", { class: "kv" }), wrap = el("div", { class: "kn", tabindex: 0, role: "slider", title: label }, el("div", { class: "kl", text: label }), holder, val);
  holder.innerHTML = `<svg viewBox="0 0 64 64" width="64" height="64" fill="none" stroke-linecap="round"><path class="trk" stroke-width="5" d="${arc(1)}"/><path class="val" stroke-width="5"/><circle class="cap" cx="32" cy="32" r="17" stroke-width="2"/><line class="ptr" stroke-width="3"/></svg>`;
  const pv = holder.querySelector(".val"), pp = holder.querySelector(".ptr");
  const draw = () => {
    pv.setAttribute("d", v > 0.002 ? arc(v) : ""); const [x0, y0] = pt(A0 + SWEEP * v, 6), [x1, y1] = pt(A0 + SWEEP * v, 15);
    pp.setAttribute("x1", x0); pp.setAttribute("y1", y0); pp.setAttribute("x2", x1); pp.setAttribute("y2", y1);
    val.textContent = text(v); wrap.setAttribute("aria-valuenow", Math.round(v * 100));
  };
  let started = false;
  const set = (nv) => { nv = Math.fround(Math.min(1, Math.max(0, nv))); if (nv === v) return; if (!started) { started = true; onStart(); } v = nv; draw(); onChange(v); };
  let y0 = 0, v00 = 0;
  holder.addEventListener("pointerdown", (e) => { holder.setPointerCapture(e.pointerId); y0 = e.clientY; v00 = v; started = false; });
  holder.addEventListener("pointermove", (e) => { if (holder.hasPointerCapture(e.pointerId)) set(v00 + ((y0 - e.clientY) / (e.shiftKey ? 700 : 170))); });
  holder.addEventListener("pointerup", () => { started = false; });
  holder.addEventListener("wheel", (e) => { e.preventDefault(); started = false; set(v - Math.sign(e.deltaY) * (e.shiftKey ? 0.002 : 0.01)); }, { passive: false });
  wrap.addEventListener("keydown", (e) => { const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); started = false; set(v + d * (e.shiftKey ? 0.002 : 0.01)); } });
  draw(); return wrap;
}

function renderEdit() {
  const E = $("edit"); E.replaceChildren();
  if (!S.bundle) {
    E.append(el("div", { class: "empty" }, el("b", { text: "Arrastra aquí un archivo .x3m" }), el("br"),
      "o pulsa «Abrir .x3m». Trabaja solo con archivos de tu computadora:", el("br"),
      "no envía nada a la pedalera ni cambia tu original (guarda una copia nueva).", el("br"),
      "Tus respaldos de GearBox están en Documentos\\Line 6\\Tones\\GearBox."));
    return;
  }
  const r = rec(), t1 = S.bundle.recs[S.ch * 2], t2 = S.bundle.recs[S.ch * 2 + 1];
  // barra del canal
  const nameIn = el("input", { id: "tname", maxlength: 16, value: Tone.name(r), placeholder: "Nombre (16 máx.)", disabled: Tone.isEmpty(r) });
  live(nameIn, (i) => Tone.setName(rec(), i.value));
  const top = el("div", { class: "top" }, el("span", { class: "badge", text: chLabel(S.ch) }), nameIn);
  if (!Tone.isEmpty(r)) {
    const tempo = el("input", { type: "number", min: 40, max: 240, step: 1, value: Math.round(Tone.tempo(r)) });
    live(tempo, (i) => { const v = +i.value; if (v >= 40 && v <= 240) { Tone.setTempo(rec(), v); syncDelayTime(rec()); } });
    tempo.addEventListener("change", () => { if (rec()[81] > 0) renderEdit(); });      // con nota en el delay, el Time depende del BPM
    const fs = el("select", {}, Object.entries(DATA.footswitch).map(([k, v]) => el("option", { value: k, text: v, selected: +k === Tone.fs(r) })));
    fs.onchange = () => act((x) => Tone.setFs(x, +fs.value), false);
    top.append(el("label", { class: "pill" }, "♩ BPM", tempo), el("label", { class: "pill" }, "Footswitch", fs));
  }
  if (!Tone.isEmpty(t1)) {
    const pc = el("select", {}, Object.entries(DATA.pedalControl).map(([k, v]) => el("option", { value: k, text: v, selected: +k === Tone.pedal(t1) })));
    pc.onchange = () => { pushUndo([S.ch * 2]); Tone.setPedal(t1, +pc.value); touched(S.ch * 2); };
    top.append(el("label", { class: "pill" }, "Pedal", pc));
  }
  if (!Tone.isEmpty(t2)) {
    const dt = el("input", { type: "checkbox", checked: Tone.dual(t2) });
    dt.onchange = () => { pushUndo([S.ch * 2 + 1]); Tone.setDual(t2, dt.checked); touched(S.ch * 2 + 1); renderEdit(); };
    top.append(el("label", { class: "pill" }, dt, "Dual Tone"));
  }
  E.append(top, lane(0), lane(1));
  if (!Tone.isEmpty(r)) E.append(blockPanel(r));
  E.append(channelOps());
  if (typeof LVHOOK === "function") LVHOOK();          // vuelve a pintar el estado EN VIVO sobre la cadena
}

const D_ = { drag: null };     // bloque que se está arrastrando
function lane(t) {
  const r = S.bundle.recs[S.ch * 2 + t], sel = S.tone === t;
  const L = el("div", { class: "lane" + (sel ? " sel" : ""), "data-tname": Tone.isEmpty(r) ? "" : Tone.name(r) });
  const sinDual = !Tone.dual(S.bundle.recs[S.ch * 2 + 1]) && !Tone.isEmpty(S.bundle.recs[S.ch * 2 + 1]);       // Dual Tone apagado: en la salida mono solo suena Tone 2
  const head = el("div", { class: "lhead", onclick: () => { if (!sel) { S.tone = t; S.blk = 0; renderEdit(); status(); } } }, el("b", { text: "TONE " + (t + 1) }), el("small", { class: "lside", text: t ? "derecha · mono" : "izquierda" }),
    el("span", { text: Tone.isEmpty(r) ? "vacío" : (Tone.name(r) || "sin nombre") }));
  L.append(head);
  if (Tone.isEmpty(r)) {
    L.classList.add("dim");
    L.append(el("div", { class: "lanenote" }, "Este tone está vacío.", el("button", { text: "Copiar el Tone " + (t ? 1 : 2) + " aquí", disabled: Tone.isEmpty(S.bundle.recs[S.ch * 2 + 1 - t]),
      onclick: () => { const i = S.ch * 2 + t; pushUndo([i]); S.bundle.recs[i].set(S.bundle.recs[S.ch * 2 + 1 - t]); touched(i); renderList(); renderEdit(); } })));
    return L;
  }
  if (sinDual && t === 0) { L.classList.add("dim"); head.querySelector("span").textContent += " · no suena con Dual Tone apagado (la salida mono es Tone 2)"; }
  const chain = el("div", { class: "chain" }, el("div", { class: "io", text: "IN" }), el("div", { class: "wire" }));
  const order = chainOrder(r);
  const groups = [2, 3, 5]; const odd = order.filter((b) => !groups.includes(b.group));
  const mkGroup = (cls, label, list, g) => {
    const grp = el("div", { class: "grp " + cls }, el("div", { class: "glab", text: label }),
      el("div", { class: "tiles" + (list.length ? "" : " empty") }, list.length ? list.map((b) => tile(b, t)) : "suelta aquí"));
    if (g === 2 || g === 3 || g === 5) {          // zona de destino: soltar en el espacio vacío = al final de la zona
      grp.addEventListener("dragover", (e) => { if (canDrop(t, g)) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; grp.classList.add("over"); } });
      grp.addEventListener("dragleave", (e) => { if (!grp.contains(e.relatedTarget)) grp.classList.remove("over"); });
      grp.addEventListener("drop", (e) => {
        grp.classList.remove("over"); if (!canDrop(t, g)) return; e.preventDefault(); e.stopPropagation();
        dropBlock(t, g, Infinity);
      });
    }
    return grp;
  };
  groups.forEach((g, i) => { if (i) chain.append(el("div", { class: "wire" })); chain.append(mkGroup(SEG[g][0], SEG[g][1], order.filter((b) => b.group === g), g)); });
  if (odd.length) { chain.append(el("div", { class: "wire" }), mkGroup("", "OTROS", odd)); }
  chain.append(el("div", { class: "wire" }), el("div", { class: "io", text: "OUT" }));
  L.append(chain);
  return L;
}
// ¿se puede soltar el bloque arrastrado en la zona g (2 = antes, 5 = después) de este tone?
const canDrop = (t, g) => !!D_.drag && D_.drag.t === t && (D_.drag.group === g || !!POS[D_.drag.nm]);   // los de POS pueden ir a cualquier zona (incluida AMP·CAB·EQ)
// mueve el bloque arrastrado a la zona g en la posición idx entre los demás bloques de la zona
function dropBlock(t, g, idx) {
  const { n } = D_.drag; D_.drag = null; S.tone = t; S.blk = n;
  act((x) => moveBlock(x, n, g, idx));
  note(EXP_MSG);
}
function tile(b, t) {
  const [c, lab] = BLK[b.nm], sel = S.tone === t && S.blk === b.n;
  const zona = b.group === 2 || b.group === 3 || b.group === 5, mov = zona && (b.group !== 3 || !!POS[b.nm]), exp = mov && !!(POS[b.nm] && POS[b.nm].exp);
  const w = el("div", { class: "tw" + (sel ? " sel" : "") + (b.on ? "" : " off") + (exp ? " exp" : ""), "data-nm": b.nm, style: `--bc:${c}`, draggable: mov ? "true" : false,
    title: `${lab}: ${modelName(b.n, b.cat, b.id)}` + (mov ? " · arrástralo para cambiar su orden" + (POS[b.nm] ? " o pasarlo al otro lado del amp" : "") + " (EXPERIMENTAL)" : ""),
    onclick: () => { S.tone = t; S.blk = b.n; renderEdit(); status(); } },
    el("div", { class: "tile" }, icon(b.nm, 30), el("span", { class: "led", title: b.on ? "Encendido (clic para apagar)" : "Apagado (clic para encender)",
      onclick: (ev) => { ev.stopPropagation(); S.tone = t; const i = S.ch * 2 + t; pushUndo([i]); Blk.setOn(S.bundle.recs[i], b.n, !b.on); touched(i); renderEdit(); } })),
    el("div", { class: "tcap", text: lab }));
  if (mov) {
    w.addEventListener("dragstart", (e) => { D_.drag = { t, n: b.n, nm: b.nm, group: b.group }; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", b.nm); w.classList.add("dragging"); });
    w.addEventListener("dragend", () => { D_.drag = null; w.classList.remove("dragging"); document.querySelectorAll(".grp.over,.tw.dl,.tw.dr").forEach((g) => g.classList.remove("over", "dl", "dr")); });
  }
  if (zona) {
    // soltar sobre otro bloque: se coloca antes (mitad izquierda) o después (mitad derecha) de él
    const lado = (e) => { const r = w.getBoundingClientRect(); return e.clientX < r.left + r.width / 2 ? "dl" : "dr"; };
    w.addEventListener("dragover", (e) => { if (!canDrop(t, b.group) || D_.drag.n === b.n) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = "move"; w.classList.remove("dl", "dr"); w.classList.add(lado(e)); });
    w.addEventListener("dragleave", () => w.classList.remove("dl", "dr"));
    w.addEventListener("drop", (e) => {
      w.classList.remove("dl", "dr"); if (!canDrop(t, b.group) || D_.drag.n === b.n) return; e.preventDefault(); e.stopPropagation();
      const dest = chainOrder(S.bundle.recs[S.ch * 2 + t]).filter((x) => x.group === b.group && x.n !== D_.drag.n);
      dropBlock(t, b.group, dest.findIndex((x) => x.n === b.n) + (lado(e) === "dr" ? 1 : 0));
    });
  }
  return w;
}

function blockPanel(r) {
  const n = S.blk, h = Blk.head(r, n), nm = DATA.blocks[n], [color, lab] = BLK[nm], idx = cur();
  const P = el("div", { class: "panel" + (nm === "amp" ? " amp-face" : ""), style: `--bc:${color}` });
  const opts = modelOptions(n);
  const sel = el("select", { class: "model", disabled: opts.length <= 1 });
  const key = h.cat + ":" + h.id; let found = false; const groups = {};
  for (const o of opts) {
    const g = groups[o.group] || (groups[o.group] = o.group ? el("optgroup", { label: o.group }) : sel);
    const ok = o.cat + ":" + o.id === key; found = found || ok;
    g.append(el("option", { value: o.cat + ":" + o.id, text: o.label, selected: ok }));
    if (g !== sel && !g.parentNode) sel.append(g);
  }
  if (!found) sel.prepend(el("option", { value: key, text: modelName(n, h.cat, h.id) + " (desconocido)", selected: true }));
  sel.onchange = () => { const [c, i] = sel.value.split(":").map(Number); act((x) => changeModel(x, n, c, i)); };
  const pwr = el("button", { class: "pwr" + (h.on ? " on" : ""), title: h.on ? "Apagar" : "Encender", onclick: () => act((x) => Blk.setOn(x, n, !h.on)) });
  pwr.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 3v8"/><path d="M6.3 6.8a8 8 0 1011.4 0"/></svg>';
  const head = el("div", { class: "ph" }, el("div", { class: "pico" }, icon(nm, 28)), el("div", { class: "ptit" }, el("small", { text: lab + " · TONE " + (S.tone + 1) }), sel), pwr);
  if (POS[nm]) {
    const isPre = h.group === 2, isPost = h.group === 5, setp = (k) => { act((x) => moveCanon(x, n, k === "pre" ? 2 : 5)); if (POS[nm].exp) note(EXP_MSG); };
    head.append(el("div", { class: "seg2" }, el("button", { class: isPre ? "on" : "", text: "Antes del amp", onclick: () => !isPre && setp("pre") }),
      el("button", { class: isPost ? "on" : "", text: "Después del amp", onclick: () => !isPost && setp("post") })));
    if (POS[nm].exp) head.append(el("span", { class: "pill", title: EXP_MSG, text: "EXPERIMENTAL" }));
  }
  if (nm === "delay" && h.cat === 514) {            // subdivisión (nota) del delay: byte 81 del tone
    const sd = el("select", {}, DELAY_NOTES.map(([name], k) => el("option", { value: k, text: name, selected: k === Tone.delayNote(r) })));
    sd.onchange = () => act((x) => { Tone.setDelayNote(x, +sd.value); syncDelayTime(x); });
    head.append(el("label", { class: "pill", title: "Con una nota (no Off), el Time sale del BPM del tone, igual que en GearBox" }, "♩ Subdivisión", sd));
  }
  P.append(head);
  const names = knobNames(n, h.cat, h.id), params = Blk.params(r, n);
  params.sort((a, b) => knobOrder(a[0], b[0]));          // amp: Bass, Mid, Treble…; efectos: Time/Speed…, Mix al final
  if (nm === "cab") {
    P.append(el("div", { class: "cabview" }, icon("cab", 56), "La cabina no tiene perillas editables en el archivo .x3m; solo se elige el modelo."));
  } else if (!params.length) {
    P.append(el("div", { class: "note", text: "Este bloque no tiene perillas editables." }));
  } else {
    const row = el("div", { class: "knobs" });
    for (const [tag, val] of params) {
      const label = knobLabel(tag, names), clean = label.replace("?", "");
      if (nm === "gate" && tag === LV_GATE_DB) {      // el umbral del Noise Gate está en dB (-96..0), no de 0 a 1: antes se pisaba con 0..1 (0 dB = la puerta cerrada = SIN SONIDO)
        row.append(knob(label, Math.max(0, Math.min(1, (val + 96) / 96)), (v) => (-96 + 96 * v).toFixed(0) + " dB", () => pushUndo([idx]),
          (v) => { Blk.setParam(S.bundle.recs[idx], n, tag, Math.fround(-96 + 96 * v)); touched(idx); }));
        continue;
      }
      row.append(knob(label, val, (v) => unitText(n, h.cat, clean, v), () => pushUndo([idx]),
        (v) => { Blk.setParam(S.bundle.recs[idx], n, tag, v); touched(idx); }));
    }
    P.append(row);
  }
  const unk = Object.values(names).some((v) => String(v).endsWith("?"));
  P.append(el("div", { class: "note" }, "Arrastra una perilla hacia arriba o abajo (Mayús = fino), o usa la rueda y las flechas. Cambiar de modelo es experimental: conserva las perillas que coinciden y rellena las nuevas al 50 %; valida en GearBox antes de enviarlo a la pedalera.", unk ? " Las perillas con «?» no están confirmadas." : ""));
  return P;
}

function channelOps() {
  const dest = el("select", {}, [...Array(128).keys()].map((c) => el("option", { value: c, text: chLabel(c) + "  " + (Tone.name(S.bundle.recs[c * 2]) || "(vacío)"), selected: c === (S.ch + 1) % 128 })));
  const doOp = (f) => { const d = +dest.value; if (d === S.ch) return; const a = [S.ch * 2, S.ch * 2 + 1], b = [d * 2, d * 2 + 1]; pushUndo([...a, ...b]); f(a, b); touched(...a, ...b); renderList(); renderEdit(); };
  return el("details", {}, el("summary", { text: `ACCIONES DEL CANAL ${chLabel(S.ch)} (Tone 1 + Tone 2)` }),
    el("div", { class: "row2" }, "Con el canal:", dest,
      el("button", { text: "Copiar aquí → ese canal", onclick: () => doOp((a, b) => a.forEach((x, k) => S.bundle.recs[b[k]].set(S.bundle.recs[x]))) }),
      el("button", { text: "Intercambiar", onclick: () => doOp((a, b) => a.forEach((x, k) => { const t = S.bundle.recs[x].slice(); S.bundle.recs[x].set(S.bundle.recs[b[k]]); S.bundle.recs[b[k]].set(t); })) }),
      el("button", { text: "Borrar este canal", onclick: () => { if (!confirm(`¿Borrar ${chLabel(S.ch)}? Se puede deshacer con Ctrl+Z.`)) return; const a = [S.ch * 2, S.ch * 2 + 1]; pushUndo(a); a.forEach((i) => S.bundle.recs[i].fill(0)); touched(...a); renderList(); renderEdit(); } })));
}

// ---- Archivos -----------------------------------------------------------------------------------
function showDlg(title, lines) {
  const b = document.querySelector("#dlg .box"); b.replaceChildren(el("h3", { text: title }), ...lines.map((l) => el("pre", { text: l })),
    el("button", { class: "pri", text: "Cerrar", onclick: () => ($("dlg").style.display = "none") }));
  $("dlg").style.display = "flex";
}
function openX3m(file, note) {
  return file.arrayBuffer().then((buf) => {
    try { S.bundle = new Bundle(buf); } catch (e) { showDlg("No se pudo abrir", [e.message]); return; }
    S.orig = S.bundle.recs.map((r) => r.slice()); S.fname = file.name; S.note = note || ""; S.undo = []; S.dirty = new Set(); S.q = ""; $("q").value = "";
    S.ch = Math.max(0, S.bundle.recs.findIndex((r, i) => i % 2 === 0 && !Tone.isEmpty(r)) >> 1); S.tone = 0; S.blk = 0;
    $("q").disabled = false; renderList(); renderEdit(); status();

    $("list").querySelector(".row.sel")?.scrollIntoView({ block: "center" });
  });
}
function reportLines(rep) {
  const L = []; const add = (k, a) => a.length && L.push(k + ":\n  " + a.join("\n  "));
  add("Módulos sin equivalente en el .x3m (no copiados)", rep.unmapped); add("Parámetros enteros del .l6t (no copiados)", rep.intParams);
  add("Parámetros sin destino en el .x3m (descartados)", rep.dropped); add("Perillas que el .l6t no traía (valor por defecto)", rep.filled);
  add("Bloques ausentes del .l6t (quedaron apagados)", rep.absentOff);
  return L;
}
function importL6t(file) {
  file.arrayBuffer().then((buf) => {
    let t; try { t = new L6Tone(buf); } catch (e) { showDlg("No se pudo leer el .l6t", [e.message]); return; }
    const idx = cur(); pushUndo([idx]);
    const rep = t.applyTo(rec()); Tone.setName(rec(), file.name.replace(/\.l6t$/i, "").slice(0, 16));
    touched(idx); renderEdit();
    const L = reportLines(rep);
    showDlg(`Importado: ${file.name} → ${chLabel(S.ch)} Tone ${S.tone + 1}`, L.length ? L : ["Todo se copió sin diferencias."]);
  });
}
function download(bytes, name) {
  const a = el("a", { href: URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" })), download: name });
  document.body.append(a); a.click(); a.remove();
}
const safeName = (s) => (s || "").replace(/[\\/:*?"<>|]/g, "_").trim();
function exportTone() {
  const r = rec(); if (!S.bundle || Tone.isEmpty(r)) return;
  const name = (safeName(Tone.name(r)) || chLabel(S.ch)) + ".l6t";
  download(exportL6t(r), name);
  showDlg("Tone exportado", [`${name}\n(en tu carpeta de Descargas)`,
    `Es ${chLabel(S.ch)} Tone ${S.tone + 1}. Para abrirlo en GearBox: ventana del editor → File → Tone 1 → Open…\nNo se envía nada a la pedalera ni se modifica el .x3m abierto.`]);
}

// ---- Biblioteca de tones .l6t (en memoria; se pierde al cerrar la página) -----------------------
function setTab(t) {
  LIB.tab = t; $("tab-b").classList.toggle("on", t === "b"); $("tab-l").classList.toggle("on", t === "l"); $("tab-r").classList.toggle("on", t === "r");
  $("q").hidden = $("list").hidden = t !== "b"; $("libp").hidden = t !== "l"; $("recp").hidden = t !== "r";
  if (t === "l") renderLib(); if (t === "r") renderRecetas();
}
// ---- Recetas de reverb: sonidos «de ambiente» listos (Cloud, Bloom, Ghost). Cambian modelo y perillas de Mod/Delay/Reverb del tone abierto y los mandan al vivo
// por el mismo camino de siempre (cambio de modelo con fusión). Valores 0..1 como en las perillas; Ctrl+Z lo deshace.
const RECETAS = [
  { nombre: "Cloud", desc: "Nube enorme y difusa: Cavernous muy largo con un chorus lento y un eco suave. Para acordes abiertos y notas largas.",
    bloques: [
      { b: "mod", cat: 515, id: 4, p: { Speed: 0.06, Depth: 0.55, Bass: 0.5, Treble: 0.45, Mix: 0.22 } },
      { b: "delay", cat: 514, id: 7, p: { Time: 0.24, Fdbk: 0.35, Bass: 0.4, Treble: 0.35, Mix: 0.22 } },
      { b: "reverb", cat: 516, id: 13, p: { Decay: 0.9, Predelay: 0.2, Tone: 0.42, Mix: 0.5 } }] },
  { nombre: "Bloom", desc: "El reverb «florece» después de cada nota: Large Plate con predelay largo y Tube Echo. Para solos lentos.",
    bloques: [
      { b: "delay", cat: 514, id: 4, p: { Time: 0.19, Fdbk: 0.4, Flutter: 0.25, Drive: 0.15, Mix: 0.25 } },
      { b: "reverb", cat: 516, id: 16, p: { Decay: 0.72, Predelay: 0.4, Tone: 0.6, Mix: 0.45 } }] },
  { nombre: "Ghost", desc: "Oscuro y fantasmal: Dark Hall con Reverse Delay. Para atmósferas y pasajes limpios.",
    bloques: [
      { b: "delay", cat: 514, id: 10, p: { Time: 0.3, Fdbk: 0.3, Mix: 0.3 } },
      { b: "reverb", cat: 516, id: 8, p: { Decay: 0.8, Predelay: 0.1, Tone: 0.3, Mix: 0.5 } }] },
];
function aplicarReceta(r) {
  const m = $("rmsg");
  if (!S.bundle) { m.textContent = "Primero abre un .x3m (o carga el respaldo de la pedalera)."; return; }
  if (Tone.isEmpty(rec())) { m.textContent = `${chLabel(S.ch)} Tone ${S.tone + 1} está vacío: elige un tone con contenido.`; return; }
  const idx = cur(); pushUndo([idx]); const R = rec();
  try {
    for (const bl of r.bloques) {
      const n = DATA.blocks.indexOf(bl.b), nombres = knobNames(n, bl.cat, bl.id);
      changeModel(R, n, bl.cat, bl.id);
      for (const [nom, v] of Object.entries(bl.p)) {
        const tag = Object.keys(nombres).map(Number).find((t) => nombres[t] === nom);
        if (tag !== undefined) Blk.setParam(R, n, tag, Math.fround(v));
      }
      Blk.setOn(R, n, true); moveCanon(R, n, 5);
    }
  } catch (e) { S.bundle.recs[idx].set(S.undo.pop()[0][1]); m.textContent = "No se pudo aplicar «" + r.nombre + "»: " + (e.message || e); return; }
  touched(idx); renderEdit();
  m.textContent = `Aplicada «${r.nombre}» → ${chLabel(S.ch)} Tone ${S.tone + 1}` + (LV.wr ? " y enviada a la pedalera." : ". (La escritura al vivo está apagada: solo cambió en el editor.)") + " Ctrl+Z lo deshace.";
}
function renderRecetas() {
  const can = !!S.bundle && !Tone.isEmpty(rec());
  $("rdest").textContent = !S.bundle ? "Destino: ninguno (abre un .x3m primero)" : can ? `Destino: ${chLabel(S.ch)} Tone ${S.tone + 1} «${Tone.name(rec())}»` : `Destino: ${chLabel(S.ch)} Tone ${S.tone + 1} (vacío; elige otro canal)`;
  $("rlist").replaceChildren(...RECETAS.map((r) => el("div", { class: "ritem" }, el("div", { class: "li" }, el("div", { class: "ln", text: r.nombre }), el("div", { class: "ls", text: r.desc })),
    el("button", { class: "pri", text: "Aplicar", title: can ? "Cambia Mod/Delay/Reverb del tone abierto" : "Primero abre un .x3m y elige un tone con contenido", onclick: () => aplicarReceta(r) }))));
}
async function addLib(files) {
  const bad = [];
  for (const f of files) {
    try { const bytes = new Uint8Array(await f.arrayBuffer()); LIB.items.push({ name: f.name.replace(/\.l6t$/i, ""), bytes, t: new L6Tone(bytes) }); }
    catch (e) { bad.push(f.name + ": " + e.message); }
  }
  setTab("l"); if (bad.length) showDlg("No se pudieron leer", bad);
}
function applyLib(it) {
  if (!S.bundle) { $("lmsg").textContent = "Primero abre un .x3m con el botón «Abrir .x3m» (arriba)."; return; }
  if (Tone.isEmpty(rec())) { $("lmsg").textContent = `${chLabel(S.ch)} Tone ${S.tone + 1} está vacío: elige en la lista un canal que tenga un tone.`; return; }
  const idx = cur(); pushUndo([idx]); const rep = it.t.applyTo(rec()); Tone.setName(rec(), it.name.slice(0, 16));
  touched(idx); renderEdit(); LIB.rep = { title: `${it.name} → ${chLabel(S.ch)} Tone ${S.tone + 1}`, lines: reportLines(rep) };
  const n = LIB.rep.lines.length; $("lmsg").replaceChildren(`Aplicado «${it.name}» → ${chLabel(S.ch)} Tone ${S.tone + 1}. `,
    n ? el("a", { href: "#", text: `Ver avisos (${n})`, onclick: (e) => { e.preventDefault(); showDlg(LIB.rep.title, LIB.rep.lines); } }) : "Sin diferencias.", " Ctrl+Z lo deshace.");
}
function renderLib() {
  $("lcount").textContent = LIB.items.length ? "(" + LIB.items.length + ")" : "";
  const L = $("llist"), q = LIB.q.trim().toLowerCase(); L.replaceChildren();
  const list = LIB.items.filter((it) => !q || it.name.toLowerCase().includes(q) || (it.t.ampName || "").toLowerCase().includes(q));
  if (!list.length) L.append(el("div", { class: "lempty" }, LIB.items.length ? "Sin resultados." : "Aún no hay tones .l6t aquí.", el("br"),
    "Agrega archivos con «Agregar .l6t…» o arrástralos a la ventana (se pueden varios a la vez)."));
  const can = LIB.can = !!S.bundle && !Tone.isEmpty(rec());
  $("ldest").textContent = !S.bundle ? "Destino: ninguno (abre un .x3m primero)" : can ? `Destino: ${chLabel(S.ch)} Tone ${S.tone + 1} «${Tone.name(rec())}»` : `Destino: ${chLabel(S.ch)} Tone ${S.tone + 1} (vacío; elige otro canal)`;
  for (const it of list) {
    const sub = [it.t.ampName, it.t.tempo ? Math.round(it.t.tempo) + " BPM" : "", it.t.mods.length + " módulos"].filter(Boolean).join(" · ");
    L.append(el("div", { class: "litem" }, el("div", { class: "li", title: it.name }, el("div", { class: "ln", text: it.name }), el("div", { class: "ls", text: sub })),
      el("button", { class: "pri", text: "Aplicar", title: can ? `Escribe este tone en ${chLabel(S.ch)} Tone ${S.tone + 1}` : "Primero abre un .x3m y elige un tone con contenido", onclick: () => applyLib(it) }),
      el("button", { text: "↓", title: "Descargar este .l6t", onclick: () => download(it.bytes, it.name + ".l6t") }),
      el("button", { text: "✕", title: "Quitar de la biblioteca", onclick: () => { LIB.items.splice(LIB.items.indexOf(it), 1); renderLib(); } })));
  }
}
function libFromCurrent() {
  const r = rec(); if (!S.bundle || Tone.isEmpty(r)) return;
  const bytes = exportL6t(r), name = safeName(Tone.name(r)) || chLabel(S.ch);
  LIB.items.push({ name, bytes, t: new L6Tone(bytes) }); renderLib(); $("lmsg").textContent = `«${name}» guardado en la biblioteca.`;
}
function save() {
  const blob = new Blob([S.bundle.toBytes()], { type: "application/octet-stream" });
  const d = new Date(), p = (n) => String(n).padStart(2, "0");
  const name = S.fname.replace(/\.x3m$/i, "") + `-editado-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.x3m`;
  const a = el("a", { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove();
  showDlg("Copia guardada", [`${name}\n(en tu carpeta de Descargas)`,
    "Tu archivo original no se modificó. Para llevarlo a la pedalera: GearBox → Hardware Memory Window → BUNDLE OPEN → PUT.\nHaz antes un respaldo de la memoria actual de la pedalera."]);
}
function undo() {
  const u = S.undo.pop(); if (!u) return;
  u.forEach(([i, r]) => S.bundle.recs[i].set(r)); touched(...u.map((x) => x[0])); renderList(); renderEdit();
}

$("b-open").onclick = () => $("f-x3m").click();
$("b-l6t").onclick = () => $("f-l6t").click();
$("f-x3m").onchange = (e) => { if (e.target.files[0]) openX3m(e.target.files[0]); e.target.value = ""; };
$("b-exp").onclick = exportTone;
$("tab-b").onclick = () => setTab("b"); $("tab-l").onclick = () => setTab("l"); $("tab-r").onclick = () => setTab("r");
$("l-add").onclick = () => $("f-lib").click(); $("l-cur").onclick = libFromCurrent;
$("f-lib").onchange = (e) => { if (e.target.files.length) addLib([...e.target.files]); e.target.value = ""; };
$("lq").oninput = (e) => { LIB.q = e.target.value; renderLib(); };
$("f-l6t").onchange = (e) => { if (e.target.files[0]) importL6t(e.target.files[0]); e.target.value = ""; };
$("b-save").onclick = save; $("b-undo").onclick = undo;
$("b-revert").onclick = () => { const i = cur(); pushUndo([i]); S.bundle.recs[i].set(S.orig[i]); touched(i); renderEdit(); };
$("q").oninput = (e) => { S.q = e.target.value; renderList(); };
$("dlg").onclick = (e) => { if (e.target.id === "dlg") $("dlg").style.display = "none"; };
addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key === "z" && !/INPUT|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); undo(); } });
const isFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes("Files");
addEventListener("dragover", (e) => { if (isFiles(e)) { e.preventDefault(); document.body.id = "drop"; } });
addEventListener("dragleave", () => { document.body.id = ""; });
addEventListener("drop", (e) => {
  document.body.id = ""; if (!isFiles(e)) return; e.preventDefault();
  const fs = [...e.dataTransfer.files], l6 = fs.filter((f) => /\.l6t$/i.test(f.name)), x3 = fs.find((f) => /\.x3m$/i.test(f.name));
  if (x3) openX3m(x3); else if (l6.length) addLib(l6);        // los .l6t soltados van a la biblioteca; ahí se aplican con «Aplicar»
});
renderEdit(); status();

// ---- Pedalera: auxiliar local (bridge/xpedal_bridge.py) -----------------------------------------
// El auxiliar avisa si la pedalera está conectada y entrega el último respaldo .x3m de GearBox (una copia, no el estado en vivo).
const BR = { url: "http://127.0.0.1:47321", state: "none", key: "", info: null, busy: false };
const fmtFecha = (t) => new Date(t * 1000).toLocaleString("es-GT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
// La pedalera puede verse por PnP (BR.info.online) y aun así no poder usarse por USB (sin WinUSB, en suspensión, error 43…):
// en ese caso el panel en vivo y «Enviar a la pedalera» no aparecen, así que se explica por qué y qué hacer.
function pedalSinUsb() { const l = BR.info && BR.info.live; return BR.state === "on" && !!l && l.available !== false && !l.connected; }
function pedalAviso() {
  const e = String((BR.info && BR.info.live && BR.info.live.error) || "");
  if (/not supported|unimplemented/i.test(e)) return ["Windows ve la pedalera pero no le dio acceso a My Xpedal (la interfaz USB no tiene el controlador WinUSB; pasa cuando Windows reinstala el controlador de Line 6 tras suspender o reenchufar).",
    "Qué hacer: 1) cierra GearBox y el editor de Line 6; 2) apaga la pedalera, desenchúfala del USB y de la corriente, espera 10 s y enciéndela ANTES de conectar el USB; 3) si sigue igual, repite el paso de Zadig que hiciste la primera vez (POD X3 Live, interfaz 1 → WinUSB → Replace Driver) y reabre My Xpedal."];
  if (/no veo la x3/i.test(e)) return ["El auxiliar no encuentra la pedalera con WinUSB.", "Revisa el cable USB (directo al equipo, sin hub), que la pedalera esté encendida y, si hace falta, repite el paso de Zadig."];
  if (/timed? ?out|10060|110\b/i.test(e)) return ["La pedalera no responde por USB.", "Apágala y enciéndela, y vuelve a conectar el cable."];
  return ["El auxiliar no puede usar la pedalera por USB" + (e ? " (" + e + ")" : "") + ".", "Apágala y enciéndela y reconecta el cable; si sigue, vuelve a abrir My Xpedal."];
}
function pedalChip() {
  const c = $("pedal"), sin = pedalSinUsb();
  const txt = { none: "Pedalera: sin auxiliar", off: "Pedalera: desconectada", on: sin ? "Pedalera: sin acceso USB" : "Pedalera: EN LÍNEA" }[BR.state];
  c.textContent = txt; c.className = "chip " + (BR.state === "on" && !sin ? "on" : BR.state === "off" || sin ? "off" : "");
  c.title = BR.state === "none" ? "Abre el auxiliar de My Xpedal en tu computadora (bridge/xpedal_bridge.py) para detectar la pedalera"
    : sin ? "Windows la ve, pero el auxiliar no puede usarla por USB: " + ((BR.info.live && BR.info.live.error) || "")
    : BR.state === "on" ? "La pedalera está conectada por USB" : "No se detecta la pedalera por USB";
  const b = $("b-ped"); b.hidden = !(BR.state === "on" && BR.info?.bundle);
  const av = $("lv-off");
  if (av) {
    const m = sin ? pedalAviso() : null;
    av.hidden = !m;
    if (m) { av.textContent = ""; const a = document.createElement("b"); a.textContent = "⚠ Sin conexión en vivo con la pedalera. "; av.append(a, m[0] + " ", document.createElement("br"), m[1]); }
  }
}
function cargarRespaldo(auto) {
  const bi = BR.info?.bundle; if (!bi || BR.busy) return Promise.resolve(false);
  BR.busy = true;
  return fetch(BR.url + "/bundle", { cache: "no-store" }).then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.arrayBuffer(); })
    .then((buf) => openX3m(new File([buf], bi.name), "respaldo de GearBox del " + fmtFecha(bi.mtime) + (auto ? ", cargado al detectar la pedalera" : "")))
    .then(() => { BR.key = bi.name + "|" + bi.mtime; $("b-ped").classList.remove("pulse"); return true; })
    .catch((e) => { showDlg("No se pudo cargar el respaldo", [e.message]); return false; })
    .finally(() => { BR.busy = false; });
}
function pollPedal() {
  if (typeof fetch !== "function") return;
  if (document.hidden) return setTimeout(pollPedal, 4000);
  const t0 = Date.now();
  fetch(BR.url + "/status", { cache: "no-store" }).then((r) => r.json()).then((j) => {
    const antes = BR.state; BR.info = j; BR.infoT = t0; BR.state = j.online ? "on" : "off"; pedalChip();
    if (BR.state === "on" && antes !== "on" && j.bundle) {
      // Al conectarse: carga sola el respaldo si no hay nada abierto ni cambios sin guardar; si no, solo resalta el botón.
      if (!S.bundle || (!S.dirty.size && !S.undo.length)) cargarRespaldo(true); else $("b-ped").classList.add("pulse");
    }
    setTimeout(pollPedal, 2500);
  }).catch(() => { BR.state = "none"; BR.info = null; pedalChip(); setTimeout(pollPedal, 8000); });
}
$("b-ped").onclick = () => {
  if (S.bundle && (S.dirty.size || S.undo.length) && !confirm("Hay cambios sin guardar. ¿Reemplazarlos con el respaldo de la pedalera?")) return;
  cargarRespaldo(false);
};
pedalChip(); pollPedal();

// ---- Pedalera EN VIVO (solo lectura) -------------------------------------------------------------
// Con la pedalera en WinUSB, el auxiliar entrega por /live lo que ella manda al mover perillas, cambiar de tone o el Vol Trim.
// Esta franja solo MUESTRA: no cambia el tone abierto en el editor ni manda nada a la pedalera.
var LVHOOK;   // (var: existe antes de que renderEdit() corra por primera vez)
const LV = { seq: -1, vals: {}, trim: null, tone: "", hot: {}, built: false, sw: {}, wr: false, pe: {}, mine: {}, orig: {}, moved: new Set(), sendT: 0, q: new Map(), qBusy: false, drag: null, names: [], shadow: {}, warned: "", sinc: {}, pedalSel: null };
const LV_ESC = 6;   // perillas de la franja que se pueden mover (Drive…Verb; "Tone Vol" no: por confirmar)
const LV_KNOBS = [  // [etiqueta, bloque, grupo, tag]  (tags medidos en la pedalera real, 2026-12-01)
  ["Drive", 0, 3, 0x3f100003], ["Bass", 0, 3, 0x3f100000], ["Mid", 0, 3, 0x3f100001], ["Treb", 0, 3, 0x3f100002],
  ["Pres", 0, 3, 0x3f100004], ["Verb", 5, 5, 0x3f010002], ["Tone Vol", 0, 3, 0x3f100005]];
// Cada pedal de arriba puede estar ANTES o DESPUÉS del amp: el aviso de la pedalera trae su posición real (clase 19, slot, grupo), así que se prueban las dos
// y vale la que cambió más recientemente. Tone 2 viene como clase 32.
const LV_POS = { stomp: [[3, 2], [2, 5]], mod: [[4, 2], [3, 5]], delay: [[5, 2], [4, 5]], comp: [[0, 5], [0, 2]], reverb: [[6, 2], [5, 5]] };
const LV_PEDALS = [  // [etiqueta, nombre del bloque o null, clase, slot, grupo]
  ["Tone 2", null, 32, 3, 0], ["Stomp", "stomp", 19, 3, 2], ["Mod", "mod", 19, 4, 2], ["Delay", "delay", 19, 5, 2], ["Comp", "comp", 19, 0, 5]];
function lvPedalVal(sw, ped) {
  const [, nm, c, b, g] = ped; if (!nm) return sw[c + ":" + b + "/" + g] ? sw[c + ":" + b + "/" + g].v : undefined;
  // solo valen los avisos POSTERIORES a la última escena leída: los anteriores son del canal anterior. Si no hay ninguno, se usa el estado que trae la propia escena
  // (cada bloque guarda su «encendido»: lo comprobé en la X3 Live apagando STOMP, cambió el byte 516 = bloque 2), porque la pedalera no vuelve a avisar al cambiar de canal.
  let mejor; for (const [s, gr] of LV_POS[nm]) { const x = sw["19:" + s + "/" + gr]; if (x && x.seq > (LV.escSeq || 0) && (!mejor || x.seq > mejor.seq)) mejor = x; }
  if (mejor) return mejor.v;
  const e = LV.escOn && LV.escOn[nm]; return e === undefined ? undefined : (e ? 1 : 0);
}
function lvPintaPedales() {
  LV_PEDALS.forEach((ped, i) => {
    const v = lvPedalVal(LV.sw || {}, ped), el = $("lp" + i); if (!el) return;
    el.classList.toggle("un", v === undefined); el.classList.toggle("on", v === 1);
  });
}
const LV_GATE_DB = 0x3f000000;   // umbral del Noise Gate (dB, -96..0)
const LV_TRIM_ID = 37;   // Tone 1+2 Vol Trim, en dB, pasos de 0.5
function lvArc(r, a0, a1) {
  const p = (a) => [20 + r * Math.sin(a * Math.PI / 180), 20 - r * Math.cos(a * Math.PI / 180)].map((x) => x.toFixed(2));
  const [x0, y0] = p(a0), [x1, y1] = p(a1);
  return `M${x0} ${y0} A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1} ${y1}`;
}
function lvBuild() {
  const el = $("live"); if (LV.built) return; LV.built = true;
  el.innerHTML = '<span class="lv-tag" id="lv-tag"><i></i>EN VIVO · SOLO LECTURA</span>'
    + '<div class="lv-tone"><small>TONE</small><span id="lv-tone">—</span></div><div class="lv-knobs">'
    + LV_KNOBS.map(([n], i) => `<div class="lk na" id="lk${i}" title="${n === "Tone Vol" ? "Probablemente la perilla Tone Volume (por confirmar)" : n}">`
      + `<svg viewBox="0 0 40 40"><path class="tr" d="${lvArc(16, -135, 135)}" fill="none" stroke-width="4" stroke-linecap="round"/>`
      + `<path class="va" fill="none" stroke-width="4" stroke-linecap="round" d=""/><line class="pt" stroke-width="2.5" stroke-linecap="round" x1="20" y1="20" x2="20" y2="20"/></svg>`
      + `${n}<b>—</b></div>`).join("") + '</div>'
    + '<div class="lv-peds">' + LV_PEDALS.map(([n], i) => `<div class="lp un" id="lp${i}" title="${n}: su estado viene de la escena que lee de la pedalera y se actualiza al pisar el pedal"><i></i>${n}</div>`).join("") + '</div>'
    + '<div class="lv-wr"><div class="lv-wrb"><button id="lv-rd" title="Lee de la pedalera el tone que tiene ahora (perillas, pedales encendidos/apagados, modelos y orden) y lo muestra aquí. No manda nada a la pedalera.">Leer pedalera</button>'
    + '<button id="lv-wr" title="Permite mover la perilla Drive desde aquí y enviarla a la pedalera (solo el sonido temporal; no guarda nada en ella)">Enviar a la pedalera</button>'
    + '<button id="lv-rs" hidden title="Devuelve las perillas que moviste aquí al valor que tenían al activar el envío">Restaurar</button>'
    + '<button id="lv-sv" hidden title="Guarda de forma permanente en la memoria de la pedalera el canal que tienes abierto aquí (hace antes un respaldo del canal de destino y te pide confirmar)">Guardar en la pedalera</button>'
    + '<button id="lv-dg" hidden title="Prueba, bloque por bloque, que cada perilla del tone abierto se envía bien (mueve cada una un poquito y la regresa)">Diagnóstico</button></div>'
    + '<div class="lv-wrb" id="lv-dualb" hidden><button id="lv-d1" title="Activa Dual Tone en la pedalera (mensaje que manda GearBox; por confirmar)">Dual Tone ON</button><button id="lv-d0" title="Desactiva Dual Tone (por confirmar)">OFF</button></div><small id="lv-wmsg"></small></div>'
    + '<div class="lv-trim" title="Tone 1+2 Vol Trim (se cambia con los botones negros bajo la pantalla)">VOL TRIM<b id="lv-trim">—</b></div>';
  $("lv-wr").onclick = () => lvEscritura(!LV.wr); $("lv-rd").onclick = () => escenaLeer(false);
  $("lv-rs").onclick = lvRestaurar; $("lv-dg").onclick = lvDiagnostico; $("lv-sv").onclick = lvGuardar;
  for (let i = 0; i < LV_ESC; i++) $("lk" + i).addEventListener("pointerdown", (e) => lvDown(e, i));
  $("lv-d1").onclick = () => { if (LV.wr) vivoCola("dual", "/dual", { on: true }); };
  $("lv-d0").onclick = () => { if (LV.wr) vivoCola("dual", "/dual", { on: false }); };
  window.addEventListener("pointermove", lvMove); window.addEventListener("pointerup", lvUp); window.addEventListener("pointercancel", lvUp);
}
// ---- Escritura en vivo: solo el sonido temporal de la pedalera (no guarda; al recargar el tone vuelve al original) ----
function lvPost(ruta, cuerpo) {
  return fetch(BR.url + ruta, { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json", "X-Xpedal": "1" }, body: JSON.stringify(cuerpo) })
    .then((r) => r.json().catch(() => ({ ok: false, msg: "HTTP " + r.status })));
}
// Si la pedalera está conectada pero el envío está apagado, lo que se mueve en el editor NO llega a la pedalera: se avisa en grande y se resalta el botón.
function lvAvisoApagado() {
  const b = $("lv-wr"); if (b) { b.classList.add("pide"); setTimeout(() => b.classList.remove("pide"), 4000); }
  if (Date.now() - (LV.avisoT || 0) < 4000) return; LV.avisoT = Date.now();
  lvMsg("⚠ El envío está APAGADO: lo que mueves aquí no llega a la pedalera. Pulsa «Enviar a la pedalera».", true);
}
function lvMsg(t, mal) { const m = $("lv-wmsg"); if (!m) return; m.textContent = t || ""; m.classList.toggle("bad", !!mal); }
function lvKey(i) { const [, b, g, t] = LV_KNOBS[i]; return b + "/" + g + "/" + t; }
function lvModo(on) {
  LV.wr = !!on; LV.wrT = Date.now();
  const tg = $("lv-tag"), b = $("lv-wr");
  if (tg) { tg.innerHTML = '<i></i>EN VIVO · ' + (on ? "ENVIANDO A LA PEDALERA" : "SOLO LECTURA"); tg.classList.toggle("wr", !!on); }
  if (b) { b.textContent = on ? "Dejar de enviar" : "Enviar a la pedalera"; b.classList.toggle("on", !!on); }
  if ($("lv-rs")) $("lv-rs").hidden = !on;
  if ($("lv-dg")) $("lv-dg").hidden = !on;
  if ($("lv-sv")) $("lv-sv").hidden = !on;
  if ($("lv-dualb")) $("lv-dualb").hidden = !on;
  for (let i = 0; i < LV_ESC; i++) { const k = $("lk" + i); if (k) k.classList.toggle("wr", !!on); }
  document.body.classList.toggle("lv-envia", !!on);
  if (!on) { LV.mine = {}; LV.q.clear(); LV.shadow = {}; LV.moved = new Set(); LV.warned = ""; }
}
function lvEscritura(on) {
  if (on) { LV.orig = { ...LV.vals }; LV.moved = new Set(); LV.shadow = {}; LV.warned = ""; }
  return lvPost("/escritura", { on }).then((j) => {
    lvModo(j.write ? !!j.write.activada : false);
    if (on) lvMsg(j.ok ? "Listo: arrastra las perillas de aquí, o edita en el editor el tone que suena en la pedalera." : (j.msg || "No se pudo activar"), !j.ok);
    else lvMsg("");
  }).catch(() => { lvModo(false); lvMsg("No hay conexión con el auxiliar", true); });
}
// ---- Guardar en la memoria permanente de la pedalera (PUT del canal abierto) --------------------------------------------------------------------------
// Paso 1: el auxiliar lee el canal de DESTINO tal como está y lo respalda en un archivo. Paso 2: se muestra qué se va a reemplazar y se pide confirmar con el nombre del canal.
// Paso 3: se manda Tone 1 + Tone 2 del editor; la pedalera confirma y el auxiliar vuelve a leer el canal para verificar. Nunca se guarda sin respaldo ni sin confirmar.
function confirmDlg(title, lines, okText) {
  return new Promise((res) => {
    const b = document.querySelector("#dlg .box"), fin = (v) => { $("dlg").style.display = "none"; res(v); };
    b.replaceChildren(el("h3", { text: title }), ...lines.map((l) => el("pre", { text: l })),
      el("button", { id: "dlg-no", text: "Cancelar", onclick: () => fin(false) }), el("button", { id: "dlg-si", class: "pri", text: okText, onclick: () => fin(true) }));
    $("dlg").style.display = "flex";
  });
}
const regGuardar = (r) => { const c = r.slice(); for (let i = 0; i < 16; i++) if (c[i] === 0) c[i] = 32; return c; };      // los tones de la pedalera llevan el nombre relleno con espacios
async function lvGuardar() {
  if (LV.guardando) return;
  if (!LV.wr) { lvMsg("Primero activa «Enviar a la pedalera».", true); return; }
  if (!S.bundle || Tone.isEmpty(rec())) { lvMsg("Abre un tone con contenido para guardarlo.", true); return; }
  if (LV.q.size || LV.qBusy) { lvMsg("Espera a que termine de enviarse lo último y vuelve a intentar.", true); return; }
  if (Number.isInteger(LV.pedalSel) && LV.pedalSel !== S.ch) { lvMsg("La pedalera está en el canal " + chLabel(LV.pedalSel) + " y el editor en el " + chLabel(S.ch) + ". Elige en el editor el canal " + chLabel(LV.pedalSel) + " (o pisa el " + chLabel(S.ch) + " en la pedalera) para no guardar en el canal equivocado.", true); return; }
  LV.guardando = true; $("lv-sv").disabled = true;
  try {
    const ch = S.ch, a = S.bundle.recs[2 * ch], b = S.bundle.recs[2 * ch + 1];
    lvMsg("Leyendo el canal " + chLabel(ch) + " de la pedalera y haciendo su respaldo…");
    const p = await lvPost("/guardar/preparar", { idx: ch });
    if (!p.ok) { lvMsg(p.msg || "No se pudo preparar el guardado", true); return; }
    const nuevo = (r) => (Tone.isEmpty(r) ? "(vacío)" : "«" + Tone.name(r).trim() + "»");
    const si = await confirmDlg("Guardar en la pedalera", [
      `Canal ${chLabel(ch)} (${p.etiqueta})`,
      `Ahora tiene: «${p.tone1}» / «${p.tone2}»\nSe reemplazará por: ${nuevo(a)} / ${nuevo(b)}`,
      `Respaldo del canal actual hecho en:\n${p.respaldo}`,
      ...(LV.sinc[ch] === false ? ["⚠ Este canal del editor NO se ha sincronizado con la pedalera (lo que ves puede ser un respaldo viejo). Si no estás seguro, cancela y pulsa «Leer pedalera»."] : []),
      "Esto escribe en la memoria PERMANENTE de la pedalera. Se guarda lo que ves en el editor (Tone 1 y Tone 2)."], `Sí, guardar en ${chLabel(ch)}`);
    if (!si) { lvMsg("Guardado cancelado: no se escribió nada."); return; }
    lvMsg("Guardando en " + chLabel(ch) + "…");
    const j = await lvPost("/guardar", { idx: ch, t1: b64(regGuardar(a)), t2: b64(regGuardar(b)), token: p.token, confirmar: p.etiqueta });
    if (!j.ok) { lvMsg((j.msg || "No se pudo guardar") + " (respaldo: " + p.respaldo + ")", true); return; }
    lvMsg(j.verificado ? `Guardado en ${chLabel(ch)}: la pedalera lo confirmó y se verificó leyéndolo de nuevo.`
      : `Guardado en ${chLabel(ch)}: la pedalera lo confirmó, pero no pude verificarlo leyéndolo de nuevo (revisa el canal en la pedalera).`, !j.verificado);
  } catch (e) { lvMsg("No hay conexión con el auxiliar", true); }
  finally { LV.guardando = false; $("lv-sv").disabled = false; }
}
// Cola de envío: un mensaje a la vez, ~40/s, y si una perilla se mueve mucho solo se manda su último valor.
function vivoCola(key, path, body, fusion) { LV.q.delete(key); LV.q.set(key, { path, body, fusion }); vivoBomba(); }
// Cambio de MODELO: la pedalera recibe el tone completo, así que se parte del estado ACTUAL de la pedalera (perillas, Vol Trim, encendidos que se movieron en ella)
// y solo se cambia el modelo de los bloques que lo cambiaron en el editor (las perillas con el mismo tag conservan el valor que tiene la pedalera). Sin esto se pisaban con los valores viejos del editor (visto en la prueba real).
async function lvFusion(it) {
  const f = it.fusion, j = await lvPost("/escena", {});
  if (!j.ok || !j.t1 || !j.t2) return false;
  const R = unb64(f.t ? j.t2 : j.t1);
  if (R.length !== REC || Tone.name(R).trim() !== f.nombre) return false;
  for (const n of f.bloques) {                    // del bloque nuevo: modelo y encendido del editor; las perillas que ya tenía la pedalera conservan su valor de la pedalera
    const h = Blk.head(f.rec, n), viejas = new Map(Blk.params(R, n));
    Blk.setIdCat(R, n, h.cat, h.id); Blk.setOn(R, n, h.on);
    const forz = new Map((f.forzar && f.forzar[n]) || []);       // perillas que el editor cambió a propósito (p. ej. una receta): esas ganan
    Blk.setParams(R, n, Blk.params(f.rec, n).map(([t, v]) => [t, forz.has(t) ? forz.get(t) : viejas.has(t) ? viejas.get(t) : v]));
  }
  it.body.rec = b64(R); return true;
}
function vivoBomba() {
  if (LV.qBusy || !LV.q.size) return;
  const [key, it] = LV.q.entries().next().value; LV.q.delete(key); LV.qBusy = true;
  setTimeout(() => {
    LV.sendT = Date.now();
    (it.fusion ? lvFusion(it) : Promise.resolve(true)).then((ok) => ok ? lvPost(it.path, it.body) : { ok: false, msg: "No pude leer el estado actual de la pedalera: no mando el cambio de modelo para no pisar lo que cambiaste en ella." }).then((j) => {
      if (j.write && !j.write.activada && LV.wr) { lvModo(false); lvMsg(j.msg || "Se desactivó el envío", true); }
      else if (!j.ok) lvMsg(j.msg || "La pedalera no aceptó el valor", true);
      else if (it.path === "/canal") lvMsg("Canal " + chLabel(it.body.idx) + " cargado en la pedalera.");
      else if (it.path === "/mover") lvMsg(j.confirmado ? "Orden de la cadena aplicado en la pedalera ✓" : "Orden enviado, pero la pedalera no lo confirmó: compruébalo en su pantalla y con el oído.", !j.confirmado);
      else if (it.path === "/tone") lvMsg(j.confirmado === false ? "La pedalera rechazó el cambio de modelo (acuse con error)" : "Modelo enviado a la pedalera ✓", j.confirmado === false);
    }).catch(() => { lvModo(false); lvMsg("Se perdió la conexión con el auxiliar", true); })
      .finally(() => { LV.qBusy = false; vivoBomba(); });
  }, Math.max(0, 25 - (Date.now() - LV.sendT)));
}
function lvEnviar(i, v) {
  v = Math.max(0, Math.min(1, v)); const k = lvKey(i), [, b, g, t] = LV_KNOBS[i];
  LV.mine[k] = v; LV.vals[k] = v; LV.moved.add(i); lvDial(i, v);
  vivoCola("k" + i, "/knob", { bloque: b, grupo: g, tag: t, valor: v, target: 0 });
}
function lvDown(e, i) {
  if (!LV.wr) return; e.preventDefault();
  const v = LV.vals[lvKey(i)]; LV.drag = { i, y: e.clientY, v: v === undefined ? 0.5 : v };
  $("lk" + i).classList.add("drag");
}
function lvMove(e) { if (LV.drag) lvEnviar(LV.drag.i, LV.drag.v + (LV.drag.y - e.clientY) / 150); }
function lvUp() { if (LV.drag) { $("lk" + LV.drag.i).classList.remove("drag"); LV.drag = null; } }
function lvRestaurar() {
  const sin = [...LV.moved].filter((i) => LV.orig[lvKey(i)] == null);
  [...LV.moved].forEach((i) => { const o = LV.orig[lvKey(i)]; if (o != null) lvEnviar(i, o); });
  if (sin.length) lvMsg("De " + sin.map((i) => LV_KNOBS[i][0]).join(", ") + " no conocía el valor original: cambia de banco/tone en la pedalera y se restaura.", true);
  else lvMsg(LV.moved.size ? "Perillas devueltas a sus valores originales. Lo que cambiaste desde el editor se restaura cambiando de banco/tone en la pedalera." : "Nada que restaurar desde aquí. Lo que cambiaste desde el editor se restaura cambiando de banco/tone en la pedalera.");
}

// ---- Diagnóstico: recorre TODOS los bloques del tone abierto, mueve cada perilla un poquito, la regresa y reporta -------------------
// Dice por bloque cuántas perillas se enviaron bien, cuáles rechazó el auxiliar (y por qué) y si la pedalera devolvió un eco por USB.
async function lvDiagnostico() {
  if (!LV.wr || !S.bundle || LV.diag) return;
  const idx = cur(); if (!vivoCoincide(idx)) return;
  LV.diag = true; $("lv-dg").disabled = true; lvMsg("Diagnóstico en curso… no muevas nada.");
  const r = S.bundle.recs[idx], t = idx & 1, t0 = Date.now() / 1000 - 0.05, esp = (ms) => new Promise((f) => setTimeout(f, ms));
  while (LV.q.size || LV.qBusy) await esp(40);
  const filas = [];
  try {
    for (let n = 0; n < DATA.blocks.length; n++) {
      const h = Blk.head(r, n), ps = Blk.params(r, n); if (!ps.length && DATA.blocks[n] !== "cab") continue;
      const fila = { nm: DATA.blocks[n], h, ps: ps.length, ok: 0, mal: [], eco: 0 };
      filas.push(fila);
      // el interruptor del bloque se manda con su mismo valor (no cambia el sonido)
      const rb = await lvPost("/bloque", { slot: h.slot, grupo: h.group, valor: h.on ? 1 : 0, target: t });
      fila.sw = rb.ok ? "ok" : (rb.msg || "rechazado"); if (rb.write && !rb.write.activada) throw new Error(rb.msg || "se apagó el envío");
      for (const [tag, v] of ps) {
        const db = tag === LV_GATE_DB && h.slot === 0 && h.group === 2, paso = db ? 2 : 0.04;
        const nuevo = db ? (v - paso >= -96 ? v - paso : v + paso) : (v + paso <= 1 ? v + paso : v - paso);
        const a = await lvPost("/knob", { bloque: h.slot, grupo: h.group, tag, valor: nuevo, target: t });
        if (a.write && !a.write.activada) throw new Error(a.msg || "se apagó el envío");
        await esp(90);
        const b = await lvPost("/knob", { bloque: h.slot, grupo: h.group, tag, valor: v, target: t });   // regresa a como estaba
        await esp(40);
        if (a.ok && b.ok) fila.ok++; else fila.mal.push("0x" + tag.toString(16) + ": " + (a.msg || b.msg || "rechazado"));
      }
    }
  } catch (e) { lvMsg(String(e.message || e), true); }
  let eco = [];
  try { eco = (await (await fetch(BR.url + "/diag", { cache: "no-store" })).json()).escrituras.filter((x) => x.t >= t0 && x.tipo === "perilla" && x.ok); } catch (e) { /* sin /diag */ }
  filas.forEach((f) => { f.eco = eco.filter((x) => x.bloque === f.h.slot && x.grupo === f.h.group && x.eco).length; });
  const hayEco = eco.some((x) => x.eco), nombre = (f) => (BLK[f.nm] ? BLK[f.nm][1] : f.nm) + " (" + modelName(DATA.blocks.indexOf(f.nm), f.h.cat, f.h.id) + ")";
  const lineas = filas.map((f) => `${f.mal.length || f.sw !== "ok" ? "✗" : "✓"} ${nombre(f)} · slot ${f.h.slot}, grupo ${f.h.group}\n   perillas enviadas bien: ${f.ok}/${f.ps}` + (hayEco ? ` · con eco de la pedalera: ${f.eco}` : "")
    + `\n   encender/apagar: ${f.sw}` + (f.mal.length ? "\n   RECHAZADAS: " + f.mal.join("; ") : ""));
  lineas.push(hayEco ? "La pedalera devolvió eco para las perillas con eco: esas sí las recibió." : "La pedalera no devuelve eco por USB: este diagnóstico confirma que cada mensaje se envió bien, pero si el sonido cambia o no solo lo puedes confirmar con el oído. Dime qué efecto no cambia y con qué modelo.");
  showDlg("Diagnóstico de envío · Tone " + (t + 1) + " «" + Tone.name(r).trim() + "»", lineas);
  lvMsg(""); LV.diag = false; $("lv-dg").disabled = false;
}

// ---- Editor -> pedalera: lo que cambies en el tone abierto se manda en vivo si ese tone es el que suena ----------------
// Se compara el estado del tone ahora contra lo último que se mandó (al principio, contra el archivo tal como se abrió) y solo se manda la diferencia:
// perillas de cualquier bloque, bloques encendidos/apagados y Dual Tone. Cambiar de MODELO o mover el ORDEN de la cadena todavía no se envía.
function vivoSnap(r) {
  const o = { dual: Tone.dual(r), bl: [] };
  for (let n = 0; n < DATA.blocks.length; n++) o.bl.push({ h: Blk.head(r, n), p: new Map(Blk.params(r, n)) });
  return o;
}
function vivoCoincide(idx) {
  const nm = Tone.name(S.bundle.recs[idx]).trim();
  if (!LV.names.length) { if (LV.warned !== "sin") { LV.warned = "sin"; lvMsg("Aún no sé qué tone suena en la pedalera: cámbiale de tone/banco una vez y vuelve a intentar.", true); } return false; }
  if (!LV.names.includes(nm)) {
    const w = nm + "|" + LV.names.join();
    if (LV.warned !== w) { LV.warned = w; lvMsg("El tone «" + nm + "» del editor no es el que suena en la pedalera («" + LV.names.join(" / ") + "»): no envío nada para no mover bloques equivocados.", true); }
    return false;
  }
  LV.warned = ""; return true;
}
// Orden de la cadena: solo se envía el paso ANTES <-> DESPUÉS del amp de los bloques de fábrica (pares [slot, grupo] medidos en la pedalera; los de Mod y Delay
// los confirmó GearBox, los demás los confirma la propia pedalera con su respuesta). Un orden "a la medida" dentro de un grupo no tiene mensaje conocido.
const LV_MOVER = { mod: [[4, 2], [3, 5]], delay: [[5, 2], [4, 5]], reverb: [[6, 2], [5, 5]], vol: [[1, 2], [2, 5]], fxloop: [[12, 2], [9, 5]] };
function lvMovible(nm, de, a) {
  const p = LV_MOVER[nm]; if (!p) return false; const eq = (x, y) => x[0] === y[0] && x[1] === y[1];
  return (eq(p[0], de) && eq(p[1], a)) || (eq(p[1], de) && eq(p[0], a));
}
const b64 = (u) => { let t = ""; for (let i = 0; i < u.length; i += 0x8000) t += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(t); };
const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
function vivoSync(idxs) {
  if (!LV.wr || !S.bundle || !S.orig) return;
  for (const idx of new Set(idxs)) {
    if (!vivoCoincide(idx)) continue;
    const now = vivoSnap(S.bundle.recs[idx]), base = LV.shadow[idx] || vivoSnap(S.orig[idx]), t = idx & 1; let sinEnviar = false, modelo = false; const cambiados = [], forzar = {};
    now.bl.forEach((b, n) => {
      const a = base.bl[n], nm = DATA.blocks[n];
      if (a.h.id !== b.h.id || a.h.cat !== b.h.cat) {          // cambio de MODELO: GearBox enciende/apaga el bloque y vuelve a cargar el tone completo (más abajo)
        modelo = true; cambiados.push(n); forzar[n] = [...b.p].filter(([tag, v]) => a.p.has(tag) && a.p.get(tag) !== v);
        if ((a.h.slot !== b.h.slot || a.h.group !== b.h.group) && lvMovible(nm, [a.h.slot, a.h.group], [b.h.slot, b.h.group])) vivoCola("m" + t + ":" + nm, "/mover", { target: t, de: [a.h.slot, a.h.group], a: [b.h.slot, b.h.group] });
        vivoCola("b" + t + ":" + b.h.slot + "/" + b.h.group, "/bloque", { slot: b.h.slot, grupo: b.h.group, valor: b.h.on ? 1 : 0, target: t }); return;
      }
      if (a.h.slot !== b.h.slot || a.h.group !== b.h.group) {
        if (lvMovible(nm, [a.h.slot, a.h.group], [b.h.slot, b.h.group])) {
          vivoCola("m" + t + ":" + nm, "/mover", { target: t, de: [a.h.slot, a.h.group], a: [b.h.slot, b.h.group] });
          // la pedalera ENCIENDE el bloque al moverlo (visto en la prueba real con Reverb apagado): se vuelve a mandar su encendido tal como lo tiene el editor
          if (!b.h.on || a.h.on !== b.h.on) vivoCola("b" + t + ":" + b.h.slot + "/" + b.h.group, "/bloque", { slot: b.h.slot, grupo: b.h.group, valor: b.h.on ? 1 : 0, target: t });
        }
        else { now.bl[n] = a; sinEnviar = true; return; }
      }
      if (a.h.on !== b.h.on) vivoCola("b" + t + ":" + b.h.slot + "/" + b.h.group, "/bloque", { slot: b.h.slot, grupo: b.h.group, valor: b.h.on ? 1 : 0, target: t });
      for (const [tag, v] of b.p) if (a.p.get(tag) !== v) vivoCola("e" + t + ":" + b.h.slot + "/" + b.h.group + "/" + tag, "/knob", { bloque: b.h.slot, grupo: b.h.group, tag, valor: v, target: t });
    });
    if ((idx & 1) && now.dual !== base.dual) vivoCola("dual", "/dual", { on: now.dual });
    if (!(idx & 1) && !Tone.dual(S.bundle.recs[idx | 1])) lvMsg("Dual Tone está APAGADO: por la salida mono solo suena Tone 2, así que lo que cambies en Tone 1 no se oye. Enciende Dual Tone, o edita Tone 2.", true);
    if (modelo) vivoCola("T" + t, "/tone", { n: t, rec: "" }, { t, bloques: cambiados, forzar, rec: S.bundle.recs[idx].slice(), nombre: Tone.name(S.bundle.recs[idx]).trim() });   // el registro se arma al enviar, desde el estado actual de la pedalera
    LV.shadow[idx] = now;
    if (sinEnviar) lvMsg("Ese orden de la cadena a la medida no tiene mensaje conocido: la pedalera conserva el orden anterior hasta que recargues el tone. Antes/Después del amp sí se envía.", true);
  }
}
// ---- Pedalera -> editor: lee la escena que tiene la pedalera (perillas, pedales encendidos/apagados, modelos, orden) -------------------
// La pedalera entrega el tone en EDICIÓN completo (Tone 1 + Tone 2, mismo formato que el .x3m). Se coloca en el canal del respaldo que tiene ese tone
// (por nombre); si no está, en el primer canal vacío. Se puede deshacer, y no se manda nada de vuelta a la pedalera.
// Al conectar la pedalera no avisa qué canal tiene seleccionado (el aviso 0x27 solo llega al cambiar). Si el respaldo no basta para saberlo
// (tone nuevo, tone repetido en varios canales o respaldo viejo), se leen canales de la pedalera (solo lectura) hasta dar con el que es igual
// al tone en edición (o con el mismo nombre). Primero los candidatos por nombre, luego el resto.
async function escenaBuscarCanal(t, nom, pref, auto) {
  const orden = [...new Set([...pref, S.ch, ...Array(128).keys()])]; let fallos = 0, flojo;
  for (let n = 0; n < orden.length; n++) {
    if (Number.isInteger(LV.pedalCh)) return LV.pedalCh;           // mientras tanto la pedalera dijo cuál es
    if (!LV.conn || (LV.wr && (LV.q.size || LV.qBusy))) return flojo;
    lvMsg("Buscando en la pedalera el canal de «" + nom[0] + "»… " + (n + 1) + "/128");
    if (n) await new Promise((r) => setTimeout(r, 400));              // sin ráfagas: la pedalera se queda muda si se le leen canales sin pausa
    let j = null; try { j = await lvPost("/escena", { idx: orden[n] }); } catch (e) { j = null; }
    if (!j || !j.ok || !j.t1 || !j.t2) { if (++fallos >= 4) return flojo; continue; }
    fallos = 0;
    const a = unb64(j.t1), b = unb64(j.t2);
    if (a.length !== 2048 || b.length !== 2048) continue;
    if (same(a, t[0]) && same(b, t[1])) return orden[n];
    if (flojo === undefined && Tone.name(a).trim() === nom[0] && Tone.name(b).trim() === (nom[1] || "")) flojo = orden[n];
    if (flojo !== undefined && n + 1 >= pref.length) return flojo;
  }
  return flojo;
}
// Canal que tiene seleccionado la pedalera (consulta de solo lectura 0x21, argumento 8; medido en la X3 Live real: 8 = 03A, 10 = 03C). null si no contesta.
async function lvConsultaCanal() {
  try { const j = await lvPost("/sonda", { args: [8] }); const v = j && j.valores && j.valores[8]; return Number.isInteger(v) && v >= 0 && v < 128 ? v : null; } catch (e) { return null; }
}
// Red de seguridad: pregunta el canal a la pedalera muy de vez en cuando (cada ~20 s). El seguimiento normal lo hace el AVISO de la pedalera al cambiar de canal.
// Preguntar cada 1,5 s dejaba la X3 Live muda justo al cambiar de canal (medido 7-dic: aviso 0x23 y «Pipe error» a los 0,5 s de una pregunta), por eso no se
// le manda NADA en los ~3 s siguientes a un aviso (LV.quietoHasta): está cargando el canal nuevo.
function lvSeguirCanal() {
  if (LV.rd || LV.escenaPend || Date.now() < (LV.canalAt || 0) || Date.now() < (LV.quietoHasta || 0) || (LV.wr && (LV.q.size || LV.qBusy))) return;
  const ms = LV.canalMs || 20000;
  LV.canalAt = Date.now() + ((LV.canalFallos || 0) >= 3 ? ms * 4 : ms);
  lvConsultaCanal().then((k) => {
    if (!Number.isInteger(k)) { LV.canalFallos = (LV.canalFallos || 0) + 1; return; }
    LV.canalFallos = 0;
    if (k === LV.canalVisto) return;
    LV.canalVisto = k; LV.pedalSel = k;
    if (LV.canalPedido && LV.canalPedido.idx === k && Date.now() - LV.canalPedido.t < 5000) return;      // lo cargué yo desde el editor: no se pisa lo que tiene el editor
    LV.pedalCh = k; LV.sinc[k] = false;
    if (S.bundle && k !== S.ch) selectCh(k, true);                                                        // el editor la sigue al instante
    LV.escenaPend = true; LV.escenaN = 0; LV.escenaAt = Date.now() + 300;                                 // y luego se lee su escena
  });
}
async function escenaLeer(auto) {
  if (LV.rd) return false; LV.rd = true;
  try {
    const j = await lvPost("/escena", {});
    if (!j.ok || !j.t1 || !j.t2) { if (!auto || /timed out|10060|sin conexi/i.test(j.msg || "")) lvMsg(/timed out|10060/i.test(j.msg || "") ? "⚠ La pedalera ve el USB pero NO contesta (timeout). Apágala, desconecta el USB y la corriente 10 s, enciéndela y luego conecta el USB; por eso el editor sigue en el canal por defecto." : (j.msg || "No se pudo leer la pedalera"), true); return false; }
    const t = [unb64(j.t1), unb64(j.t2)];
    if (t.some((x) => x.length !== 2048)) { if (!auto) lvMsg("La pedalera mandó una escena incompleta", true); return false; }
    const nom = t.map((x) => Tone.name(x).trim());
    if (!nom[0]) { if (!auto) lvMsg("La pedalera no tiene un tone cargado en edición", true); return false; }
    if (!S.bundle) { if (!auto) lvMsg("Abre primero un .x3m (o carga el respaldo de la pedalera)", true); return false; }
    const mismo = (c) => Tone.name(S.bundle.recs[2 * c]).trim() === nom[0], dosOk = (c) => Tone.name(S.bundle.recs[2 * c + 1]).trim() === nom[1];
    const todos = [...Array(128).keys()];
    let ch;
    if (!Number.isInteger(LV.pedalCh)) { const k = await lvConsultaCanal(); if (Number.isInteger(k)) { LV.pedalCh = k; LV.pedalSel = k; } }   // la pedalera sabe su canal: consulta 0x21 arg 8 (medido: 8 = 3A, 10 = 3C)
    if (Number.isInteger(LV.pedalCh) && LV.pedalCh >= 0 && LV.pedalCh < 128) ch = LV.pedalCh;       // la pedalera dijo qué canal seleccionó (aviso 0x27): ese es
    if (ch === undefined) {                                                                          // si no lo dijo: el respaldo puede estar viejo o repetir nombres → se busca en la pedalera misma
      const cand = todos.filter((c) => mismo(c) && dosOk(c));
      if (cand.length !== 1 && Date.now() - (LV.scanAt || 0) > 60000) { LV.scanAt = Date.now(); ch = await escenaBuscarCanal(t, nom, cand, auto); }   // último recurso, como mucho 1 vez por minuto
    }
    if (ch === undefined) ch = [S.ch, ...todos].find((c) => mismo(c) && dosOk(c));
    if (ch === undefined) ch = [S.ch, ...todos].find(mismo);
    let donde = "";
    if (ch === undefined) {
      ch = todos.find((c) => Tone.isEmpty(S.bundle.recs[2 * c]) && Tone.isEmpty(S.bundle.recs[2 * c + 1]));
      if (ch === undefined) { lvMsg("«" + nom[0] + "» no está en el respaldo y no hay canal vacío donde ponerlo", true); return false; }
      donde = " (no estaba en el respaldo: lo puse en el canal vacío " + chLabel(ch) + " del editor)";
    }
    const idxs = [2 * ch, 2 * ch + 1], igual = idxs.every((i, k) => same(S.bundle.recs[i], t[k]));
    if (!igual) { pushUndo(idxs); idxs.forEach((i, k) => S.bundle.recs[i].set(t[k])); }
    idxs.forEach((i) => { recalc(i); LV.shadow[i] = vivoSnap(S.bundle.recs[i]); });          // lo que viene de la pedalera no se le devuelve
    LV.names = nom.filter(Boolean);
    { const rec = S.bundle.recs[2 * ch + (j.sel === 1 && nom[1] ? 1 : 0)];                          // estado de STOMP / MOD / DELAY / COMP: viene en la escena
      LV.escOn = {}; for (const n of ["stomp", "mod", "delay", "comp"]) { const k = DATA.blocks.indexOf(n); if (k >= 0 && Blk.head(rec, k).cat) LV.escOn[n] = Blk.head(rec, k).on; }
      LV.escSeq = Math.max(LV.seq || 0, 0); lvPintaPedales(); }
    LV.pedalCh = null; LV.canalVisto = ch; LV.sinc[ch] = true; refreshRow(ch); selectCh(ch, true); S.tone = j.sel === 1 && nom[1] ? 1 : 0; renderEdit(); status();
    const m = "Escena leída de la pedalera: «" + nom[0] + "»" + (j.sel === 1 && nom[1] ? " (Tone 2 seleccionado)" : "") + donde + ".";
    lvMsg(m); if (!auto) note(m);
    return true;
  } catch (e) { if (!auto) lvMsg("No se pudo leer la pedalera: " + (e.message || e), true); return false; }
  finally { LV.rd = false; }
}
function lvDial(i, v) {
  const el = $("lk" + i); if (!el) return;
  if (v == null) { el.classList.add("na"); el.querySelector("b").textContent = "—"; return; }
  const a = -135 + 270 * Math.max(0, Math.min(1, v));
  el.classList.remove("na");
  el.querySelector(".va").setAttribute("d", v <= 0.001 ? "" : lvArc(16, -135, a));
  const r = a * Math.PI / 180;
  const pt = el.querySelector(".pt");
  pt.setAttribute("x1", (20 + 5 * Math.sin(r)).toFixed(2)); pt.setAttribute("y1", (20 - 5 * Math.cos(r)).toFixed(2));
  pt.setAttribute("x2", (20 + 11 * Math.sin(r)).toFixed(2)); pt.setAttribute("y2", (20 - 11 * Math.cos(r)).toFixed(2));
  el.querySelector("b").textContent = Math.round(v * 100) + "%";
}
// Pinta en la cadena de abajo el estado real de los pedales Stomp/Mod/Delay/Comp: encendido = brilla, apagado = atenuado.
// Solo cambia la vista: NO modifica el tone abierto ni el archivo. Se aplica a los tones cuyo nombre coincide con el que está sonando.

function lvChain() {
  const vivo = LV.seq >= 0 && !$("live").hidden;
  document.querySelectorAll("#edit .lane").forEach((lane) => {
    const aplica = vivo && LV.tone && lane.dataset.tname === LV.tone;
    lane.classList.toggle("lv", !!aplica);
    lane.querySelectorAll(".tw").forEach((w) => {
      const v = aplica && LV_POS[w.dataset.nm] ? lvPedalVal(LV.sw, [null, w.dataset.nm]) : undefined;
      w.classList.toggle("lvon", v === 1); w.classList.toggle("lvoff", v === 0);
    });
  });
}
LVHOOK = lvChain;
function liveShow(on) { const el = $("live"); if (!el || el.hidden === !on) return; if (on) lvBuild(); el.hidden = !on; lvChain(); }
function liveApply(j) {
  lvBuild();
  const pe = {}; for (const p of j.perillas || []) pe[p.bloque + "/" + p.grupo + "/" + p.tag] = p.valor;
  LV_KNOBS.forEach(([, b, g, t], i) => {
    const k = b + "/" + g + "/" + t, v = pe[k], previo = LV.pe[k]; LV.pe[k] = v;
    if (LV.mine[k] !== undefined) { if (v === previo) return; delete LV.mine[k]; }   // lo que mandé yo manda en pantalla, hasta que la perilla física se mueva
    if (v !== LV.vals[k]) {
      if (LV.vals[k] !== undefined && v !== undefined) {
        const el = $("lk" + i); el.classList.add("hot"); clearTimeout(LV.hot[k]); LV.hot[k] = setTimeout(() => el.classList.remove("hot"), 600);
      }
      LV.vals[k] = v; lvDial(i, v);
    }
  });
  // la pedalera avisa (clases 0x23 / 0x27) cuando se cambia de canal o de banco con sus botones: se vuelve a leer su escena y el editor la sigue
  const avisos = (j.eventos || []).filter((e) => e.k === "aviso"), avisoMax = avisos.reduce((m, e) => Math.max(m, e.seq), -1);
  if (LV.avisoSeq === undefined) LV.avisoSeq = avisoMax;
  else if (avisoMax > LV.avisoSeq) {
    const nuevos = avisos.filter((e) => e.seq > LV.avisoSeq), canal = nuevos.filter((e) => e.clase === 39 && Number.isInteger(e.idx) && e.idx >= 0 && e.idx < 128).pop();
    LV.avisoSeq = avisoMax;
    const propio = canal && LV.canalPedido && LV.canalPedido.idx === canal.idx && Date.now() - LV.canalPedido.t < 5000;      // lo cargué yo desde el editor: no se pisa lo que tiene el editor
    if (canal) LV.pedalSel = canal.idx;                                            // canal que la pedalera tiene seleccionado: a ese va «Guardar»
    if (canal && !propio) {
      LV.pedalCh = canal.idx; LV.sinc[canal.idx] = false;
      if (S.bundle && canal.idx !== S.ch) selectCh(canal.idx, true);              // el editor la sigue al instante, aunque la lectura de la escena tarde o falle
    }
    LV.quietoHasta = Date.now() + 3000;                                            // la pedalera está cargando el canal: no se le pregunta ni se le lee nada todavía
    if (!propio) { LV.escenaPend = true; LV.escenaN = 0; LV.escenaAt = Date.now() + 3000; }
  }
  const sw = {}; for (const x of j.switches || []) sw[x.clase + ":" + x.bloque + "/" + x.grupo] = { v: x.valor, seq: x.seq || 0 };
  const cambio = JSON.stringify(sw) !== JSON.stringify(LV.sw) || ((j.tones || []).slice(-1)[0] || "") !== LV.tone; LV.sw = sw;
  lvPintaPedales();
  const tr = (j.params || {})[LV_TRIM_ID];
  if (tr !== LV.trim) { LV.trim = tr; $("lv-trim").textContent = tr == null ? "—" : (tr > 0 ? "+" : "") + tr.toFixed(1) + " dB"; }
  const tn = (j.tones || []).slice(-1)[0] || "";
  if ((j.tones || []).length) LV.names = j.tones.slice(-2).map((x) => String(x).trim());
  if (tn !== LV.tone) { LV.shadow = {}; LV.tone = tn; $("lv-tone").textContent = tn || "— (aparece al cambiar de tone)"; if (tn) { LV.escenaPend = true; LV.escenaN = 0; LV.escenaAt = Math.max(Date.now() + 500, LV.quietoHasta || 0); } }
  if (cambio) lvChain();
}
function pollVivo() {
  if (typeof fetch !== "function") return;
  const ok = BR.state === "on" && BR.info && BR.info.live && BR.info.live.connected;
  if (!ok) { if (LV.wr) lvModo(false); liveShow(false); LV.seq = -1; LV.conn = false; return setTimeout(pollVivo, 1000); }
  if (!LV.conn) { LV.conn = true; LV.escenaPend = true; LV.escenaN = 0; LV.escenaAt = Date.now() + 800; }      // al conectar: leer la escena de la pedalera
  if (LV.escenaPend && S.bundle && !LV.rd && Date.now() >= LV.escenaAt && !(LV.wr && (LV.q.size || LV.qBusy))) {
    LV.escenaPend = false;
    escenaLeer(true).then((bien) => { if (!bien && ++LV.escenaN < 4) { LV.escenaPend = true; LV.escenaAt = Date.now() + 2000; } });
  }
  if (LV.built && BR.info.write && (BR.infoT || 0) > (LV.wrT || 0) && LV.wr !== !!BR.info.write.activada && !LV.q.size && !LV.qBusy) { lvModo(!!BR.info.write.activada); if (!LV.wr) lvMsg("El envío se desactivó", true); }
  if (document.hidden) return setTimeout(pollVivo, 2000);
  lvSeguirCanal();
  fetch(BR.url + "/live?desde=" + (LV.seq >= 0 ? LV.seq : 99999999), { cache: "no-store" }).then((r) => r.json()).then((j) => {
    LV.seq = j.seq; liveShow(true); liveApply(j); setTimeout(pollVivo, 120);
  }).catch(() => { liveShow(false); LV.seq = -1; setTimeout(pollVivo, 1500); });
}
pollVivo();
