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
const BLK_LABEL = { amp: "AMP", cab: "CAB", stomp: "STOMP", mod: "MOD", delay: "DELAY", reverb: "REVERB", gate: "GATE", comp: "COMP", eq: "EQ", wah: "WAH", vol: "VOL", fxloop: "FX LOOP" };
const SEG = { 2: ["pre", "ANTES DEL AMP"], 3: ["amp", "AMP · CAB · EQ"], 5: ["post", "DESPUÉS DEL AMP"] };

const S = { bundle: null, orig: null, fname: "", ch: 0, tone: 0, blk: 0, undo: [], q: "", dirty: new Set() };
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
  $("file-info").textContent = S.bundle ? `${S.fname} · ${n ? n + " tone(s) modificado(s)" : "sin cambios"}` : "Sin archivo";
  $("b-undo").disabled = !S.undo.length;
  $("b-revert").disabled = !S.bundle || !S.dirty.has(cur());
  $("b-save").disabled = !S.bundle;
  $("b-l6t").disabled = !S.bundle || Tone.isEmpty(rec());
}
function touched(...idxs) {            // tras cualquier cambio: recalcula marcas y refresca la fila
  idxs.forEach(recalc);
  new Set(idxs.map((i) => i >> 1)).forEach(refreshRow);
  status();
}

// ---- Biblioteca ---------------------------------------------------------------------------------
function rowContent(ch) {
  const a = S.bundle.recs[ch * 2], b = S.bundle.recs[ch * 2 + 1];
  const dirty = S.dirty.has(ch * 2) || S.dirty.has(ch * 2 + 1);
  return [el("span", { class: "id", text: chLabel(ch) }), el("span", { class: "nm", text: Tone.isEmpty(a) ? "(vacío)" : Tone.name(a) || "(sin nombre)" }),
    Tone.dual(b) && !Tone.isEmpty(b) ? el("span", { class: "t2", text: "+" + Tone.name(b) }) : null,
    el("span", { class: "dot", text: dirty ? "●" : "" })];
}
function refreshRow(ch) {
  const r = document.querySelector(`.row[data-ch="${ch}"]`); if (r) r.replaceChildren(...rowContent(ch));
}
function renderList() {
  const L = $("list"); L.replaceChildren(); if (!S.bundle) return;
  const q = S.q.trim().toLowerCase();
  for (let ch = 0; ch < 128; ch++) {
    const names = [0, 1].map((t) => Tone.name(S.bundle.recs[ch * 2 + t]).toLowerCase());
    if (q && !names.some((n) => n.includes(q)) && !chLabel(ch).toLowerCase().includes(q)) continue;
    if (!q && ch % 4 === 0) L.append(el("div", { class: "bank", text: "BANCO " + (ch / 4 + 1) }));
    L.append(el("div", { class: "row" + (ch === S.ch ? " sel" : ""), "data-ch": ch, onclick: () => selectCh(ch) }, rowContent(ch)));
  }
}
function selectCh(ch) { S.ch = ch; S.tone = 0; S.blk = 0; document.querySelectorAll(".row").forEach((r) => r.classList.toggle("sel", +r.dataset.ch === ch)); renderEdit(); status(); }

// ---- Edición ------------------------------------------------------------------------------------
function live(input, fn) {            // un solo punto de deshacer por gesto (arrastre/tecleo)
  const idx = cur();
  input.addEventListener("input", () => { if (!input._s) { pushUndo([idx]); input._s = 1; } fn(input); touched(idx); });
  input.addEventListener("change", () => { input._s = 0; });
}
function act(fn, rerender = "edit") {   // acción puntual con deshacer
  const idx = cur(); pushUndo([idx]); fn(rec()); touched(idx); if (rerender) renderEdit();
}
function knobLabel(tag, names) { return names[tag] || ((tag & 0xffff0000) >>> 0 === 0x3f100000 ? "Perilla " + (tag & 0xff) : "0x" + tag.toString(16)); }

