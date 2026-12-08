#!/usr/bin/env python3
"""My Xpedal — auxiliar local.

Hace dos cosas, solo en TU computadora (escucha únicamente en 127.0.0.1):
  1. Avisa si la pedalera Line 6 está conectada por USB (busca el fabricante Line 6, VID 0x0E41).
  2. Entrega a My Xpedal el respaldo .x3m más reciente que GearBox guardó en tu carpeta.

  3. (v1.1) LECTURA EN VIVO: si la pedalera usa el driver WinUSB (Zadig), lee por USB (EP 0x81) los avisos que manda
     la pedalera al mover perillas o cambiar de tone y los entrega a My Xpedal en /live. SOLO LEE: no envía nada.
El .x3m sigue siendo una COPIA guardada; lo en vivo son los cambios que ocurren mientras el auxiliar está abierto.
Requiere Python 3.8+; la lectura en vivo necesita además:  python -m pip install --user pyusb libusb-package
Uso:  python xpedal_bridge.py   (Ctrl+C para cerrar)
"""
import argparse, base64, collections, glob, json, os, platform, re, secrets, shutil, struct, subprocess, sys, threading, time, webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import quote

VERSION = "1.9.11"
PORT = 47321
LINE6_VID = "0E41"
LINE6_VID_INT, X3LIVE_PID_INT = 0x0E41, 0x414B
EP_CTRL_IN = 0x81      # interfaz 1, bulk de control (la 0 es audio isócrono)
EP_CTRL_OUT = 0x01     # v1.5: el mismo canal, sentido PC -> pedalera (ESCRITURA, apagada hasta que el usuario la active)

# ---- Escritura (v1.5) ---------------------------------------------------------------------------
# Formato copiado byte a byte de las capturas de GearBox (tweak3.pcapng). Perilla de efecto, clase 0x15, 32 bytes:
#   1c 00 01 00 | 06 00 0a 40 | 01 03 00 15 | target u32 (0) | bloque u16, grupo u16 | flag u32 (1 = float) | tag u32 | valor float32
# "bloque, grupo" = slot y grupo del bloque en el tone (los mismos números del .x3m: amp = 0,3; reverb después del amp = 5,5).
# Solo cambia el tone EN EDICIÓN de la pedalera (no hace STORE): recargar el tone lo restaura.
# v1.6: se pueden mover las perillas de TODOS los bloques del tone (no solo Drive) y encender/apagar bloques; el programa manda siempre
#   el (slot, grupo) real del bloque en el tone abierto (los números del .x3m). Lo que se acepta está acotado a lo que GearBox manda:
#   - perilla (clase 0x15): bloque 0..11, grupo 2/3/5, tag 0x3f00xxxx..0x3f1fxxxx (los 0x3f20xxxx son campos del tone, NO perillas), valor 0..1, target 0/1 (Tone 1/2).
#   - bloque encendido/apagado (clase 0x13, 24 bytes): 14 00 01 00 | 04 00 0a 40 | 01 03 00 13 | target u32 | slot u16, grupo u16 | valor u32 (0/1).
#       Verificado contra tweak4.pcapng: Gate (0,2), Wah (2,2), Stomp (3,2), Mod (4,2), Delay (5,2), Amp (0,3), Cab (1,3), Comp (0,5), EQ (4,3), Reverb post (5,5).
#   - ajuste entero (clase 0x16, 28 bytes): solo id 36 = Dual Tone (GearBox mandó target 1, valor 1 al activarlo; el 0 para apagar es lo esperable, por confirmar).
# Todo cambia solo el tone EN EDICIÓN de la pedalera (sin STORE): recargar el tone lo restaura.
AJUSTES_ESCRIBIBLES = {36: (0, 1)}                    # id -> valores permitidos (Dual Tone)
MIN_INTERVALO_ENVIO = 0.004                           # s; si llegan más rápido, el auxiliar espera (no manda ráfagas a la pedalera)


def armar_perilla(bloque, grupo, tag, valor, target=0):
    return (b"\x1c\x00\x01\x00" + b"\x06\x00\x0a\x40" + b"\x01\x03\x00\x15" + struct.pack("<I", target)
            + struct.pack("<HH", bloque, grupo) + struct.pack("<I", 1) + struct.pack("<I", tag) + struct.pack("<f", valor))


def armar_bloque(slot, grupo, valor, target=0):
    return (b"\x14\x00\x01\x00" + b"\x04\x00\x0a\x40" + b"\x01\x03\x00\x13" + struct.pack("<I", target)
            + struct.pack("<HH", slot, grupo) + struct.pack("<I", valor))


def armar_ajuste(target, ident, valor):
    return (b"\x18\x00\x01\x00" + b"\x05\x00\x0a\x40" + b"\x01\x03\x00\x16" + struct.pack("<I", target)
            + struct.pack("<I", 0) + struct.pack("<I", ident) + struct.pack("<I", valor))


# ---- v1.8: orden de la cadena, lectura de la escena y carga de un tone (formatos medidos en chain1.pcapng, GearBox 2026-12-03) ----------
#   0x12  mover un bloque entre ANTES/DESPUÉS del amp: 14 00 01 00 | 04 00 0a 40 | 01 03 00 12 | target u32 | slot_de u16, grupo_de u16 | slot_a u16, grupo_a u16
#         la pedalera contesta IN 0x13 (target 0 | slot_nuevo, grupo_nuevo | encendido): sirve de confirmación.
#   0x00  leer: 0c 00 01 00 | 02 00 0a 40 | 01 03 00 00 | idx u32  (0xFFFFFFFF = el tone en EDICIÓN; 0..127 = ese canal). Contesta IN 0x01 de 4104 bytes:
#         8 de cabecera + registro del Tone 1 (2048) + registro del Tone 2 (2048), el mismo formato de los registros del .x3m.
#   0x21  consulta (solo lectura): arg 3 -> IN 0x22 [0 | 3 | tone seleccionado 0/1].
#   0x04  cargar un tone completo en edición (cambio de modelo): 02 02 0a 40 | 01 03 00 04 | n u32 (0 = Tone 1, 1 = Tone 2) + registro de 2048 bytes,
#         partido en fragmentos de 252 bytes (el primero tipo 1, los demás tipo 4). Contesta IN 0x03 con estado 0.
FRAG = 252
ESCENA_BYTES = 8 + 2 * 2048                           # respuesta a una lectura: cabecera + registro Tone 1 + registro Tone 2
LEER_EDICION = 0xFFFFFFFF
# pares (slot, grupo) de la cadena de fábrica: bloque -> (antes del amp, después del amp). Mod y Delay están CONFIRMADOS con GearBox; el resto es la misma
# tabla del editor (POS de core.js) y la confirmación la da la propia pedalera (su respuesta 0x13 con la posición nueva).
MOVER_PARES = {"mod": ((4, 2), (3, 5)), "delay": ((5, 2), (4, 5)), "reverb": ((6, 2), (5, 5)), "vol": ((1, 2), (2, 5)), "fxloop": ((12, 2), (9, 5))}
MOVER_CONFIRMADOS = {"mod", "delay"}
MOVER_VALIDOS = {}
for _nm, (_pre, _post) in MOVER_PARES.items():
    MOVER_VALIDOS[(_pre, _post)] = _nm
    MOVER_VALIDOS[(_post, _pre)] = _nm


def armar_mover(target, de, a):
    """de, a = (slot, grupo)."""
    return (b"\x14\x00\x01\x00" + b"\x04\x00\x0a\x40" + b"\x01\x03\x00\x12" + struct.pack("<I", target)
            + struct.pack("<HH", de[0], de[1]) + struct.pack("<HH", a[0], a[1]))


def armar_leer(idx):
    return b"\x0c\x00\x01\x00" + b"\x02\x00\x0a\x40" + b"\x01\x03\x00\x00" + struct.pack("<I", idx)


