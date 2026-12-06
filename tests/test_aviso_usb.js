// Si Windows ve la pedalera pero el auxiliar no puede usarla por USB, el chip no debe decir "EN LÍNEA" y debe salir el aviso. Uso: node tests/test_aviso_usb.js
const fs = require("fs"); const { JSDOM } = require("jsdom"); const assert = require("assert");
const html = fs.readFileSync(__dirname + "/../gui/my-xpedal.html", "utf8");
const st = { online: true, devices: [{ id: "x", name: "POD X3 Live" }], bundle: null, live: { available: true, connected: false, error: "USB: Operation not supported or unimplemented on this platform" }, write: { activada: false } };
const d = new JSDOM(html, { runScripts: "dangerously", url: "http://localhost/", pretendToBeVisual: true, beforeParse(w) { w.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve(st) }); } });
setTimeout(() => {
  const doc = d.window.document;
  assert(/sin acceso USB/.test(doc.getElementById("pedal").textContent));
  assert(!doc.getElementById("lv-off").hidden && /WinUSB/.test(doc.getElementById("lv-off").textContent));
  assert(doc.getElementById("live").hidden);
  console.log("AVISO USB OK"); process.exit(0);
}, 800);