function renderEdit() {
  const E = $("edit"); E.replaceChildren();
  if (!S.bundle) {
    E.append(el("div", { class: "empty" }, el("b", { text: "Arrastra aquí un archivo .x3m" }), el("br"),
      "o pulsa «Abrir .x3m». Trabaja solo con archivos de tu computadora:", el("br"),
      "no envía nada a la pedalera ni cambia tu original (guarda una copia nueva).", el("br"),
      "Tus respaldos de GearBox están en Documentos\\Line 6\\Tones\\GearBox."));
    return;
  }
  const r = rec(), idx = cur();
  const t1 = S.bundle.recs[S.ch * 2], t2 = S.bundle.recs[S.ch * 2 + 1];
  // cabecera: nombre, pestañas, opciones del tone
  const nameIn = el("input", { id: "tname", maxlength: 16, value: Tone.name(r), placeholder: "Nombre (16 máx.)" });
  live(nameIn, (i) => Tone.setName(rec(), i.value));
  const tabs = el("div", { class: "tabs row2" }, [0, 1].map((t) => el("button", { class: S.tone === t ? "on" : "", onclick: () => { S.tone = t; S.blk = 0; renderEdit(); status(); },
    text: `Tone ${t + 1}${Tone.isEmpty(S.bundle.recs[S.ch * 2 + t]) ? " (vacío)" : ""}` })));
  E.append(el("div", { class: "bar" }, el("strong", { text: chLabel(S.ch) }), nameIn, tabs));
  if (Tone.isEmpty(r)) { E.append(el("div", { class: "empty", text: "Este tone está vacío. Puedes importarle un .l6t o copiar un canal aquí." }), channelOps(), ); return; }

  const tempo = el("input", { type: "number", min: 40, max: 240, step: 1, value: Math.round(Tone.tempo(r)), style: "width:70px" });
  live(tempo, (i) => { const v = +i.value; if (v >= 40 && v <= 240) Tone.setTempo(rec(), v); });
  const fs = el("select", {}, Object.entries(DATA.footswitch).map(([k, v]) => el("option", { value: k, text: v, selected: +k === Tone.fs(r) })));
  fs.onchange = () => act((x) => Tone.setFs(x, +fs.value), null);
  const opts = el("div", { class: "bar" }, el("label", {}, "Tempo", tempo), el("label", {}, "Footswitch", fs));
  if (S.tone === 0) {
    const pc = el("select", {}, Object.entries(DATA.pedalControl).map(([k, v]) => el("option", { value: k, text: v, selected: +k === Tone.pedal(r) })));
    pc.onchange = () => act((x) => Tone.setPedal(x, +pc.value), null);
    opts.append(el("label", {}, "Pedal control", pc));
  } else {
    const dt = el("input", { type: "checkbox", checked: Tone.dual(r) });
    dt.onchange = () => act((x) => Tone.setDual(x, dt.checked), null); refreshRow(S.ch);
    opts.append(el("label", {}, dt, "Dual Tone"));
  }
  E.append(opts);

  // cadena de señal
  const order = chainOrder(r), chain = el("div", { class: "chain" });
  for (const g of [2, 3, 5]) {
    const bl = order.filter((b) => b.group === g); if (!bl.length) continue;
    chain.append(el("div", { class: "seg " + SEG[g][0] }, el("h4", { text: SEG[g][1] }),
      el("div", { class: "cards" }, bl.map((b) => el("div", { class: "card" + (b.n === S.blk ? " sel" : "") + (b.on ? "" : " off"), onclick: () => { S.blk = b.n; renderEdit(); } },
        el("div", { class: "k" }, el("span", { text: BLK_LABEL[b.nm] }),
          el("span", { class: "pw", title: b.on ? "Encendido (clic para apagar)" : "Apagado (clic para encender)",
            onclick: (ev) => { ev.stopPropagation(); act((x) => Blk.setOn(x, b.n, !b.on)); } })),
        el("div", { class: "m", text: modelName(b.n, b.cat, b.id) }))))));
  }
  const odd = order.filter((b) => ![2, 3, 5].includes(b.group));
  if (odd.length) chain.append(el("div", { class: "seg" }, el("h4", { text: "OTROS (grupo desconocido)" }), el("div", { class: "cards" }, odd.map((b) => el("div", { class: "card", onclick: () => { S.blk = b.n; renderEdit(); } }, el("div", { class: "k", text: BLK_LABEL[b.nm] }), el("div", { class: "m", text: modelName(b.n, b.cat, b.id) }))))));
  E.append(chain, blockPanel(r), channelOps());
}

function blockPanel(r) {
  const n = S.blk, h = Blk.head(r, n), nm = DATA.blocks[n];
  const P = el("div", { class: "panel" });
  const on = el("input", { type: "checkbox", checked: h.on }); on.onchange = () => act((x) => Blk.setOn(x, n, on.checked));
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
  const head = el("div", { class: "row2" }, el("h3", { text: BLK_LABEL[nm] }), el("label", { class: "row2" }, on, "Encendido"), sel);
  if (POS[nm]) {
    const isPre = h.group === 2;
    const ps = el("select", {}, el("option", { value: "pre", text: "Antes del amp", selected: isPre }), el("option", { value: "post", text: "Después del amp", selected: !isPre }));
    ps.onchange = () => act((x) => Blk.setPos(x, n, ...POS[nm][ps.value]));
    head.append(ps);
  }
  P.append(head);
  const names = knobNames(n, h.cat, h.id), params = Blk.params(r, n), grid = el("div", { class: "grid" });
  if (n === 0) params.sort((a, b) => a[0] - b[0]);       // amp: Bass, Mid, Treble, Drive, Presence, Volume
  for (const [tag, val] of params) {
    const label = knobLabel(tag, names), out = el("span", { class: "v", text: unitText(n, h.cat, label.replace("?", ""), val) });
    const sl = el("input", { type: "range", min: 0, max: 1, step: 0.001, value: val });
    live(sl, (i) => { const v = Math.fround(+i.value); Blk.setParam(rec(), n, tag, v); out.textContent = unitText(n, h.cat, label.replace("?", ""), v); });
    grid.append(el("div", { class: "knob", title: "tag 0x" + tag.toString(16) }, el("span", { text: label }), sl, out));
  }
  P.append(params.length ? grid : el("div", { class: "note", text: "Este bloque no tiene perillas editables." }));
  const unk = Object.entries(names).filter(([t, v]) => String(v).endsWith("?")).length;
  P.append(el("div", { class: "note" }, "Cambiar de modelo es experimental: conserva las perillas que coinciden y rellena las nuevas al 50 %. Valida en GearBox antes de enviarlo a la pedalera.", unk ? " Las perillas marcadas con «?» no están confirmadas." : ""));
  return P;
}

