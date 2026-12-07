"""Pruebas del auxiliar local (bridge/xpedal_bridge.py): detección, respaldo más reciente, CORS/Host."""
import base64, json, os, sys, tempfile, threading, time, urllib.request, urllib.error, http.client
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
# ---- lectura en vivo (formatos medidos en la pedalera real) ----
import struct
def hdr(clase, n=0): return struct.pack("<H", n) + bytes([0x0A, 0x03, 0x00, 0x40, 0x00, clase])
def msg_knob(b, g, tag, v): return hdr(0x15, 6) + struct.pack("<I", 0) + struct.pack("<HH", b, g) + struct.pack("<I", 1) + struct.pack("<I", tag) + struct.pack("<f", v)
def msg_param(pid, v): return hdr(0x16, 5) + struct.pack("<II", 0, 1) + struct.pack("<I", pid) + struct.pack("<f", v)
def msg_tone(nombre): return hdr(0x01, 134) + nombre.ljust(24).encode() + bytes(540 - 32)
def trozos(m, n=60):                      # un mensaje partido en transferencias [len][tipo]+cuerpo (1 = inicio, 4 = continuación)
    return [struct.pack("<HH", len(m[i:i + n]), 1 if i == 0 else 4) + m[i:i + n] for i in range(0, len(m), n)]
e = B.decodificar(msg_knob(0, 3, 0x3F100003, 0.61))
ok(e["k"] == "knob" and (e["bloque"], e["grupo"], e["tag"]) == (0, 3, 0x3F100003) and abs(e["valor"] - 0.61) < 1e-6, "decodifica perilla")
e = B.decodificar(msg_param(37, -4.5)); ok(e["k"] == "param" and e["id"] == 37 and e["valor"] == -4.5 and e["flotante"], "decodifica Vol Trim (id 37)")
e = B.decodificar(msg_tone("Clean Chorus")); ok(e["k"] == "tone" and e["nombre"] == "Clean Chorus", "decodifica nombre del tone")
ok(B.decodificar(hdr(0x23))["k"] == "aviso" and B.decodificar(hdr(0x27))["clase"] == 0x27, "avisos 0x23 / 0x27")
ok(B.decodificar(hdr(0x21) + bytes(12))["k"] == "raw", "clase desconocida -> raw (se conserva)")
def msg_sw(clase, a, b, v): return hdr(clase, 4) + struct.pack("<I", 0) + struct.pack("<HHI", a, b, v)
e = B.decodificar(msg_sw(0x13, 3, 2, 1)); ok(e == {"k": "switch", "clase": 0x13, "bloque": 3, "grupo": 2, "valor": 1}, "decodifica pedal de efecto (0x13): " + str(e))
e = B.decodificar(msg_sw(0x20, 3, 0, 0)); ok(e["k"] == "switch" and e["clase"] == 0x20 and e["valor"] == 0, "decodifica Tone 2 (0x20)")
vs = B.Vivo(); vs.alimentar(trozos(msg_sw(0x13, 3, 5, 1)) + trozos(msg_sw(0x13, 3, 5, 0)) + trozos(msg_sw(0x13, 4, 5, 1)))
ok({(x["clase"], x["bloque"], x["grupo"]): x["valor"] for x in vs.instantanea(0)["switches"]} == {(19, 3, 5): 0, (19, 4, 5): 1}, "guarda el último estado de cada pedal")
flujo = trozos(msg_tone("Analog Square")) + trozos(msg_knob(0, 3, 0x3F100000, 1.0)) + trozos(msg_param(37, -7.0))
ms = B.reensamblar(flujo)
ok(len(ms) == 3 and len(ms[0]) == 540 and len(ms[1]) == 28 and len(ms[2]) == 24, "reensambla mensajes partidos: " + str([len(m) for m in ms]))
# v1.8: la escena (4104 bytes) llega en fragmentos de <=60 datos; las lecturas pueden traer varios fragmentos juntos o cortar uno por la mitad
escena = hdr(0x01, 1025) + bytes((i * 7) & 0xFF for i in range(4104 - 8))
ok(len(escena) == 4104, "fixture de escena = 4104 bytes")
fr = b"".join(trozos(escena, 60)) + b"".join(trozos(msg_knob(0, 3, 0x3F100003, 0.5)))
for tam in (64, 100, 512, 37, 7, 1):                                # distintos tamaños de lectura, incluso partiendo cabeceras
    ens = B.Ensamblador(); got = []
    for k in range(0, len(fr), tam):
        got += ens.push(fr[k:k + tam], 0.0)
    got += ens.vaciar(0.0, 5.0)
    ok(len(got) == 2 and got[0] == escena and len(got[1]) == 28, f"escena de 4104 bytes completa con lecturas de {tam}: {[len(g) for g in got]}")
