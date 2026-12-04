#!/usr/bin/env python3
"""Analiza una captura USBPcap (.pcapng) de GearBox <-> POD X3 Live.
Uso:  python analiza_captura.py captura.pcapng [--marcas AAAA1,BBBB2] [--volcar carpeta]
Muestra, en orden, cada transferencia BULK con hora relativa, sentido, endpoint, longitud, clase (byte 11) y los primeros bytes;
resume las clases vistas; busca las marcas de texto (nombres de tone puestos a propósito) dentro de los mensajes largos
y, con --volcar, guarda cada mensaje largo en un archivo para compararlo con el .x3m.
Solo LEE el archivo de captura. No toca la pedalera."""
import struct, sys, os, collections, argparse


def bloques(b):
    i = 0
    while i + 12 <= len(b):
        t, l = struct.unpack_from("<II", b, i)
        if l < 12:
            break
        yield t, b[i + 8:i + l - 4]
        i += l


def paquetes(path):
    b = open(path, "rb").read()
    for t, body in bloques(b):
        if t != 6:
            continue
        ts = struct.unpack_from("<II", body, 4)
        n = struct.unpack_from("<I", body, 12)[0]
        data = body[20:20 + n]
        hl = struct.unpack_from("<H", data, 0)[0]
        ep, tr = data[21], data[22]
        yield (ts[0] << 32 | ts[1]) / 1e6, ep, tr, bytes(data[hl:])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("pcap"); ap.add_argument("--marcas", default=""); ap.add_argument("--volcar", default="")
    a = ap.parse_args()
    marcas = [m.encode() for m in a.marcas.split(",") if m]
    filas = [(t, ep, p) for t, ep, tr, p in paquetes(a.pcap) if tr == 3 and p]
    if not filas:
        print("No hay transferencias bulk con datos en esta captura."); return
    t0 = filas[0][0]
    clases = collections.Counter()
    if a.volcar:
        os.makedirs(a.volcar, exist_ok=True)
    for k, (t, ep, p) in enumerate(filas):
        sentido = "PC->pedalera" if ep < 0x80 else "pedalera->PC"
        cl = p[11] if len(p) > 11 else -1
        clases[(sentido, cl)] += 1
        largo = len(p) > 100
        if sentido == "PC->pedalera" or largo:
            print(f"{t - t0:9.3f}s {sentido} ep={ep:#04x} len={len(p):5d} clase={cl:#04x} {p[:36].hex(' ')}")
        for m in marcas:
            o = p.find(m)
            while o >= 0:
                print(f"           >>> marca {m.decode()!r} en el mensaje #{k} ({sentido}), desplazamiento {o}")
                o = p.find(m, o + 1)
        if largo and a.volcar:
            open(os.path.join(a.volcar, f"{k:04d}_{sentido[:2]}_{len(p)}.bin"), "wb").write(p)
    print("\nResumen (sentido, clase): cantidad")
    for (s, c), n in sorted(clases.items()):
        print(f"  {s:13s} clase {c:#04x}: {n}")


if __name__ == "__main__":
    main()