function channelOps() {
  const dest = el("select", {}, [...Array(128).keys()].map((c) => el("option", { value: c, text: chLabel(c) + "  " + (Tone.name(S.bundle.recs[c * 2]) || "(vacío)"), selected: c === (S.ch + 1) % 128 })));
  const doOp = (f) => { const d = +dest.value; if (d === S.ch) return; const a = [S.ch * 2, S.ch * 2 + 1], b = [d * 2, d * 2 + 1]; pushUndo([...a, ...b]); f(a, b); touched(...a, ...b); renderList(); renderEdit(); };
  return el("div", { class: "panel", style: "margin-top:12px" }, el("h3", { text: `Canal ${chLabel(S.ch)} (par Tone 1 + Tone 2)` }),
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
function openX3m(file) {
  file.arrayBuffer().then((buf) => {
    try { S.bundle = new Bundle(buf); } catch (e) { showDlg("No se pudo abrir", [e.message]); return; }
    S.orig = S.bundle.recs.map((r) => r.slice()); S.fname = file.name; S.undo = []; S.dirty = new Set(); S.q = ""; $("q").value = "";
    S.ch = Math.max(0, S.bundle.recs.findIndex((r, i) => i % 2 === 0 && !Tone.isEmpty(r)) >> 1); S.tone = 0; S.blk = 0;
    $("q").disabled = false; renderList(); renderEdit(); status();
    $("list").querySelector(".row.sel")?.scrollIntoView({ block: "center" });
  });
}
function importL6t(file) {
  file.arrayBuffer().then((buf) => {
    let t; try { t = new L6Tone(buf); } catch (e) { showDlg("No se pudo leer el .l6t", [e.message]); return; }
    const idx = cur(); pushUndo([idx]);
    const rep = t.applyTo(rec()); Tone.setName(rec(), file.name.replace(/\.l6t$/i, "").slice(0, 16));
    touched(idx); renderEdit();
    const L = []; const add = (k, a) => a.length && L.push(k + ":\n  " + a.join("\n  "));
    add("Módulos sin equivalente en el .x3m (no copiados)", rep.unmapped); add("Parámetros enteros del .l6t (no copiados)", rep.intParams);
    add("Parámetros sin destino en el .x3m (descartados)", rep.dropped); add("Perillas que el .l6t no traía (valor por defecto)", rep.filled);
    add("Bloques ausentes del .l6t (quedaron apagados)", rep.absentOff);
    showDlg(`Importado: ${file.name} → ${chLabel(S.ch)} Tone ${S.tone + 1}`, L.length ? L : ["Todo se copió sin diferencias."]);
  });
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
$("f-l6t").onchange = (e) => { if (e.target.files[0]) importL6t(e.target.files[0]); e.target.value = ""; };
$("b-save").onclick = save; $("b-undo").onclick = undo;
$("b-revert").onclick = () => { const i = cur(); pushUndo([i]); S.bundle.recs[i].set(S.orig[i]); touched(i); renderEdit(); };
$("q").oninput = (e) => { S.q = e.target.value; renderList(); };
$("dlg").onclick = (e) => { if (e.target.id === "dlg") $("dlg").style.display = "none"; };
addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key === "z" && !/INPUT|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); undo(); } });
addEventListener("dragover", (e) => { e.preventDefault(); document.body.id = "drop"; });
addEventListener("dragleave", () => { document.body.id = ""; });
addEventListener("drop", (e) => {
  e.preventDefault(); document.body.id = ""; const f = e.dataTransfer.files[0]; if (!f) return;
  if (/\.x3m$/i.test(f.name)) openX3m(f); else if (/\.l6t$/i.test(f.name) && S.bundle && !Tone.isEmpty(rec())) importL6t(f);
});
renderEdit(); status();