ens = B.Ensamblador(); fr1 = b"".join(trozos(escena, 60))
ens.push(fr1[:1000], 0.0)
ok(ens.vaciar(0.05, 0.1) == [], "mensaje incompleto: no se parte a los 50 ms")
ok(len(ens.vaciar(0.0, 1.0)) == 1, "mensaje incompleto: se entrega tras 0.3 s de silencio")
v = B.Vivo()
v.alimentar(trozos(msg_tone("Clean Chorus")) + trozos(msg_param(37, -4.5)))
for i in range(2000):                      # ráfaga de perillas: NO debe borrar el tone ni el Vol Trim (bug de v1.1)
    v.alimentar(trozos(msg_knob(0, 3, 0x3F100003, (i % 100) / 100)))
inst = v.instantanea(0)
tipos = [x["k"] for x in inst["eventos"]]
ok("tone" in tipos and "param" in tipos, "la ráfaga de perillas no borra tones ni params: " + str(set(tipos)))
ok(inst["params"] == {37: -4.5} and inst["tones"] == ["Clean Chorus"], "estado: params y tones")
ok(len([x for x in inst["eventos"] if x["k"] == "knob"]) <= 400 and len(inst["perillas"]) == 1, "perillas acotadas, último valor por perilla")
ok(v.instantanea(v.seq)["eventos"] == [], "desde=seq no devuelve nada viejo")
est.vivo.alimentar(trozos(msg_knob(0, 3, 0x3F100003, 0.5)))
est.devs = [{"id": "fake", "name": "x"}]
s, h, b = get("/live?desde=0", "null"); j = json.loads(b)
ok(s == 200 and j["perillas"] and j["seq"] >= 1, "GET /live")
ok(json.loads(get("/status", "null")[2])["live"]["connected"] is False, "/status incluye live")
ok(get("/live?desde=0", "https://malo.example")[0] == 403, "/live rechaza origen ajeno")
sim = B.Vivo(); threading.Thread(target=sim.simular, daemon=True).start(); time.sleep(0.5); sim.parar.set()
ok(sim.conectado and 37 in sim.params and len(sim.perillas) == 7 and sim.tones[-1] == "Tone simulado", "--simular genera 7 perillas, Vol Trim y tone")

# ---- escritura (v1.5): perilla, byte a byte igual a la que manda GearBox ----
REF = bytes.fromhex("1c 00 01 00 06 00 0a 40 01 03 00 15 00 00 00 00 00 00 03 00 01 00 00 00 03 00 10 3f 9d 72 4a 3f")   # tweak3.pcapng
vref = struct.unpack("<f", REF[-4:])[0]
ok(B.armar_perilla(0, 3, 0x3F100003, vref) == REF, "la trama de perilla es idéntica a la capturada de GearBox")
def post(path, cuerpo, origin="null", cabecera=True, host=None):
    c = http.client.HTTPConnection("127.0.0.1", puerto, timeout=5)
    h = {"Host": host or f"127.0.0.1:{puerto}", "Content-Type": "application/json"}
    if origin is not None: h["Origin"] = origin
    if cabecera: h["X-Xpedal"] = "1"
    c.request("POST", path, body=json.dumps(cuerpo) if not isinstance(cuerpo, bytes) else cuerpo, headers=h)
    r = c.getresponse(); cuerpo_r = r.read()
    try: return r.status, json.loads(cuerpo_r or b"{}")
    except ValueError: return r.status, {"texto": cuerpo_r.decode("utf-8", "replace")}
