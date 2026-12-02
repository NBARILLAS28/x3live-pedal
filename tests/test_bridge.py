"""Pruebas del auxiliar local (bridge/xpedal_bridge.py): detección, respaldo más reciente, CORS/Host."""
import json, os, sys, tempfile, threading, time, urllib.request, urllib.error, http.client
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "bridge"))
import xpedal_bridge as B

bad = 0
def ok(c, m):
    global bad
    if not c:
        bad += 1
        print("FALLA:", m)

# parsers
w = "USB\\VID_0E41&PID_4147\\6&1A2B&0&1|Line 6 POD X3 Live\nUSB\\VID_046D&PID_C52B\\5&2|Receptor\n"
d = B.parse_windows(w); ok(len(d) == 1 and "POD X3" in d[0]["name"], "parse windows")
ok(B.parse_windows("USB\\VID_046D&PID_1\\x|Mouse") == [], "windows sin Line 6")
mac = "USB:\n\n    POD X3 Live:\n\n      Product ID: 0x4147\n      Vendor ID: 0x0e41  (Line 6, Inc)\n"
ok(len(B.parse_mac(mac)) == 1, "parse mac")
ok(len(B.parse_lsusb("Bus 001 Device 004: ID 0e41:4147 Line 6, Inc.")) == 1, "parse lsusb")
ok(B.parse_lsusb("Bus 001 Device 002: ID 8087:0024 Intel") == [], "lsusb sin Line 6")

# respaldo más reciente
tmp = tempfile.mkdtemp()
def mk(name, t, valido=True):
    p = os.path.join(tmp, name)
    with open(p, "wb") as f:
        f.write((b"X3MM" if valido else b"XXXX") + bytes(B.X3M_SIZE - 4))
    os.utime(p, (t, t)); return p
now = time.time()
mk("POD X3-2026-Nov-29.x3m", now - 500); mk("POD X3-2026-Nov-29(16).x3m", now - 300)
mk("subtest1.x3m", now - 10)                       # prueba más nueva: NO debe ganar
mk("POD X3-malo.x3m", now - 1, valido=False)       # inválido: se ignora
p = B.ultimo_respaldo(tmp, "POD X3-*.x3m"); ok(p and p.endswith("(16).x3m"), "elige el respaldo de GearBox más reciente " + str(p))
vacio = tempfile.mkdtemp(); ok(B.ultimo_respaldo(vacio, "POD X3-*.x3m") is None, "carpeta vacía -> None")
solo = tempfile.mkdtemp(); open(os.path.join(solo, "otro.x3m"), "wb").write(b"X3MM" + bytes(B.X3M_SIZE - 4))
ok(B.ultimo_respaldo(solo, "POD X3-*.x3m").endswith("otro.x3m"), "sin patrón: cualquier .x3m válido")

# servidor
est = B.Estado(tmp, "POD X3-*.x3m", "", True); est.refrescar()
puerto = 47399
srv = B.crear_servidor(est, puerto); threading.Thread(target=srv.serve_forever, daemon=True).start(); time.sleep(0.2)
def get(path, origin=None, host=None, method="GET"):
    c = http.client.HTTPConnection("127.0.0.1", puerto, timeout=5)
    h = {"Host": host or f"127.0.0.1:{puerto}"}
    if origin is not None: h["Origin"] = origin
    c.request(method, path, headers=h); r = c.getresponse(); return r.status, dict(r.getheaders()), r.read()
s, h, b = get("/status", "null"); j = json.loads(b)
ok(s == 200 and j["online"] and j["bundle"]["name"].endswith("(16).x3m"), "status en línea con respaldo")
ok(h.get("Access-Control-Allow-Origin") == "null" and h.get("Access-Control-Allow-Private-Network") == "true", "CORS file://")
s, h, b = get("/bundle", "https://x3live-pedal.nerymatiasbarillascruz.workers.dev")
ok(s == 200 and len(b) == B.X3M_SIZE and b[:4] == b"X3MM" and "X-Bundle-Name" in h, "bundle entregado")
ok(get("/status", "https://malo.example")[0] == 403, "origen ajeno rechazado")
ok(get("/status", "http://localhost:5173")[0] == 200, "localhost permitido")
ok(get("/status", None)[0] == 200, "sin Origin (curl) permitido")
ok(get("/status", "null", host="evil.example:47399")[0] == 403, "Host ajeno rechazado (DNS rebinding)")
ok(get("/status", "null", method="OPTIONS")[0] == 204, "preflight")
ok(get("/nada", "null")[0] == 404, "ruta inexistente")
est.falso = False; est.devs = []
ok(json.loads(get("/status", "null")[2])["online"] is False, "sin pedalera -> online false")
srv.shutdown()
print(f"{bad} FALLAS" if bad else "BRIDGE OK")
sys.exit(1 if bad else 0)