def armar_cargar_canal(idx):
    """v1.9.1: clase 0x27 = cargar/seleccionar el canal idx (lo que GearBox manda al hacer doble clic en la letra de un canal; visto en store1.pcapng)."""
    return b"\x0c\x00\x01\x00" + b"\x02\x00\x0a\x40" + b"\x01\x03\x00\x27" + struct.pack("<I", idx)


def armar_consulta(arg):
    return b"\x0c\x00\x01\x00" + b"\x02\x00\x0a\x40" + b"\x01\x03\x00\x21" + struct.pack("<I", arg)


def fragmentar(cuerpo):
    """Cuerpo de un mensaje -> lista de tramas [largo][0][tipo][0] + datos (tipo 1 = primera, 4 = continuación), de a 252 bytes."""
    out = []
    for i in range(0, max(len(cuerpo), 1), FRAG):
        fr = cuerpo[i:i + FRAG]
        out.append(bytes([len(fr), 0, 1 if i == 0 else 4, 0]) + fr)
    return out


def armar_tone(n, registro):
    """Lista de tramas que cargan `registro` (2048 bytes) como Tone n+1 en edición."""
    cuerpo = b"\x02\x02\x0a\x40" + b"\x01\x03\x00\x04" + struct.pack("<I", n) + bytes(registro)
    return fragmentar(cuerpo)


# v1.9: GUARDAR un canal (PUT de GearBox, capturado en store1.pcapng): UN mensaje clase 0x02 = índice de canal + Tone 1 + Tone 2 completos (4108 bytes),
#   en fragmentos de 252; la pedalera contesta IN 0x03 con estado 0. Esto SÍ escribe en la memoria permanente de la pedalera: solo con respaldo previo del
#   canal, confirmación con el nombre del canal y el testigo de «preparar» (ver Vivo.preparar_guardado / Vivo.guardar).
def etiqueta_canal(idx):
    """0..127 -> '1A'..'32D'."""
    return "%d%s" % (idx // 4 + 1, "ABCD"[idx % 4])


def armar_guardar(idx, r1, r2):
    cuerpo = struct.pack("<H", 1026) + b"\x0a\x40" + b"\x01\x03\x00\x02" + struct.pack("<I", idx) + bytes(r1) + bytes(r2)
    return fragmentar(cuerpo)


def nombre_registro(reg):
    return bytes(reg[:16]).split(b"\0")[0].decode("ascii", "replace").rstrip()


def _entero(x, lo, hi):
    return isinstance(x, int) and not isinstance(x, bool) and lo <= x <= hi


# Rangos que no son 0..1: el umbral del Gate (bloque 0, grupo 2, tag 0x3f000000) está guardado en dB en el .x3m (-96..0).
RANGOS_ESPECIALES = {(0, 2, 0x3F000000): (-96.0, 0.0)}
MAX_SLOT = 15                                         # el FX Loop antes del amp está en el slot 12


def perilla_valida(bloque, grupo, tag, valor, target=0):
    """(ok, mensaje). Acepta solo perillas con forma de las que manda GearBox."""
    if not (_entero(bloque, 0, MAX_SLOT) and grupo in (2, 3, 5) and _entero(target, 0, 1)):
        return False, "bloque/grupo/tone fuera de lo permitido"
    if not (_entero(tag, 0, 0xFFFFFFFF) and (tag >> 24) == 0x3F and ((tag >> 16) & 0xFF) < 0x20 and (tag & 0xFFFF) < 0x40):
        return False, "ese parámetro no es una perilla"
    lo, hi = RANGOS_ESPECIALES.get((bloque, grupo, tag), (0.0, 1.0))
    if not isinstance(valor, (int, float)) or isinstance(valor, bool) or valor != valor or not (lo <= valor <= hi):
        return False, "valor fuera de %g..%g" % (lo, hi)
    return True, ""


X3M_SIZE = 16 + 256 * 2048
ORIGENES = {"null",                                         # página abierta con doble clic (file://)
            "https://x3live-pedal.nerymatiasbarillascruz.workers.dev"}
LOCAL_RE = re.compile(r"^http://(localhost|127\.0\.0\.1)(:\d+)?$")


# ---- Detección de la pedalera -------------------------------------------------------------------
def parse_windows(out):
    """Líneas 'InstanceId|FriendlyName' (PowerShell) -> lista de dispositivos Line 6."""
    devs = []
    for ln in out.splitlines():
        if f"VID_{LINE6_VID}" in ln.upper():
            iid, _, name = ln.partition("|")
            devs.append({"id": iid.strip(), "name": name.strip()})
    return devs


def parse_mac(out):
    devs, name = [], ""
    for ln in out.splitlines():
        if ln.strip().endswith(":") and not ln.startswith("        "):
            name = ln.strip().rstrip(":")
        low = ln.lower()
        if "vendor id" in low and ("0x" + LINE6_VID.lower()) in low:
            devs.append({"id": "VID_" + LINE6_VID, "name": name})
    return devs


def parse_lsusb(out):
    devs = []
    for ln in out.splitlines():
        m = re.search(r"ID ([0-9a-f]{4}):([0-9a-f]{4})\s*(.*)", ln, re.I)
        if m and m.group(1).upper() == LINE6_VID:
            devs.append({"id": f"VID_{LINE6_VID}&PID_{m.group(2).upper()}", "name": m.group(3).strip()})
    return devs


def detect_devices():
    sysname = platform.system()
    try:
        if sysname == "Windows":
            ps = ("Get-PnpDevice -PresentOnly | Where-Object { $_.InstanceId -like '*VID_" + LINE6_VID + "*' } | "
                  "ForEach-Object { $_.InstanceId + '|' + $_.FriendlyName }")
            flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
            out = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command", ps], capture_output=True,
                                 text=True, timeout=20, creationflags=flags).stdout
            return parse_windows(out)
        if sysname == "Darwin":
            out = subprocess.run(["system_profiler", "SPUSBDataType"], capture_output=True, text=True, timeout=20).stdout
            return parse_mac(out)
        out = subprocess.run(["lsusb"], capture_output=True, text=True, timeout=10).stdout
        return parse_lsusb(out)
    except Exception:
        return []



# ---- Lectura en vivo (WinUSB) -------------------------------------------------------------------
class Ensamblador:
    """Bytes del EP 0x81 -> mensajes completos. v1.8: se leen como un FLUJO de fragmentos, no "uno por lectura".
    Fragmento: [largo u8][b1][tipo][b3] + datos (tipo 1 = inicio de mensaje, otro = continuación). Una lectura USB puede traer varios fragmentos
    o cortar uno por la mitad (con lecturas de 512 bytes la v1.7 se quedaba solo con el primero y la escena de 4104 bytes llegaba en ~550).
    El cuerpo trae su propio tamaño: n u16 (palabras) -> total = 4n + 4 bytes; con eso el mensaje se entrega en cuanto está completo.
    Si falta algo, espera 0.3 s antes de darlo por terminado (antes 30 ms)."""
    def __init__(self):
        self.buf, self.cur, self.t = bytearray(), None, 0.0

    @staticmethod
    def _esperado(cur):
        return 4 * struct.unpack_from("<H", cur, 0)[0] + 4 if len(cur) >= 2 else None

    def push(self, d, ahora=None):
        out = []
        self.t = time.time() if ahora is None else ahora
        self.buf += d
        while len(self.buf) >= 4:
            ln, ty = self.buf[0], self.buf[2]
            if len(self.buf) < 4 + ln:
                break                                           # el fragmento sigue en la próxima lectura
            cuerpo = bytes(self.buf[4:4 + ln])
            del self.buf[:4 + ln]
            if ty == 1:
                if self.cur is not None:
                    out.append(bytes(self.cur))
                self.cur = bytearray(cuerpo)
            elif self.cur is not None:
                self.cur += cuerpo
            if self.cur is not None:
                esp = self._esperado(self.cur)
                if esp is not None and len(self.cur) >= esp:
                    out.append(bytes(self.cur))
                    self.cur = None
        return out

    def vaciar(self, silencio=0.03, ahora=None):
        ahora = time.time() if ahora is None else ahora
        if self.cur is not None:
            esp = self._esperado(self.cur)
            if esp is not None and len(self.cur) < esp:
                silencio = max(silencio, 0.3)                   # el mensaje avisa que le falta: esperar más antes de partirlo
            if ahora - self.t >= silencio:
                m, self.cur = bytes(self.cur), None
                return [m]
        return []