K = {"bloque": 0, "grupo": 3, "tag": 0x3F100003, "valor": 0.5}
est.vivo.falso = True; est.vivo.escritura = False; est.vivo.simulados.clear(); est.vivo.t_envio = 0.0
ok(post("/knob", K)[0] == 409 and not est.vivo.simulados, "con la escritura apagada no se envía nada")
ok(post("/escritura", {"on": True}, cabecera=False)[0] == 403, "sin cabecera X-Xpedal: rechazado")
ok(post("/escritura", {"on": True}, origin="https://malo.example")[0] == 403, "POST desde un origen ajeno: rechazado")
ok(post("/escritura", {"on": True}, host="evil.example:47399")[0] == 403, "POST con Host ajeno: rechazado")
s, j = post("/escritura", {"on": True}); ok(s == 200 and j["write"]["activada"], "se activa la escritura")
s, j = post("/knob", K); ok(s == 200 and j["ok"] and est.vivo.simulados[-1] == B.armar_perilla(0, 3, 0x3F100003, 0.5), "envía la perilla Drive (trama exacta)")
time.sleep(0.01)
ok(post("/knob", dict(K, tag=0x3F200001))[0] == 409 and post("/knob", dict(K, grupo=4))[0] == 409 and post("/knob", dict(K, bloque=99))[0] == 409, "tags de tone (0x3f20…), grupo o bloque inválidos: no se envían")
time.sleep(0.01)
ok(post("/knob", dict(K, valor=1.5))[0] == 409 and post("/knob", dict(K, valor=-0.1))[0] == 409 and post("/knob", dict(K, valor="x"))[0] == 409, "valores fuera de 0..1 o no numéricos: rechazados")
time.sleep(0.01)
ok(post("/knob", dict(K, valor=float("nan")))[0] in (400, 409), "NaN rechazado")
ok(post("/knob", b"no es json")[0] == 400 and post("/knob", {"bloque": 0})[0] == 409, "JSON malo / datos incompletos")
ok(len(est.vivo.simulados) == 1, "solo se envió 1 trama en total")
# v1.6: perillas de otros bloques, bloques on/off y Dual Tone
post("/escritura", {"on": False})
s, j = post("/knob", {"bloque": 5, "grupo": 5, "tag": 0x3F010002, "valor": 0.25, "target": 1}); ok(s == 409, "con la escritura apagada nada de esto se envía")
post("/escritura", {"on": True})
s, j = post("/knob", {"bloque": 5, "grupo": 5, "tag": 0x3F010002, "valor": 0.25, "target": 1})
ok(s == 200 and est.vivo.simulados[-1] == B.armar_perilla(5, 3 + 2, 0x3F010002, 0.25, 1) and est.vivo.simulados[-1][12:16] == b"\x01\0\0\0", "perilla de Reverb (5,5) del Tone 2: trama con target 1")
ok(post("/knob", {"bloque": 5, "grupo": 5, "tag": 0x3F010002, "valor": 0.25, "target": 2})[0] == 409, "target 2 no existe")
# bloque on/off: idéntico a lo capturado en tweak4.pcapng (Gate off, Stomp on, Comp off)
R13 = lambda h: bytes.fromhex(h)
ok(B.armar_bloque(0, 2, 0) == R13("14 00 01 00 04 00 0a 40 01 03 00 13 00 00 00 00 00 00 02 00 00 00 00 00"), "trama de bloque = captura (Gate off)")
ok(B.armar_bloque(3, 2, 1) == R13("14 00 01 00 04 00 0a 40 01 03 00 13 00 00 00 00 03 00 02 00 01 00 00 00"), "trama de bloque = captura (Stomp on)")
ok(B.armar_bloque(0, 5, 0) == R13("14 00 01 00 04 00 0a 40 01 03 00 13 00 00 00 00 00 00 05 00 00 00 00 00"), "trama de bloque = captura (Comp off)")
s, j = post("/bloque", {"slot": 3, "grupo": 2, "valor": 1}); ok(s == 200 and est.vivo.simulados[-1] == B.armar_bloque(3, 2, 1), "POST /bloque envía")
ok(post("/bloque", {"slot": 3, "grupo": 2, "valor": 2})[0] == 409 and post("/bloque", {"slot": 30, "grupo": 2, "valor": 1})[0] == 409 and post("/bloque", {"slot": 3, "grupo": 4, "valor": 1})[0] == 409 and post("/bloque", {"slot": 3, "grupo": 2, "valor": True})[0] == 409, "bloque: valores fuera de rango rechazados")
ok(B.armar_ajuste(1, 36, 1) == R13("18 00 01 00 05 00 0a 40 01 03 00 16 01 00 00 00 00 00 00 00 24 00 00 00 01 00 00 00"), "trama de Dual Tone = captura (tweak4)")
s, j = post("/dual", {"on": True}); ok(s == 200 and est.vivo.simulados[-1] == B.armar_ajuste(1, 36, 1), "POST /dual on")
s, j = post("/dual", {"on": False}); ok(s == 200 and est.vivo.simulados[-1] == B.armar_ajuste(1, 36, 0), "POST /dual off")
# v1.7: FX Loop antes del amp (slot 12), umbral del Gate en dB, bitácora
s, j = post("/bloque", {"slot": 12, "grupo": 2, "valor": 1}); ok(s == 200, "FX Loop PRE (slot 12) se puede encender/apagar")
s, j = post("/knob", {"bloque": 12, "grupo": 2, "tag": 0x3F000001, "valor": 0.5}); ok(s == 200, "perilla del FX Loop PRE")
s, j = post("/knob", {"bloque": 0, "grupo": 2, "tag": 0x3F000000, "valor": -58.0}); ok(s == 200 and est.vivo.simulados[-1] == B.armar_perilla(0, 2, 0x3F000000, -58.0), "umbral del Gate en dB")
ok(post("/knob", {"bloque": 0, "grupo": 2, "tag": 0x3F000000, "valor": -120.0})[0] == 409 and post("/knob", {"bloque": 0, "grupo": 2, "tag": 0x3F000000, "valor": 3.0})[0] == 409, "Gate fuera de -96..0 rechazado")
ok(post("/knob", {"bloque": 4, "grupo": 5, "tag": 0x3F100000, "valor": -58.0})[0] == 409, "-58 en otra perilla sigue rechazado")
d = json.loads(get("/diag", "null")[2])["escrituras"]
ok(len(d) >= 5 and d[-1]["ok"] is False and d[-1]["tipo"] == "perilla" and any(x["ok"] and x["tipo"] == "bloque" for x in d), "/diag lista los intentos (aceptados y rechazados)")
est.vivo._registrar({"k": "knob", "bloque": 5, "grupo": 5, "tag": 0x3F010002, "valor": 0.3})
d2 = est.vivo.diagnostico(); ok(all(x["eco"] in (None, False, True) for x in d2), "diagnóstico con eco calculable")
post("/escritura", {"on": False})
post("/escritura", {"on": True})
s, j = post("/escritura", {"on": False}); ok(s == 200 and not j["write"]["activada"], "se apaga la escritura")
ok(post("/knob", K)[0] == 409, "apagada otra vez: no envía")
ok("perilla" in json.loads(get("/status", "null")[2])["write"]["formatos"], "/status informa los formatos permitidos")
v2 = B.Vivo(); ok(v2.activar_escritura(True)[0] is False, "sin pedalera no se puede activar la escritura")
v2.conectado = True; v2.escritura = True; v2.dev = None
ok(v2.enviar_perilla(0, 3, 0x3F100003, 0.5)[0] is False and v2.escritura is False, "si se pierde el dispositivo, la escritura se apaga sola")
class DevFalso:
    def __init__(self): self.sal = []; self.ctrl = []
    def write(self, ep, d, timeout=0): self.sal.append((ep, bytes(d)))
    def ctrl_transfer(self, *a, **k): self.ctrl.append(a); return 3
