#!/usr/bin/env python3
"""My Xpedal — auxiliar local.

Hace dos cosas, solo en TU computadora (escucha únicamente en 127.0.0.1):
  1. Avisa si la pedalera Line 6 está conectada por USB (busca el fabricante Line 6, VID 0x0E41).
  2. Entrega a My Xpedal el respaldo .x3m más reciente que GearBox guardó en tu carpeta.

No lee la memoria de la pedalera ni le manda nada por USB: el .x3m es una COPIA guardada, no el estado en vivo.
Solo usa la biblioteca estándar de Python 3.8+.  Uso:  python xpedal_bridge.py   (Ctrl+C para cerrar)
"""
import argparse, glob, json, os, platform, re, subprocess, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import quote

VERSION = "1.0"
PORT = 47321
LINE6_VID = "0E41"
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
class Estado:
    def __init__(self, carpeta, patron, filtro, falso):
        self.carpeta, self.patron, self.filtro, self.falso = carpeta, patron, filtro.lower(), falso
        self.devs, self.lock = [], threading.Lock()
        self.parar = threading.Event()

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
                "bundle": b, "folder": self.carpeta}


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
            self.send_header("Access-Control-Allow-Methods", "GET")
            self.send_header("Content-Length", "0")
            self.end_headers()

        def do_GET(self):
            o, ok = self._origen()
            if not (self._host_ok() and ok):
                return self._fin(403, "text/plain", b"origen no permitido")
            ruta = self.path.split("?")[0]
            if ruta == "/status":
                return self._fin(200, "application/json", json.dumps(estado.estado()).encode(), o)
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


def main():
    ap = argparse.ArgumentParser(description="Auxiliar local de My Xpedal")
    ap.add_argument("--puerto", type=int, default=PORT)
    ap.add_argument("--carpeta", default=carpeta_por_defecto(), help="carpeta con los respaldos .x3m de GearBox")
    ap.add_argument("--patron", default="POD X3-*.x3m", help="nombre de los respaldos de GearBox")
    ap.add_argument("--filtro", default="", help="texto que debe aparecer en el id/nombre del dispositivo USB (opcional)")
    ap.add_argument("--origen", action="append", default=[], help="otro origen web permitido (opcional)")
    ap.add_argument("--simular", action="store_true", help="simula la pedalera conectada (para pruebas)")
    a = ap.parse_args()
    est = Estado(a.carpeta, a.patron, a.filtro, a.simular)
    try:
        srv = crear_servidor(est, a.puerto, a.origen)
    except OSError:
        print(f"El puerto {a.puerto} ya está en uso: el auxiliar de My Xpedal probablemente ya está corriendo. No hace falta abrirlo otra vez.")
        return 0
    est.refrescar()
    threading.Thread(target=est.bucle, daemon=True).start()
    print(f"My Xpedal auxiliar {VERSION} — escuchando en http://127.0.0.1:{a.puerto}")
    print(f"Carpeta de respaldos: {a.carpeta}")
    print("Pedalera:", ", ".join(d["name"] or d["id"] for d in est.devs) or "no detectada")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        est.parar.set()


if __name__ == "__main__":
    sys.exit(main())