def reensamblar(transferencias):
    ens, msgs = Ensamblador(), []
    for d in transferencias:
        msgs += ens.push(d, 0.0)
    msgs += ens.vaciar(0.0, 1.0)
    return msgs


def decodificar(m):
    """Un mensaje reensamblado -> evento (dict). Cabecera de 8 bytes; la clase es el byte 7."""
    if len(m) < 8:
        return {"k": "raw", "hex": m.hex()}
    clase = m[7]
    if clase == 0x15 and len(m) >= 28:                       # perilla
        blq, grp = struct.unpack_from("<HH", m, 12)
        tag = struct.unpack_from("<I", m, 20)[0]
        return {"k": "knob", "bloque": blq, "grupo": grp, "tag": tag, "valor": struct.unpack_from("<f", m, 24)[0]}
    if clase == 0x16 and len(m) >= 24:                       # ajuste por id (entero o float)
        objetivo, flag, pid = struct.unpack_from("<III", m, 8)
        if flag == 1:
            val = struct.unpack_from("<f", m, 20)[0]
        else:
            val = struct.unpack_from("<I", m, 20)[0]
        return {"k": "param", "objetivo": objetivo, "id": pid, "valor": val, "flotante": flag == 1}
    if clase == 0x01 and len(m) == ESCENA_BYTES:             # v1.8: respuesta a una lectura (0x00): Tone 1 + Tone 2 completos
        return {"k": "escena", "bytes": len(m)}
    if clase == 0x22 and len(m) >= 20:                       # v1.8: respuesta a una consulta (0x21): [estado | argumento | valor]
        _, arg, val = struct.unpack_from("<III", m, 8)
        return {"k": "consulta", "arg": arg, "valor": val}
    if clase == 0x03 and len(m) >= 12:                       # v1.8: acuse de un tone cargado (0x04): estado 0 = bien
        return {"k": "ack", "estado": struct.unpack_from("<I", m, 8)[0]}
    if clase == 0x01 and len(m) >= 32:                       # ficha de tone (nombre ASCII de 24 bytes)
        nombre = m[8:32].split(b"\0")[0].decode("ascii", "replace").rstrip()
        return {"k": "tone", "nombre": nombre, "bytes": len(m)}
    if clase in (0x13, 0x20) and len(m) >= 20:               # interruptores: 0x13 = efecto encendido/apagado, 0x20 = Tone 2 / banco
        a, b, v = struct.unpack_from("<HHI", m, 12)
        return {"k": "switch", "clase": clase, "bloque": a, "grupo": b, "valor": v}
    if clase in (0x23, 0x27):                                # avisos de cambio de tone / banco
        ev = {"k": "aviso", "clase": clase, "hex": m[:48].hex()}
        if clase == 0x27 and len(m) >= 12:                   # v1.9.3: el 0x27 trae el CANAL que la pedalera acaba de seleccionar (0..127 = 1A..32D; medido: 6 = 2C, 4 = 2A)
            ev["idx"] = struct.unpack_from("<I", m, 8)[0]
        return ev          # v1.9.2: se guardan los bytes para averiguar qué canal/banco avisa la pedalera
    return {"k": "raw", "clase": clase, "hex": m[:64].hex()}