v3 = B.Vivo(); df = DevFalso(); v3.dev, v3.conectado = df, True; v3.activar_escritura(True)
ok(v3.enviar_perilla(0, 3, 0x3F100003, vref)[0] and df.sal == [(0x01, REF)] and len(df.ctrl) == 2, "USB real (falso): saludo una vez y trama al EP 0x01")
time.sleep(0.01); v3.enviar_perilla(0, 3, 0x3F100003, 0.2); ok(len(df.ctrl) == 2 and len(df.sal) == 2, "el saludo no se repite")


# ---- v1.8: cadena (0x12), lectura de la escena (0x00 / 0x21), cambio de modelo (0x04); bytes copiados de chain1.pcapng (GearBox, 2026-12-03) ----
FX = os.path.join(os.path.dirname(__file__), "fixtures")
ok(B.VERSION == "1.9.10", "versión 1.9.10")
ok(B.armar_mover(0, (3, 5), (4, 2)) == bytes.fromhex("14 00 01 00 04 00 0a 40 01 03 00 12 00 00 00 00 03 00 05 00 04 00 02 00"), "trama 0x12 Mod después -> antes = captura")
ok(B.armar_mover(0, (4, 2), (3, 5)) == bytes.fromhex("14 00 01 00 04 00 0a 40 01 03 00 12 00 00 00 00 04 00 02 00 03 00 05 00"), "trama 0x12 Mod antes -> después = captura")
ok(B.armar_mover(0, (4, 5), (5, 2)) == bytes.fromhex("14 00 01 00 04 00 0a 40 01 03 00 12 00 00 00 00 04 00 05 00 05 00 02 00"), "trama 0x12 Delay después -> antes = captura")
ok(B.armar_leer(0xFFFFFFFF) == bytes.fromhex("0c 00 01 00 02 00 0a 40 01 03 00 00 ff ff ff ff"), "trama de lectura del tone en edición")
ok(B.armar_consulta(3) == bytes.fromhex("0c 00 01 00 02 00 0a 40 01 03 00 21 03 00 00 00"), "trama de consulta 0x21 (tone seleccionado)")
reg = open(os.path.join(FX, "chain1_tone_cargado.bin"), "rb").read()
fr = B.armar_tone(0, reg)
ok(len(reg) == 2048 and len(fr) == 9 and [len(f) for f in fr] == [256] * 8 + [48], "tone: 9 fragmentos (8 de 252 + 1 de 44 datos)")
ok(fr[0][:4] == b"\xfc\x00\x01\x00" and all(f[2] == 4 for f in fr[1:]) and fr[-1][0] == 44, "tone: primer fragmento tipo 1, el resto tipo 4")
cuerpo = b"".join(f[4:] for f in fr)
ok(cuerpo[:12] == bytes.fromhex("02 02 0a 40 01 03 00 04 00 00 00 00") and cuerpo[12:] == reg, "tone: cuerpo = cabecera de GearBox + registro tal cual")
ok(B.armar_tone(1, reg)[0][12:16] == b"\x01\0\0\0", "tone: n = 1 para el Tone 2")
# lo que contesta la pedalera
lec = open(os.path.join(FX, "chain1_lectura.bin"), "rb").read()
ok(len(lec) == 4104 and B.decodificar(lec)["k"] == "escena", "la respuesta de 4104 bytes se reconoce como escena")
ok(B.decodificar(bytes.fromhex("04000a0301400022000000000300000001000000")) == {"k": "consulta", "arg": 3, "valor": 1}, "respuesta 0x22: tone seleccionado")
ok(B.decodificar(bytes.fromhex("02000a030140000300000000")) == {"k": "ack", "estado": 0}, "acuse 0x03 de un tone cargado")
vv = B.Vivo(); vv.alimentar(trozos(lec, 252) + trozos(bytes.fromhex("04000a0301400022000000000300000001000000")))
ok(vv.escena and vv.escena["t1"] == lec[8:2056] and vv.escena["t2"] == lec[2056:] and vv.tone_sel == 1 and vv.escena_seq == 1, "la escena y el tone seleccionado se guardan")
# mover por HTTP (el auxiliar simulado)
est.vivo.falso = True; est.vivo.escritura = False; est.vivo.simulados.clear(); est.vivo.t_envio = 0.0
MV = {"target": 0, "de": [3, 5], "a": [4, 2]}
ok(post("/mover", MV)[0] == 409 and not est.vivo.simulados, "con la escritura apagada no se mueve nada")
post("/escritura", {"on": True})
s, j = post("/mover", MV); ok(s == 200 and j["ok"] and est.vivo.simulados[-1] == B.armar_mover(0, (3, 5), (4, 2)), "POST /mover envía la trama 0x12")
time.sleep(0.01)
s, j = post("/mover", {"target": 0, "de": [5, 3], "a": [2, 4]}); ok(s == 409 and len(est.vivo.simulados) == 1, "un movimiento que no es de la tabla se rechaza")
time.sleep(0.01)
ok(post("/mover", {"target": 0, "de": [3, 5], "a": [4, 3]})[0] == 409 and post("/mover", {"target": 2, "de": [3, 5], "a": [4, 2]})[0] == 409 and post("/mover", {"target": 0, "de": "x", "a": [4, 2]})[0] in (400, 409) and post("/mover", {"target": 0})[0] == 409, "mover: pares/target/datos malos rechazados")
time.sleep(0.01)
ok(post("/mover", {"target": 0, "de": [7, 2], "a": [0, 5]})[0] == 409, "el Comp (posición sin confirmar) no se mueve")
time.sleep(0.01)
s, j = post("/mover", {"target": 1, "de": [6, 2], "a": [5, 5]}); ok(s == 200 and est.vivo.simulados[-1] == B.armar_mover(1, (6, 2), (5, 5)), "Reverb antes -> después (Tone 2)")
# tone por HTTP
rb64 = base64.b64encode(reg).decode()
time.sleep(0.01)
n0 = len(est.vivo.simulados)
s, j = post("/tone", {"n": 0, "rec": rb64}); ok(s == 200 and j["ok"] and len(est.vivo.simulados) == n0 + 1 and est.vivo.simulados[-1] == b"".join(B.armar_tone(0, reg)), "POST /tone envía los 9 fragmentos")
ok(post("/tone", {"n": 2, "rec": rb64})[0] == 409 and post("/tone", {"n": 0, "rec": base64.b64encode(reg[:100]).decode()})[0] == 409 and post("/tone", {"n": 0, "rec": "!!!"})[0] == 409, "tone: n/tamaño/base64 malos rechazados")
ok(post("/tone", {"n": 0, "rec": base64.b64encode(bytes(2048)).decode()})[0] == 409, "un registro vacío (ceros) no se manda a la pedalera")
ok(post("/tone", {"n": 0, "rec": base64.b64encode(bytes([200]) * 2048).decode()})[0] == 409, "un registro sin nombre legible no se manda")
post("/escritura", {"on": False})
n0 = len(est.vivo.simulados)
ok(post("/tone", {"n": 0, "rec": rb64})[0] == 409 and len(est.vivo.simulados) == n0, "con la escritura apagada /tone no manda nada")
# leer NO exige escritura (no cambia nada en la pedalera), y entrega los dos registros
est.vivo.escena = {"seq": 1, "t": 0.0, "t1": lec[8:2056], "t2": lec[2056:]}; est.vivo.tone_sel = 1
est.vivo.simulados.clear(); est.vivo.t_envio = 0.0
s, j = post("/escena", {})
ok(s == 200 and j["ok"] and base64.b64decode(j["t1"]) == lec[8:2056] and base64.b64decode(j["t2"]) == lec[2056:] and j["sel"] == 1 and list(est.vivo.simulados) == [B.armar_leer(0xFFFFFFFF)], "POST /escena lee el tone en edición sin activar la escritura")
s, j = post("/escena", {"idx": 5}); ok(s == 200 and est.vivo.simulados[-1] == B.armar_leer(5), "POST /escena con idx = leer ese canal")
time.sleep(0.01)
ok(post("/escena", {"idx": 128})[0] == 409 and post("/escena", {"idx": -1})[0] == 409 and post("/escena", {"idx": "a"})[0] == 409, "leer: canal fuera de 0..127 rechazado")
ok(post("/escena", {}, cabecera=False)[0] == 403 and post("/escena", {}, origin="https://malo.example")[0] == 403, "leer: mismo control de origen que escribir")
# USB real (falso): los fragmentos van en transferencias separadas y las lecturas no tocan el contador de escrituras
v4 = B.Vivo(); df4 = DevFalso(); v4.dev, v4.conectado = df4, True; v4.activar_escritura(True)
ok(v4.enviar_tone(0, reg, espera=0.05)[0] and [len(d) for _, d in df4.sal] == [256] * 8 + [48] and all(ep == 1 for ep, _ in df4.sal), "USB: el tone sale en 9 transferencias al EP 0x01")
df4.sal.clear(); v4.escritura = False; en0 = v4.enviados
ok(v4.leer(0xFFFFFFFF, espera=0.05)[0] is None and df4.sal == [(1, B.armar_leer(0xFFFFFFFF))] and v4.enviados == en0 and v4.lecturas == 1, "USB: la lectura sale con la escritura apagada y no cuenta como escritura")
v5 = B.Vivo(); df5 = DevFalso(); v5.dev, v5.conectado = df5, True
th = threading.Thread(target=lambda: (time.sleep(0.08), v5.alimentar(trozos(lec, 252)))); th.start()
esc, msg = v5.leer(0xFFFFFFFF, espera=1.0); th.join()
ok(esc is not None and esc["t1"] == lec[8:2056], "leer espera la respuesta de la pedalera y la entrega")
v6 = B.Vivo(); v6.escritura = True; v6.conectado = True; v6.dev = DevFalso()
th = threading.Thread(target=lambda: (time.sleep(0.05), v6.alimentar(trozos(bytes.fromhex("04000a0300400013000000000400020001000000"))))); th.start()
r = v6.enviar_mover(0, (3, 5), (4, 2), espera=1.0); th.join()
ok(r == (True, "", True), "mover: la respuesta 0x13 de la pedalera con la posición nueva lo confirma: " + str(r))
ok(v6.enviar_mover(0, (4, 5), (5, 2), espera=0.05) == (True, "", None), "mover: sin respuesta de la pedalera queda sin confirmar (None)")
v7 = B.Vivo(); v7.escritura = True; v7.conectado = True; v7.dev = DevFalso()
th = threading.Thread(target=lambda: (time.sleep(0.05), v7.alimentar(trozos(bytes.fromhex("02000a030140000300000000"))))); th.start()
r = v7.enviar_tone(0, reg, espera=1.0); th.join()
ok(r == (True, "", True), "tone: el acuse 0x03 con estado 0 lo confirma: " + str(r))

# ---- v1.9: GUARDAR un canal (PUT de GearBox, store1.pcapng) ----
ok(B.etiqueta_canal(126) == "32C" and B.etiqueta_canal(0) == "1A" and B.etiqueta_canal(127) == "32D" and B.etiqueta_canal(5) == "2B", "etiqueta de canal 0..127 -> 1A..32D")
t1g, t2g = reg, bytes(reg[:16]) + bytes(2032)
fg = B.armar_guardar(126, t1g, t2g); cg = b"".join(f[4:] for f in fg)
ok(len(cg) == 4108 and cg[:12] == bytes.fromhex("02 04 0a 40 01 03 00 02 7e 00 00 00") and cg[12:2060] == t1g and cg[2060:] == t2g, "guardar: cuerpo = 0x02 + idx + Tone 1 + Tone 2 (4108 bytes)")
ok([len(f) for f in fg] == [256] * 16 + [80] and fg[0][2] == 1 and all(f[2] == 4 for f in fg[1:]) and fg[-1][0] == 76, "guardar: 16 fragmentos de 252 + 1 de 76")
ok(B.decodificar(bytes.fromhex("02000a030240000300000000")) == {"k": "ack", "estado": 0}, "el acuse del PUT (clase 0x03, estado 0) se reconoce")
# flujo completo contra una pedalera de mentira: preparar (respaldo) -> guardar (token + etiqueta) -> acuse -> verificación
import glob as _g
def pedal_guardar(estado_ack="00000000", verifica=True):
    v = B.Vivo(); v.conectado = True; v.escritura = True; v.dev = DevFalso()
    v.escena = {"seq": 0, "t": 0.0, "t1": bytes(lec[8:2056]), "t2": bytes(lec[2056:])}
    return v