class Vivo:
    """Hilo que lee el EP 0x81 de la X3 Live y guarda los eventos recientes. SOLO LEE."""
    def __init__(self):
        self.lock = threading.Lock()
        self.seq = 0
        self.eventos = collections.deque(maxlen=3000)         # (seq, t, evento)
        self.perillas = {}                                    # (bloque, grupo, tag) -> valor
        self.otros = collections.deque(maxlen=1000)           # v1.2: eventos que NO son perilla (no se pierden entre ráfagas)
        self.clases = {}                                      # v1.2: contador por tipo/clase visto
        self.sw_seq = {}                                      # v1.9.4: (clase, bloque, grupo) -> seq del último cambio (para saber cuál posición es la vigente)
        self.switches = {}                                    # v1.3: (clase, bloque, grupo) -> 0/1 (último estado de cada interruptor)
        self.params = {}                                      # id -> valor
        self.tones = collections.deque(maxlen=8)
        self.conectado = False
        self.disponible = False
        self.error = ""
        self.parar = threading.Event()
        self.dev = None                                       # v1.5: dispositivo abierto (lo usa también la escritura)
        self.escritura = False                                # v1.5: el usuario debe activarla; se apaga sola si se pierde la conexión
        self.wlock = threading.Lock()
        self.saludado = False
        self.enviados = 0
        self.t_envio = 0.0
        self.ultimo_envio = None                              # (bloque, grupo, tag, valor) del último mensaje enviado
        self.simulados = collections.deque(maxlen=200)        # con --simular: lo que se habría enviado (para pruebas)
        self.falso = False
        self.err_escritura = ""
        self.bitacora = collections.deque(maxlen=600)         # v1.7: cada intento de escritura (para el diagnóstico)
        self.escena = None                                    # v1.8: última lectura completa {"seq", "t", "t1", "t2"} (registros de 2048 bytes)
        self.escena_seq = 0
        self.tone_sel = None                                  # v1.8: tone seleccionado en la pedalera (0 = Tone 1, 1 = Tone 2), si lo ha dicho
        self.reabrir, self.t_reabrir = False, 0.0
        self.dg = {"in_paq": 0, "in_t": 0.0, "in_err": 0, "in_ult_err": "", "out_ok": 0, "out_err": 0, "conexiones": 0, "t_conexion": 0.0, "ult": collections.deque(maxlen=8)}   # v1.9.9: diagnóstico del enlace USB
        self.rlock = threading.Lock()                         # una lectura/consulta a la vez
        self.pend_guardar = None                              # v1.9: {"idx", "token", "t"} del último «preparar» (un solo uso)
        self.lecturas = 0

    def activar_escritura(self, on):
        if on and not (self.conectado or self.falso):
            return False, "no hay pedalera conectada"
        self.escritura = bool(on)
        self.err_escritura = ""
        return True, ""

    def _enviar(self, trama, resumen, lectura=False):
        """Manda UNA trama (o una lista de tramas de un mismo mensaje) ya validada. Devuelve (ok, mensaje).
        Las escrituras exigen la escritura activada; las LECTURAS (clases 0x00 y 0x21, que no cambian nada en la pedalera) no."""
        if not lectura and not self.escritura:
            return False, "la escritura está apagada"
        tramas = list(trama) if isinstance(trama, (list, tuple)) else [trama]
        with self.wlock:
            falta = MIN_INTERVALO_ENVIO - (time.time() - self.t_envio)
            if falta > 0:
                time.sleep(falta)
            self.t_envio = time.time()
            if self.falso:
                self.simulados.append(b"".join(tramas))
            else:
                dev = self.dev
                if dev is None or not self.conectado:
                    if not lectura:
                        self.escritura = False
                    return False, "sin conexión con la pedalera"
                try:
                    if not self.saludado:                     # saludo de arranque del driver oficial (podhd.c), una vez
                        try:
                            dev.ctrl_transfer(0x40, 0x67, 0x11, 0, None, timeout=2000)
                            r = dev.ctrl_transfer(0xC0, 0x67, 0x11, 0, 3, timeout=2000)
                            self.dg["saludo"] = "ok " + bytes(r).hex()
                        except Exception as es:
                            self.dg["saludo"] = "ERROR %s" % es
                        self.saludado = True
                    for t in tramas:                          # cada fragmento es una transferencia aparte (como GearBox)
                        try:
                            dev.write(EP_CTRL_OUT, t, timeout=500)
                            self.dg["out_ok"] += 1
                        except Exception as e1:
                            self.dg["out_err"] += 1
                            if not (getattr(e1, "errno", None) in (110, 10060) or "timeout" in str(e1).lower()):
                                raise
                            try:                              # v1.9.6: tras una pausa/suspensión el endpoint puede quedar parado: se limpia y se reintenta ESE fragmento una vez
                                dev.clear_halt(EP_CTRL_OUT)
                            except Exception:
                                pass
                            try:
                                dev.write(EP_CTRL_OUT, t, timeout=1500)
                            except Exception:
                                if time.time() - self.t_reabrir > 30:      # v1.9.8: como mucho una reapertura cada 30 s (si no, se ve como conexión que fluctúa)
                                    self.reabrir, self.t_reabrir = True, time.time()
                                #        v1.9.7: el USB quedó mudo: el hilo de lectura cierra y reabre la conexión (solo lectura/saludo, nada se escribe en la pedalera)
                                raise
                except Exception as e:
                    if not lectura:
                        self.escritura = False
                    self.err_escritura = "USB: %s" % e
                    return False, self.err_escritura
            if lectura:
                self.lecturas += 1
            else:
                self.enviados += 1
                self.ultimo_envio = resumen
        return True, ""

    # ---- v1.8: cadena, lectura de la escena, cambio de modelo ----------------------------------
    def _espera(self, cond, espera):
        t_fin = time.time() + espera
        while time.time() < t_fin:
            if cond():
                return True
            time.sleep(0.01)
        return cond()

    def _seq_ev(self):
        with self.lock:
            return self.seq

    def _evento_desde(self, seq0, pred):
        with self.lock:
            return any(e["seq"] > seq0 and pred(e) for e in self.eventos)

    def enviar_mover(self, target, de, a, espera=0.6):
        """Pasa un bloque de ANTES a DESPUÉS del amp (o al revés). de/a = (slot, grupo). Devuelve (ok, mensaje, confirmado):
        confirmado = la pedalera contestó con la posición nueva (True), contestó otra cosa (False) o no contestó a tiempo (None)."""
        if not self.escritura:
            return False, "la escritura está apagada", None
        try:
            de, a = (int(de[0]), int(de[1])), (int(a[0]), int(a[1]))
            ok_forma = _entero(target, 0, 1) and all(isinstance(x, int) and not isinstance(x, bool) for x in list(de) + list(a))
        except (TypeError, ValueError, IndexError):
            ok_forma = False
        if not ok_forma or (de, a) not in MOVER_VALIDOS:
            self._anota("mover", target, de if ok_forma else None, a if ok_forma else None, None, None, False, "ese movimiento no es uno de los conocidos")
            return False, "ese movimiento no es uno de los conocidos", None
        seq0 = self._seq_ev()
        ok, msg = self._enviar(armar_mover(target, de, a), ("mover", target, de, a))
        self._anota("mover", target, de, a, None, 1, ok, msg)
        if not ok:
            return False, msg, None
        if self.falso:
            return True, "", None
        vio = self._espera(lambda: self._evento_desde(seq0, lambda e: e["k"] == "switch" and e["clase"] == 0x13 and (e["bloque"], e["grupo"]) == a), espera)
        if vio:
            with self.lock:
                self.switches.pop((0x13, de[0], de[1]), None)         # ya no está ahí
        return True, "", bool(vio) if vio else None

    def enviar_tone(self, n, registro, espera=1.0):
        """Carga un tone completo (registro de 2048 bytes del .x3m) como Tone n+1 en edición. Es lo que GearBox hace al cambiar de modelo."""
        if not self.escritura:
            return False, "la escritura está apagada", None
        if not (_entero(n, 0, 1) and isinstance(registro, (bytes, bytearray)) and len(registro) == 2048):
            return False, "tone no válido", None
        nombre = bytes(registro[:24])
        if not any(registro) or not all(c == 0 or 32 <= c < 127 for c in nombre) or not nombre.split(b"\0")[0].strip():
            self._anota("tone", n, None, None, None, None, False, "el registro no parece un tone")
            return False, "el registro no parece un tone", None
        seq0 = self._seq_ev()
        ok, msg = self._enviar(armar_tone(n, bytes(registro)), ("tone", n))
        self._anota("tone", n, None, None, None, None, ok, msg)
        if not ok:
            return False, msg, None
        if self.falso:
            return True, "", None
        vio = self._espera(lambda: self._evento_desde(seq0, lambda e: e["k"] == "ack"), espera)
        if not vio:
            return True, "", None
        with self.lock:
            bien = any(e["seq"] > seq0 and e["k"] == "ack" and e["estado"] == 0 for e in self.eventos)
        return True, "", bien

    def sondear(self, args, espera=0.5):
        """v1.9.2: SOLO LECTURA. Manda consultas 0x21 (las mismas que GearBox) con cada argumento y devuelve {arg: valor o None}: sirve para averiguar
        qué argumento contesta el canal/banco seleccionado en la pedalera. No cambia nada en ella."""
        out = {}
        for a in args:
            if not _entero(a, 0, 31):
                return {}, "argumento fuera de 0..31"
            seq0 = self._seq_ev()
            ok, msg = self._enviar(armar_consulta(a), ("sonda", a), lectura=True)
            if not ok:
                return out, msg
            if self.falso:
                out[a] = None
                continue
            self._espera(lambda: self._evento_desde(seq0, lambda e: e["k"] == "consulta" and e["arg"] == a), espera)
            with self.lock:
                v = [e["valor"] for e in self.eventos if e["seq"] > seq0 and e["k"] == "consulta" and e["arg"] == a]
            out[a] = v[0] if v else None
        return out, ""

    def cargar_canal(self, idx):
        """Selecciona en la pedalera el canal idx (0..127 = 1A..32D) como lo haría GearBox al cargarlo: cambia el tone en edición, no escribe memoria."""
        if not _entero(idx, 0, 127):
            return False, "canal fuera de rango"
        ok, msg = self._enviar(armar_cargar_canal(idx), ("canal", idx))
        self._anota("canal", idx, None, None, None, None, ok, msg)
        return ok, msg

    def preparar_guardado(self, idx, carpeta, ahora=None):
        """Paso 1 de guardar: lee el canal de DESTINO tal como está en la pedalera y lo respalda en un archivo (4096 bytes: Tone 1 + Tone 2).
        Devuelve (info, mensaje). No escribe nada en la pedalera. El testigo que devuelve vale 3 minutos y un solo guardado."""
        if not _entero(idx, 0, 127):
            return None, "canal fuera de rango"
        esc, msg = self.leer(idx)
        if esc is None:
            return None, "no pude leer el canal de destino, así que no guardo nada (" + msg + ")"
        t1, t2 = bytes(esc["t1"]), bytes(esc["t2"])
        if len(t1) != 2048 or len(t2) != 2048:
            return None, "la lectura del canal llegó incompleta"
        et, ahora = etiqueta_canal(idx), time.time() if ahora is None else ahora
        try:
            carp = os.path.join(carpeta, "respaldos-canal")
            os.makedirs(carp, exist_ok=True)
            ruta = os.path.join(carp, "respaldo-canal-%s-%s.bin" % (et, time.strftime("%Y%m%d-%H%M%S", time.localtime(ahora))))
            with open(ruta, "wb") as f:
                f.write(t1 + t2)
            if os.path.getsize(ruta) != 4096:
                raise OSError("tamaño distinto de 4096")
        except OSError as e:
            return None, "no pude guardar el respaldo del canal %s, así que no guardo nada (%s)" % (et, e)
        tok = secrets.token_hex(8)
        self.pend_guardar = {"idx": idx, "token": tok, "t": ahora}
        return {"token": tok, "etiqueta": et, "tone1": nombre_registro(t1), "tone2": nombre_registro(t2), "respaldo": ruta}, ""

    def guardar(self, idx, r1, r2, token, confirmar, ahora=None, espera=3.0):
        """Paso 2: escribe el canal idx (Tone 1 + Tone 2) en la memoria de la pedalera. Devuelve (ok, mensaje, extra).
        Exige: escritura activada, testigo de «preparar» del MISMO canal (un solo uso, 3 min) y la etiqueta del canal escrita igual («32C»)."""
        ahora = time.time() if ahora is None else ahora
        if not self.escritura:
            return False, "la escritura está apagada", {}
        pend, self.pend_guardar = self.pend_guardar, None             # un solo uso, pase lo que pase
        if not (_entero(idx, 0, 127) and pend and pend["idx"] == idx and secrets.compare_digest(str(token), pend["token"]) and ahora - pend["t"] <= 180):
            return False, "falta el respaldo previo de ese canal (o pasaron más de 3 minutos): vuelve a pedir guardar", {}
        if confirmar != etiqueta_canal(idx):
            return False, "la confirmación no coincide con el canal %s" % etiqueta_canal(idx), {}
        for r in (r1, r2):
            if not (isinstance(r, (bytes, bytearray)) and len(r) == 2048):
                return False, "tone no válido", {}
        nombre = bytes(r1[:24])
        if not any(r1) or not all(c == 0 or 32 <= c < 127 for c in nombre) or not nombre.split(b"\0")[0].strip():
            return False, "el Tone 1 no parece un tone", {}
        seq0 = self._seq_ev()
        ok, msg = self._enviar(armar_guardar(idx, r1, r2), ("guardar", idx))
        self._anota("guardar", idx, None, None, None, None, ok, msg)
        if not ok:
            return False, msg, {}
        if self.falso:
            return True, "", {"confirmado": None, "verificado": None}
        vio = self._espera(lambda: self._evento_desde(seq0, lambda e: e["k"] == "ack"), espera)
        with self.lock:
            acks = [e["estado"] for e in self.eventos if e["seq"] > seq0 and e["k"] == "ack"]
        if not vio or not acks:
            return False, "la pedalera no confirmó el guardado: revisa el canal %s antes de repetir" % etiqueta_canal(idx), {"confirmado": False}
        if acks[0] != 0:
            return False, "la pedalera rechazó el guardado (estado %d)" % acks[0], {"confirmado": False}
        esc, _ = self.leer(idx)
        verif = bool(esc) and bytes(esc["t1"]) == bytes(r1) and bytes(esc["t2"]) == bytes(r2)
        return True, "", {"confirmado": True, "verificado": verif}

    def leer(self, idx=LEER_EDICION, espera=2.0):
        """Lee de la pedalera el tone en edición (idx 0xFFFFFFFF) o el canal idx (0..127). Devuelve (escena, mensaje); escena = dict con t1, t2 (bytes), sel."""
        if not (idx == LEER_EDICION or _entero(idx, 0, 127)):
            return None, "canal fuera de rango"
        if not (self.conectado or self.falso):
            return None, "no hay pedalera conectada"
        with self.rlock:
            seq0 = self.escena_seq
            ok, msg = self._enviar(armar_leer(idx), ("leer", idx), lectura=True)
            if not ok:
                return None, msg
            if self.falso:
                if not self.escena:
                    return None, "sin escena simulada"
            elif not self._espera(lambda: self.escena_seq > seq0, espera):
                return None, "la pedalera no contestó a la lectura"
            esc = dict(self.escena)
        if idx == LEER_EDICION:
            esc["sel"] = self.consultar(3)
        return esc, ""

    def consultar(self, arg, espera=0.8):
        """Consulta de solo lectura (0x21). Devuelve el valor o None."""
        if self.falso:
            return self.tone_sel
        seq0 = self._seq_ev()
        ok, _ = self._enviar(armar_consulta(arg), ("consulta", arg), lectura=True)
        if not ok:
            return None
        self._espera(lambda: self._evento_desde(seq0, lambda e: e["k"] == "consulta" and e["arg"] == arg), espera)
        return self.tone_sel if arg == 3 else None

    def enviar_perilla(self, bloque, grupo, tag, valor, target=0):
        if not self.escritura:
            return False, "la escritura está apagada"
        ok, msg = perilla_valida(bloque, grupo, tag, valor, target)
        if not ok:
            self._anota("perilla", target, bloque, grupo, tag, valor, False, msg)
            return False, msg
        ok, msg = self._enviar(armar_perilla(bloque, grupo, tag, float(valor), target), ("perilla", target, bloque, grupo, tag, float(valor)))
        self._anota("perilla", target, bloque, grupo, tag, float(valor), ok, msg)
        return ok, msg

    def enviar_bloque(self, slot, grupo, valor, target=0):
        if not self.escritura:
            return False, "la escritura está apagada"
        if not (_entero(slot, 0, MAX_SLOT) and grupo in (2, 3, 5) and _entero(target, 0, 1) and valor in (0, 1) and not isinstance(valor, bool)):
            self._anota("bloque", target, slot, grupo, None, valor, False, "bloque/grupo/valor fuera de lo permitido")
            return False, "bloque/grupo/valor fuera de lo permitido"
        ok, msg = self._enviar(armar_bloque(slot, grupo, int(valor), target), ("bloque", target, slot, grupo, int(valor)))
        self._anota("bloque", target, slot, grupo, None, int(valor), ok, msg)
        return ok, msg

    def enviar_dual(self, on):
        if not self.escritura:
            return False, "la escritura está apagada"
        return self._enviar(armar_ajuste(1, 36, 1 if on else 0), ("dual", 1 if on else 0))

    def _anota(self, tipo, target, bloque, grupo, tag, valor, ok, msg):
        if isinstance(bloque, tuple):                          # v1.8 "mover": bloque = (slot_de, grupo_de), grupo = (slot_a, grupo_a)
            bloque, grupo = list(bloque), list(grupo)
        self.bitacora.append({"t": round(time.time(), 3), "tipo": tipo, "target": target, "bloque": bloque, "grupo": grupo,
                              "tag": tag, "valor": valor if isinstance(valor, (int, float)) and valor == valor else None, "ok": ok, "msg": msg})

    def diagnostico(self):
        """Lo enviado + si la pedalera devolvió un eco (un evento IN de la misma perilla/bloque en los 0.6 s siguientes)."""
        with self.lock:
            ev = list(self.eventos)
        out = []
        for w in list(self.bitacora):
            eco = None
            if w["ok"]:
                eco = False
                for e in ev:
                    if e["t"] < w["t"] or e["t"] > w["t"] + 0.6:
                        continue
                    if w["tipo"] == "perilla" and e["k"] == "knob" and (e["bloque"], e["grupo"], e["tag"]) == (w["bloque"], w["grupo"], w["tag"]):
                        eco = True
                    if w["tipo"] == "bloque" and e["k"] == "switch" and e["clase"] == 0x13 and (e["bloque"], e["grupo"]) == (w["bloque"], w["grupo"]):
                        eco = True
            out.append(dict(w, eco=eco))
        return out

    def estado_escritura(self):
        return {"activada": self.escritura, "enviados": self.enviados, "error": self.err_escritura,
                "formatos": ["perilla", "bloque", "dual", "mover", "tone", "guardar", "canal"], "lecturas": self.lecturas}

    def _registrar(self, ev, crudo=None):
        with self.lock:
            if ev["k"] == "escena" and crudo is not None:
                self.escena_seq += 1
                self.escena = {"seq": self.escena_seq, "t": round(time.time(), 3), "t1": bytes(crudo[8:8 + 2048]), "t2": bytes(crudo[8 + 2048:8 + 4096])}
            elif ev["k"] == "consulta" and ev["arg"] == 3 and ev["valor"] in (0, 1):
                self.tone_sel = ev["valor"]
            self.seq += 1
            ev["seq"], ev["t"] = self.seq, round(time.time(), 3)
            self.eventos.append(ev)
            if ev["k"] != "knob":
                self.otros.append(ev)
            clave = ev["k"] if ev["k"] == "knob" else "%s:%s" % (ev["k"], ev.get("clase", ev.get("id", "")))
            self.clases[clave] = self.clases.get(clave, 0) + 1
            if ev["k"] == "knob":
                self.perillas[(ev["bloque"], ev["grupo"], ev["tag"])] = ev["valor"]
            elif ev["k"] == "switch":
                self.switches[(ev["clase"], ev["bloque"], ev["grupo"])] = ev["valor"]
                self.sw_seq[(ev["clase"], ev["bloque"], ev["grupo"])] = self.seq
            elif ev["k"] == "param":
                self.params[ev["id"]] = ev["valor"]
            elif ev["k"] == "tone":
                self.tones.append(ev["nombre"])

    def alimentar(self, transferencias):
        for m in reensamblar(transferencias):
            self._registrar(decodificar(m), m)

    def hilo(self):
        try:
            import usb.core, usb.util
            import usb.backend.libusb1 as be
            import libusb_package
        except ImportError as e:
            self.error = "falta %s (instala: python -m pip install --user pyusb libusb-package)" % e
            return
        self.disponible = True
        backend = be.get_backend(find_library=libusb_package.find_library)
        while not self.parar.is_set():
            dev = None
            try:
                dev = usb.core.find(idVendor=LINE6_VID_INT, idProduct=X3LIVE_PID_INT, backend=backend)
                if dev is None:
                    self.conectado, self.error = False, "no veo la X3 Live con WinUSB (cable/Zadig)"
                    self.parar.wait(2.0)
                    continue
                usb.util.claim_interface(dev, 1)
                self.dev, self.saludado, self.escritura = dev, False, False        # cada conexión nueva empieza con la escritura apagada
                self.conectado, self.error = True, ""
                self.dg["conexiones"] += 1; self.dg["t_conexion"] = time.time()
                ens = Ensamblador()
                self.reabrir = False
                while not self.parar.is_set():
                    if self.reabrir:
                        raise OSError("la pedalera dejó de aceptar mensajes: se reabre la conexión USB")
                    try:
                        d = bytes(dev.read(EP_CTRL_IN, 64, timeout=30))     # paquete de 64 bytes (v1.8: ya no 512; el flujo lo arma el Ensamblador)
                        self.dg["in_paq"] += 1; self.dg["in_t"] = time.time()
                        for m in ens.push(d):
                            self.dg["ult"].append("%s %dB %s" % (time.strftime("%H:%M:%S"), len(m), bytes(m[:16]).hex()))
                            self._registrar(decodificar(m), m)
                    except Exception as e:
                        if not (getattr(e, "errno", None) in (110, 10060) or "timeout" in str(e).lower()):
                            self.dg["in_err"] += 1; self.dg["in_ult_err"] = "%s %s" % (time.strftime("%H:%M:%S"), e)
                            raise
                    for m in ens.vaciar():
                        self._registrar(decodificar(m), m)
            except Exception as e:
                self.conectado, self.error, self.escritura = False, "USB: %s" % e, False
                self.parar.wait(2.0)
            finally:
                self.dev = None
                if dev is not None:
                    try:
                        usb.util.dispose_resources(dev)
                    except Exception:
                        pass
        self.conectado = False

    def simular(self):
        """Con --simular: genera perillas, un tone y un Vol Trim falsos para probar My Xpedal sin la pedalera."""
        import math
        self.disponible = self.conectado = self.falso = True
        self._registrar({"k": "tone", "nombre": "Tone simulado", "bytes": 540})
        t0 = time.time()
        while not self.parar.is_set():
            t = time.time() - t0
            for i, (b, g, tag) in enumerate([(0, 3, 0x3F100003), (0, 3, 0x3F100000), (0, 3, 0x3F100001), (0, 3, 0x3F100002),
                                              (0, 3, 0x3F100004), (5, 5, 0x3F010002), (0, 3, 0x3F100005)]):
                self._registrar({"k": "knob", "bloque": b, "grupo": g, "tag": tag,
                                 "valor": 0.5 + 0.5 * math.sin(t * (0.4 + 0.15 * i) + i)})
            for j, (c, b, g) in enumerate([(32, 3, 0), (19, 3, 2), (19, 3, 5), (19, 4, 5), (19, 0, 5)]):
                self._registrar({"k": "switch", "clase": c, "bloque": b, "grupo": g, "valor": int(math.sin(t * 0.5 + j * 1.3) > 0)})
            self._registrar({"k": "param", "objetivo": 0, "id": 37, "flotante": True,
                             "valor": round((-12 + 11 * (1 + math.sin(t * 0.3))) * 2) / 2})
            self.parar.wait(0.15)

    def enlace_usb(self):
        """v1.9.9: estado del enlace USB para saber qué pasa cuando la pedalera «deja de contestar»."""
        d = dict(self.dg); u = list(d.pop("ult")); now = time.time()
        d["in_hace_s"] = round(now - d["in_t"], 1) if d["in_t"] else None
        d["conectado_hace_s"] = round(now - d["t_conexion"], 1) if d["t_conexion"] else None
        d.pop("in_t", None); d.pop("t_conexion", None); d["ultimos_mensajes"] = u
        d["hilo_vivo"] = bool(getattr(self, "hilo_t", None) and self.hilo_t.is_alive())
        return d

    def instantanea(self, desde):
        with self.lock:
            perilla = [e for e in self.eventos if e["seq"] > desde and e["k"] == "knob"][-400:]
            otros = [e for e in self.otros if e["seq"] > desde][-300:]
            ev = sorted(perilla + otros, key=lambda e: e["seq"])
            knobs = [{"bloque": b, "grupo": g, "tag": t, "valor": v} for (b, g, t), v in self.perillas.items()]
            return {"vivo": self.disponible, "conectado": self.conectado, "error": self.error, "seq": self.seq,
                    "eventos": ev, "perillas": knobs, "params": dict(self.params), "tones": list(self.tones),
                    "clases": dict(self.clases),
                    "switches": [{"clase": c, "bloque": b, "grupo": g, "valor": v, "seq": self.sw_seq.get((c, b, g), 0)} for (c, b, g), v in self.switches.items()]}