vg = pedal_guardar()
vg.leer = lambda idx=0, espera=2.0: ({"t1": lec[8:2056], "t2": lec[2056:], "seq": 1}, "")          # lectura del canal de destino
info, msg = vg.preparar_guardado(126, tmp)
ok(info and info["etiqueta"] == "32C" and len(info["token"]) == 16 and os.path.getsize(info["respaldo"]) == 4096 and open(info["respaldo"], "rb").read() == lec[8:4104], "preparar: respaldo de 4096 bytes del canal tal como está en la pedalera: " + str(msg))
ok(B.nombre_registro(lec[8:2056]) == info["tone1"], "preparar: dice el nombre actual del Tone 1")
ok(vg.dev.sal == [] , "preparar no escribe nada en la pedalera")
ok(vg.guardar(126, t1g, t2g, "x" * 16, "32C")[0] is False and vg.dev.sal == [], "guardar con un testigo que no es: rechazado, nada sale")
info, _ = vg.preparar_guardado(126, tmp)
ok(vg.guardar(126, t1g, t2g, info["token"], "32D")[0] is False and vg.dev.sal == [], "guardar con la etiqueta de otro canal: rechazado")
info, _ = vg.preparar_guardado(126, tmp)
ok(vg.guardar(125, t1g, t2g, info["token"], "32B")[0] is False and vg.dev.sal == [], "el testigo de un canal no sirve para otro")
info, _ = vg.preparar_guardado(126, tmp)
ok(vg.guardar(126, t1g, t2g, info["token"], "32C", ahora=time.time() + 200)[0] is False and vg.dev.sal == [], "el testigo caduca a los 3 minutos")
info, _ = vg.preparar_guardado(126, tmp); vg.escritura = False
ok(vg.guardar(126, t1g, t2g, info["token"], "32C")[0] is False and vg.dev.sal == [], "con la escritura apagada no guarda")
vg.escritura = True
info, _ = vg.preparar_guardado(126, tmp)
vg.guardar(126, t1g, t2g, info["token"], "32B")                                                   # intento fallido: gasta el testigo
ok(vg.guardar(126, t1g, t2g, info["token"], "32C")[0] is False and vg.dev.sal == [], "el testigo es de un solo uso (tras un intento ya no sirve)")
info, _ = vg.preparar_guardado(126, tmp)
ok(vg.guardar(126, bytes(2048), t2g, info["token"], "32C")[0] is False and vg.dev.sal == [], "un Tone 1 vacío no se guarda")
info, _ = vg.preparar_guardado(126, tmp)
th = threading.Thread(target=lambda: (time.sleep(0.05), vg.alimentar(trozos(bytes.fromhex("02000a030240000300000000"))))); th.start()
vg.leer = lambda idx=0, espera=2.0: ({"t1": t1g, "t2": t2g, "seq": 2}, "")                          # la relectura devuelve lo guardado
r = vg.guardar(126, t1g, t2g, info["token"], "32C", espera=1.0); th.join()
ok(r[0] and r[2] == {"confirmado": True, "verificado": True} and b"".join(d for _, d in vg.dev.sal) == b"".join(fg), "guardar: sale el PUT completo, la pedalera lo confirma (0x03/0) y la relectura coincide: " + str(r))
info, _ = vg.preparar_guardado(126, tmp)
r = vg.guardar(126, t1g, t2g, info["token"], "32C", espera=0.1)
ok(r[0] is False and r[2].get("confirmado") is False, "sin acuse de la pedalera no se da por guardado: " + str(r))
info, _ = vg.preparar_guardado(126, tmp)
th = threading.Thread(target=lambda: (time.sleep(0.05), vg.alimentar(trozos(bytes.fromhex("02000a030240000300000001"))))); th.start()
r = vg.guardar(126, t1g, t2g, info["token"], "32C", espera=1.0); th.join()
ok(r[0] is False and "rechaz" in r[1], "acuse con estado distinto de 0: se informa como rechazado: " + str(r))
vg.leer = lambda idx=0, espera=2.0: (None, "la pedalera no contestó a la lectura")
ok(vg.preparar_guardado(126, tmp)[0] is None, "si no se puede leer el canal de destino, no hay respaldo ni testigo: no se guarda")
ok(B.Vivo().preparar_guardado(200, tmp)[0] is None and B.Vivo().preparar_guardado(-1, tmp)[0] is None, "canal fuera de 0..127 rechazado")
# por HTTP (auxiliar simulado)
est.vivo.falso = True; est.vivo.escritura = False; est.vivo.simulados.clear(); est.vivo.t_envio = 0.0
est.vivo.escena = {"seq": 1, "t": 0.0, "t1": lec[8:2056], "t2": lec[2056:]}
t1b, t2b = base64.b64encode(t1g).decode(), base64.b64encode(t2g).decode()
s, j = post("/guardar/preparar", {"idx": 126}); ok(s == 200 and j["ok"] and j["etiqueta"] == "32C" and os.path.exists(j["respaldo"]), "POST /guardar/preparar entrega testigo y respaldo")
tok = j["token"]
ok(post("/guardar", {"idx": 126, "t1": t1b, "t2": t2b, "token": tok, "confirmar": "32C"})[0] == 409 and not any(len(x) > 1000 for x in est.vivo.simulados), "POST /guardar con la escritura apagada: no manda nada")
post("/escritura", {"on": True}); s, j = post("/guardar/preparar", {"idx": 126}); tok = j["token"]
ok(post("/guardar", {"idx": 126, "t1": t1b, "t2": t2b, "token": tok, "confirmar": "1A"})[0] == 409, "POST /guardar con otra etiqueta: rechazado")
s, j = post("/guardar/preparar", {"idx": 126}); tok = j["token"]
s, j = post("/guardar", {"idx": 126, "t1": t1b, "t2": t2b, "token": tok, "confirmar": "32C"})
ok(s == 200 and j["ok"] and est.vivo.simulados[-1] == b"".join(B.armar_guardar(126, t1g, t2g)), "POST /guardar manda el PUT completo")
ok(post("/guardar", {"idx": 126, "t1": "!!!", "t2": t2b, "token": tok, "confirmar": "32C"})[0] == 409 and post("/guardar", {"idx": 126})[0] == 409, "POST /guardar con datos malos o incompletos: rechazado")
ok(post("/guardar/preparar", {"idx": 126}, cabecera=False)[0] == 403 and post("/guardar", {"idx": 126}, origin="https://malo.example")[0] == 403, "guardar: mismo control de origen que escribir")
post("/escritura", {"on": False})

ok(B.decodificar(bytes.fromhex("02000a030040002706000000")) == {"k": "aviso", "clase": 39, "hex": "02000a030040002706000000", "idx": 6}, "aviso 0x27: trae el canal seleccionado (6 = 2C)")
ok(B.decodificar(bytes.fromhex("01000a0300400023"))["k"] == "aviso" and "idx" not in B.decodificar(bytes.fromhex("01000a0300400023")), "aviso 0x23: sin canal")
# v1.9.1: cargar/seleccionar un canal en la pedalera (clase 0x27)
ok(B.armar_cargar_canal(126) == bytes.fromhex("0c 00 01 00 02 00 0a 40 01 03 00 27 7e 00 00 00"), "trama de cargar canal (0x27) con el índice de canal")
est.vivo.simulados.clear(); est.vivo.t_envio = 0.0; est.vivo.escritura = False
ok(post("/canal", {"idx": 5})[0] == 409 and not est.vivo.simulados, "cargar canal con la escritura apagada: no manda nada")
post("/escritura", {"on": True}); time.sleep(0.01)
s, j = post("/canal", {"idx": 5}); ok(s == 200 and j["ok"] and est.vivo.simulados[-1] == B.armar_cargar_canal(5), "POST /canal manda la trama 0x27")
ok(post("/canal", {"idx": 128})[0] == 409 and post("/canal", {"idx": -1})[0] == 409 and post("/canal", {"idx": "a"})[0] == 409 and post("/canal", {})[0] == 409, "cargar canal: fuera de 0..127 o incompleto, rechazado")
ok(post("/canal", {"idx": 5}, cabecera=False)[0] == 403, "cargar canal: mismo control de origen")
post("/escritura", {"on": False})

# ---- un solo programa: sirve la interfaz y se cierra solo ----
s, h, b = get("/", None)
ok(s == 200 and h.get("Content-Type", "").startswith("text/html") and b"My Xpedal" in b and b"pollVivo" in b, "GET / entrega la interfaz con la franja EN VIVO")
ok(get("/index.html", None)[0] == 200, "GET /index.html")
ok(get("/", None, host="evil.example:47399")[0] == 403, "la interfaz tampoco se sirve a un Host ajeno")
e2 = B.Estado(tmp, "POD X3-*.x3m", "", True)
t0 = e2.inicio
ok(not e2.debe_cerrar(t0 + 10) and e2.debe_cerrar(t0 + B.GRACIA_ARRANQUE + 1), "si nadie abre la página, se cierra tras la gracia de arranque")
e2.tocar(); u = e2.ultimo
ok(not e2.debe_cerrar(u + 30) and e2.debe_cerrar(u + B.GRACIA_CIERRE + 1), "tras usarlo, se cierra unos minutos después de cerrar la ventana")
srv.shutdown()
print(f"{bad} FALLAS" if bad else "BRIDGE OK")
sys.exit(1 if bad else 0)