# ---- Respaldo .x3m más reciente -----------------------------------------------------------------
def carpeta_por_defecto():
    home = os.path.expanduser("~")
    for base in (os.path.join(home, "Documents"), os.path.join(home, "OneDrive", "Documents"),
                 os.path.join(home, "Documentos")):
        p = os.path.join(base, "Line 6", "Tones", "GearBox")
        if os.path.isdir(p):
            return p
    return os.path.join(home, "Documents", "Line 6", "Tones", "GearBox")


def es_x3m(path):
    try:
        if os.path.getsize(path) != X3M_SIZE:
            return False
        with open(path, "rb") as f:
            return f.read(4) == b"X3MM"
    except OSError:
        return False


def ultimo_respaldo(carpeta, patron):
    """El .x3m válido más reciente que coincide con el patrón (los respaldos de GearBox: 'POD X3-*.x3m').
    Si ninguno coincide, el más reciente de cualquier .x3m válido."""
    def mas_reciente(paths):
        ok = [p for p in paths if es_x3m(p)]
        return max(ok, key=os.path.getmtime) if ok else None
    return (mas_reciente(glob.glob(os.path.join(carpeta, patron)))
            or mas_reciente(glob.glob(os.path.join(carpeta, "*.x3m"))))


# ---- Servidor local -----------------------------------------------------------------------------
def leer_gui():
    """La interfaz de My Xpedal (un solo HTML). En el .exe va empaquetada; desde el código se busca en el repo."""
    base = getattr(sys, "_MEIPASS", None)
    aqui = os.path.dirname(os.path.abspath(__file__))
    for p in ([os.path.join(base, "index.html")] if base else []) + [
            os.path.join(aqui, "my-xpedal.html"), os.path.join(aqui, "..", "public", "index.html"),
            os.path.join(aqui, "..", "gui", "my-xpedal.html")]:
        if os.path.isfile(p):
            with open(p, "rb") as f:
                return f.read()
    return None


def abrir_ventana(url):
    """Abre My Xpedal en una ventana propia (Chrome o Edge en modo aplicación); si no hay, el navegador normal."""
    cands = []
    if os.name == "nt":
        for var in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"):
            b = os.environ.get(var)
            if b:
                cands += [os.path.join(b, "Google", "Chrome", "Application", "chrome.exe"),
                          os.path.join(b, "Microsoft", "Edge", "Application", "msedge.exe")]
    elif sys.platform == "darwin":
        cands += ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
                  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"]
    else:
        cands += [shutil.which(n) or "" for n in ("google-chrome", "chromium", "chromium-browser", "microsoft-edge")]
    for exe in cands:
        if exe and os.path.isfile(exe):
            try:
                subprocess.Popen([exe, "--app=" + url, "--window-size=1320,860"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                return True
            except OSError:
                continue
    return webbrowser.open(url)


GRACIA_ARRANQUE, GRACIA_CIERRE = 45.0, 240.0    # segundos: sin ninguna página al arrancar / sin página después de usarla
# v1.9.5: antes eran 60 s; Chrome/Edge frenan los temporizadores de una ventana minimizada o tapada (hasta 1 vez por minuto) y el programa se cerraba solo en pleno uso.


class Estado:
    def __init__(self, carpeta, patron, filtro, falso):
        self.carpeta, self.patron, self.filtro, self.falso = carpeta, patron, filtro.lower(), falso
        self.devs, self.lock = [], threading.Lock()
        self.parar = threading.Event()
        self.vivo = Vivo()
        self.vivo.falso = falso
        self.inicio, self.ultimo, self.visto = time.time(), 0.0, False     # para cerrarse solo al cerrar la ventana

    def tocar(self):
        self.ultimo, self.visto = time.time(), True

    def debe_cerrar(self, ahora=None):
        """True si ya no hay ninguna página usando el auxiliar (la ventana se cerró, o nunca llegó a abrirse)."""
        ahora = time.time() if ahora is None else ahora
        return ahora - (self.ultimo if self.visto else self.inicio) > (GRACIA_CIERRE if self.visto else GRACIA_ARRANQUE)

    def refrescar(self):
        devs = [{"id": "fake", "name": "POD X3 Live (simulada)"}] if self.falso else detect_devices()
        if self.filtro:
            devs = [d for d in devs if self.filtro in (d["id"] + " " + d["name"]).lower()]
        with self.lock:
            self.devs = devs

    def bucle(self):
        while not self.parar.is_set():
            self.refrescar()
            self.parar.wait(2.5)

    def estado(self):
        with self.lock:
            devs = list(self.devs)
        p = ultimo_respaldo(self.carpeta, self.patron)
        b = None
        if p:
            st = os.stat(p)
            b = {"name": os.path.basename(p), "mtime": int(st.st_mtime), "size": st.st_size}
        return {"app": "xpedal-bridge", "version": VERSION, "online": bool(devs), "devices": devs,
                "bundle": b, "folder": self.carpeta,
                "live": {"available": self.vivo.disponible, "connected": self.vivo.conectado, "error": self.vivo.error, "diag": self.vivo.enlace_usb()},
                "write": self.vivo.estado_escritura()}


def crear_servidor(estado, puerto, origenes_extra=()):
    permitidos = set(ORIGENES) | set(origenes_extra)

    class H(BaseHTTPRequestHandler):
        server_version = "xpedal-bridge"

        def log_message(self, *a):
            pass

        def _host_ok(self):
            return self.headers.get("Host", "") in (f"127.0.0.1:{puerto}", f"localhost:{puerto}")   # anti DNS-rebinding

        def _origen(self):
            o = self.headers.get("Origin")
            if o is None:
                return "", True                                  # curl / navegación directa
            return o, (o in permitidos or bool(LOCAL_RE.match(o)))

        def _cabeceras_cors(self, o):
            self.send_header("Access-Control-Allow-Origin", o)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Access-Control-Expose-Headers", "X-Bundle-Name, X-Bundle-Mtime")

        def _fin(self, code, ctype, body, o="", extra=None):
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            if o:
                self._cabeceras_cors(o)
            for k, v in (extra or {}).items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(body)

        def do_OPTIONS(self):
            o, ok = self._origen()
            if not (self._host_ok() and ok):
                return self._fin(403, "text/plain", b"origen no permitido")
            self.send_response(204)
            self._cabeceras_cors(o) if o else None
            self.send_header("Access-Control-Allow-Methods", "GET, POST")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Xpedal")
            self.send_header("Content-Length", "0")
            self.end_headers()

        def do_POST(self):
            """v1.5: escritura. Exige origen local permitido + Host local + cabecera propia X-Xpedal (obliga al navegador a pedir permiso
            previo, así otra página web no puede mandar órdenes) + JSON pequeño. Todo lo que envía pasa por la lista blanca de Vivo."""
            o, ok = self._origen()
            if not (self._host_ok() and ok) or self.headers.get("X-Xpedal") != "1":
                return self._fin(403, "text/plain", b"origen no permitido")
            estado.tocar()
            ruta = self.path.split("?")[0]
            try:
                n = int(self.headers.get("Content-Length", "0"))
                if not 0 < n <= (12288 if ruta == "/guardar" else 4096 if ruta == "/tone" else 2048):          # /tone lleva un registro de 2048 bytes en base64; /guardar, dos
                    raise ValueError
                j = json.loads(self.rfile.read(n).decode("utf-8"))
                if not isinstance(j, dict):
                    raise ValueError
            except Exception:
                return self._fin(400, "application/json", b'{"ok":false,"msg":"JSON no valido"}', o)
            if ruta == "/escritura":
                good, msg = estado.vivo.activar_escritura(j.get("on") is True)
            elif ruta in ("/knob", "/bloque", "/dual", "/canal"):
                try:
                    if ruta == "/canal":
                        good, msg = estado.vivo.cargar_canal(j["idx"])
                    elif ruta == "/knob":
                        good, msg = estado.vivo.enviar_perilla(j["bloque"], j["grupo"], j["tag"], j["valor"], j.get("target", 0))
                    elif ruta == "/bloque":
                        good, msg = estado.vivo.enviar_bloque(j["slot"], j["grupo"], j["valor"], j.get("target", 0))
                    else:
                        good, msg = estado.vivo.enviar_dual(j["on"] is True)
                except (KeyError, TypeError, ValueError):
                    good, msg = False, "datos incompletos"
            elif ruta == "/sonda":
                try:
                    res, msg = estado.vivo.sondear([int(x) for x in j["args"]][:32])
                    good = not msg
                except (KeyError, TypeError, ValueError):
                    res, msg, good = {}, "datos incompletos", False
                cuerpo = json.dumps({"ok": good, "msg": msg, "valores": {str(k): v for k, v in res.items()}}).encode()
                return self._fin(200 if good else 409, "application/json", cuerpo, o)
            elif ruta in ("/guardar/preparar", "/guardar"):
                extra = {}
                try:
                    if ruta == "/guardar/preparar":
                        info, msg = estado.vivo.preparar_guardado(j["idx"], estado.carpeta)
                        good = info is not None
                        if good:
                            extra.update(info)
                    else:
                        good, msg, ex = estado.vivo.guardar(j["idx"], base64.b64decode(j["t1"], validate=True), base64.b64decode(j["t2"], validate=True),
                                                            j["token"], j["confirmar"])
                        extra.update(ex)
                except (KeyError, TypeError, ValueError, IndexError):
                    good, msg = False, "datos incompletos"
                cuerpo = json.dumps(dict({"ok": good, "msg": msg, "write": estado.vivo.estado_escritura()}, **extra)).encode()
                return self._fin(200 if good else 409, "application/json", cuerpo, o)
            elif ruta in ("/mover", "/tone", "/escena"):
                extra = {}
                try:
                    if ruta == "/mover":
                        good, msg, conf = estado.vivo.enviar_mover(j["target"], j["de"], j["a"])
                        extra["confirmado"] = conf
                    elif ruta == "/tone":
                        good, msg, conf = estado.vivo.enviar_tone(j["n"], base64.b64decode(j["rec"], validate=True))
                        extra["confirmado"] = conf
                    else:                                                       # lectura: el tone en edición (por defecto) o un canal 0..127
                        idx = j.get("idx", LEER_EDICION)
                        esc, msg = estado.vivo.leer(idx)
                        good = esc is not None
                        if good:
                            extra.update({"t1": base64.b64encode(esc["t1"]).decode(), "t2": base64.b64encode(esc["t2"]).decode(),
                                          "sel": esc.get("sel"), "idx": idx, "seq": esc["seq"]})
                except (KeyError, TypeError, ValueError, IndexError):
                    good, msg = False, "datos incompletos"
                cuerpo = json.dumps(dict({"ok": good, "msg": msg, "write": estado.vivo.estado_escritura()}, **extra)).encode()
                return self._fin(200 if good else 409, "application/json", cuerpo, o)
            else:
                return self._fin(404, "text/plain", b"no existe", o)
            cuerpo = json.dumps({"ok": good, "msg": msg, "write": estado.vivo.estado_escritura()}).encode()
            return self._fin(200 if good else 409, "application/json", cuerpo, o)

        def do_GET(self):
            o, ok = self._origen()
            if not (self._host_ok() and ok):
                return self._fin(403, "text/plain", b"origen no permitido")
            ruta = self.path.split("?")[0]
            estado.tocar()
            if ruta in ("/", "/index.html"):                      # la interfaz misma: así todo es UN programa (mismo origen, sin permisos extra)
                gui = leer_gui()
                if gui is None:
                    return self._fin(404, "text/plain", b"no encuentro la interfaz (my-xpedal.html)")
                return self._fin(200, "text/html; charset=utf-8", gui)
            if ruta == "/status":
                return self._fin(200, "application/json", json.dumps(estado.estado()).encode(), o)
            if ruta == "/live":
                try:
                    desde = int(re.search(r"[?&]desde=(\d+)", self.path).group(1))
                except Exception:
                    desde = 0
                return self._fin(200, "application/json", json.dumps(estado.vivo.instantanea(desde)).encode(), o)
            if ruta == "/diag":
                return self._fin(200, "application/json", json.dumps({"escrituras": estado.vivo.diagnostico()}).encode(), o)
            if ruta == "/bundle":
                p = ultimo_respaldo(estado.carpeta, estado.patron)
                if not p:
                    return self._fin(404, "text/plain", b"no hay respaldo .x3m", o)
                with open(p, "rb") as f:
                    datos = f.read()
                return self._fin(200, "application/octet-stream", datos, o,
                                 {"X-Bundle-Name": quote(os.path.basename(p)),
                                  "X-Bundle-Mtime": str(int(os.path.getmtime(p)))})
            self._fin(404, "text/plain", b"no existe", o)

    return ThreadingHTTPServer(("127.0.0.1", puerto), H)


def iniciar_registro():
    """v1.9.5: deja un archivo «MyXpedal-registro.txt» (junto al programa, o en la carpeta temporal) con los errores y con la razón por la que el programa se cierra."""
    base = os.path.dirname(sys.executable) if getattr(sys, "frozen", False) else os.path.dirname(os.path.abspath(__file__))
    for carpeta in (base, os.environ.get("TEMP") or os.environ.get("TMPDIR") or "/tmp"):
        try:
            ruta = os.path.join(carpeta, "MyXpedal-registro.txt")
            f = open(ruta, "a", encoding="utf-8", buffering=1)
            break
        except OSError:
            f = None
    if f is None:
        return lambda *a: None
    import traceback, faulthandler
    def reg(*a):
        try:
            f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + " ".join(str(x) for x in a) + "\n")
        except Exception:
            pass
    def hook(tipo, val, tb):
        reg("ERROR no controlado:", "".join(traceback.format_exception(tipo, val, tb)))
    sys.excepthook = hook
    threading.excepthook = lambda args: hook(args.exc_type, args.exc_value, args.exc_traceback)
    try:
        faulthandler.enable(f)
    except Exception:
        pass
    reg("--- inicia My Xpedal auxiliar", VERSION)
    return reg


def main():
    reg = iniciar_registro()
    ap = argparse.ArgumentParser(description="Auxiliar local de My Xpedal")
    ap.add_argument("--puerto", type=int, default=PORT)
    ap.add_argument("--carpeta", default=carpeta_por_defecto(), help="carpeta con los respaldos .x3m de GearBox")
    ap.add_argument("--patron", default="POD X3-*.x3m", help="nombre de los respaldos de GearBox")
    ap.add_argument("--filtro", default="", help="texto que debe aparecer en el id/nombre del dispositivo USB (opcional)")
    ap.add_argument("--origen", action="append", default=[], help="otro origen web permitido (opcional)")
    ap.add_argument("--simular", action="store_true", help="simula la pedalera conectada (para pruebas)")
    ap.add_argument("--sin-vivo", action="store_true", help="no leer la pedalera por USB (solo detección y respaldo .x3m)")
    ap.add_argument("--abrir", action="store_true", help="abre My Xpedal en su propia ventana y el auxiliar se cierra solo al cerrarla (es lo normal en el .exe)")
    ap.add_argument("--sin-abrir", action="store_true", help="no abrir ventana ni cerrarse solo (el auxiliar queda corriendo)")
    a = ap.parse_args()
    abrir = (a.abrir or bool(getattr(sys, "frozen", False))) and not a.sin_abrir        # el .exe abre la ventana solo
    url = f"http://127.0.0.1:{a.puerto}/"
    est = Estado(a.carpeta, a.patron, a.filtro, a.simular)
    try:
        srv = crear_servidor(est, a.puerto, a.origen)
    except OSError:
        print(f"El puerto {a.puerto} ya está en uso: el auxiliar de My Xpedal probablemente ya está corriendo. No hace falta abrirlo otra vez.")
        if abrir:
            abrir_ventana(url)
        return 0
    est.refrescar()
    threading.Thread(target=est.bucle, daemon=True).start()
    if a.simular:
        threading.Thread(target=est.vivo.simular, daemon=True).start()
    elif not a.sin_vivo:
        est.vivo.hilo_t = threading.Thread(target=est.vivo.hilo, daemon=True); est.vivo.hilo_t.start()
    print(f"My Xpedal auxiliar {VERSION} — escuchando en {url}")
    if abrir:
        abrir_ventana(url)
        def vigilar():                      # sin ventana abierta, el programa termina solo
            while not est.parar.wait(5.0):
                if est.debe_cerrar():
                    reg("cierre automático: ninguna página usó el auxiliar en", int(time.time() - (est.ultimo or est.inicio)), "s")
                    srv.shutdown()
                    return
        threading.Thread(target=vigilar, daemon=True).start()
    print(f"Carpeta de respaldos: {a.carpeta}")
    print("Pedalera:", ", ".join(d["name"] or d["id"] for d in est.devs) or "no detectada")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        reg("termina el auxiliar")
        est.parar.set()
        est.vivo.parar.set()


if __name__ == "__main__":
    sys.exit(main())
