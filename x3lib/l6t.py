"""l6t — lector de tones .l6t de Line 6 (GearBox) y conversión a un tone de bundle .x3m.

Formato (big-endian, contenedor tipo IFF):
  FORM 'L6PA' > PINF, LIST 'PATC' > LIST 'MODL' x N, LIST 'UNFO' (IDAT fecha, IAMP nombre del amp; UTF-16BE)
  MODL = MINF (6 x u16: cat, id, grupo, slot, ?, on) + PARM x n (tag u32, flag u32, valor u32)
         flag 1 = float32, flag 0 = entero. El primer MODL es el del tone (tag 0x3f200001 = tempo).
  cat/id usan los mismos códigos que el .x3m (amp 2/3/4, cab 0x102/0x103, stomp 0x200/0x205/0x20a,
  delay 0x202, mod 0x203, reverb 0x204, wah 0x206, vol 0x207, misc 0x20b, EQ 0x20c).
"""
import struct
import x3data as D
import x3lib as X

TEMPO_TAG = 0x3f200001
# cat l6t -> bloque del x3m. 0x20b es compartido: id 0 gate, id 1 comp (id 10 = FX loop en X3).
_CAT_BLOCK = {2: "amp", 3: "amp", 4: "amp", 0x102: "cab", 0x103: "cab",
              0x200: "stomp", 0x205: "stomp", 0x20a: "stomp",
              0x203: "mod", 0x202: "delay", 0x204: "reverb", 0x206: "wah", 0x207: "vol", 0x20c: "eq"}
_MISC_BLOCK = {0: "gate", 1: "comp", 10: "fxloop"}


class Module:
    def __init__(self, cat, id_, group, slot, c, on, params):
        self.cat, self.id, self.group, self.slot, self.c, self.on = cat, id_, group, slot, c, bool(on)
        self.params = params            # lista de (tag, flag, valor) en orden de archivo

    @property
    def block(self):
        if self.cat == 0x20b: return _MISC_BLOCK.get(self.id)
        return _CAT_BLOCK.get(self.cat)

    def model_name(self):
        tbl = {2: D.AMPS_GTR, 3: D.AMPS_BASS, 4: D.PREAMPS, 0x102: D.CABS_GTR, 0x103: D.CABS_BASS}.get(self.cat)
        if tbl is not None: return tbl.get(self.id, f"cat{self.cat:#x} id{self.id}")
        return D.EFFECTS.get((self.cat if self.cat != 0x20b else 523, self.id), (f"cat{self.cat:#x} id{self.id}",))[0]


class L6Tone:
    def __init__(self, data):
        if data[:4] != b"FORM" or data[8:12] != b"L6PA":
            raise ValueError("no es un .l6t (FORM/L6PA)")
        self.tempo, self.modules, self.date, self.amp_name = None, [], "", ""
        self._walk(data, 12, 8 + struct.unpack(">I", data[4:8])[0], None)

    @classmethod
    def load(cls, path):
        with open(path, "rb") as f: return cls(f.read())

    @staticmethod
    def _utf16(b): return b.decode("utf-16-be", "ignore").rstrip("\0")

    def _walk(self, b, o, end, cur):
        while o + 8 <= end:
            tag, n = b[o:o + 4], struct.unpack(">I", b[o + 4:o + 8])[0]
            body = b[o + 8:o + 8 + n]
            if tag in (b"FORM", b"LIST"):
                if b[o + 8:o + 12] == b"MODL": cur = {"minf": None, "parms": []}
                self._walk(b, o + 12, o + 8 + n, cur)
                if b[o + 8:o + 12] == b"MODL": self._close(cur); cur = None
            elif tag == b"MINF" and cur is not None and len(body) >= 12:
                cur["minf"] = struct.unpack(">6H", body[:12])
            elif tag == b"PARM" and cur is not None and len(body) == 12:
                t, fl = struct.unpack(">II", body[:8])
                v = struct.unpack(">f" if fl == 1 else ">I", body[8:12])[0]
                cur["parms"].append((t, fl, v))
            elif tag == b"IDAT": self.date = self._utf16(body)
            elif tag == b"IAMP": self.amp_name = self._utf16(body)
            o += 8 + n + (n & 1)

    def _close(self, cur):
        m = cur["minf"]
        if m is None: return
        if cur is not None and not self.modules and self.tempo is None and m[0] == 0x3e70:   # MODL del tone
            for t, fl, v in cur["parms"]:
                if t == TEMPO_TAG: self.tempo = v
            self.tone_parms = cur["parms"]
            self.modules.append(None)           # marcador del MODL del tone (índice 0)
            return
        self.modules.append(Module(m[0], m[1], m[2], m[3], m[4], m[5], cur["parms"]))

    @property
    def mods(self): return [m for m in self.modules if m is not None]

    def describe(self):
        h = f"'{self.amp_name}' fecha={self.date} tempo={self.tempo}"
        rows = [f"  {m.block or '?':7s} g{m.group} s{m.slot} {'ON ' if m.on else 'off'} {m.model_name()}  "
                f"({len(m.params)} params)" for m in self.mods]
        return h + "\n" + "\n".join(rows)

    @staticmethod
    def _allowed_tags(m):
        """Tags que el .x3m usa para ese modelo (los demás del .l6t se reportan, no se copian)."""
        if m.cat in (2,): return {0x3f100000 + k for k in D.KNOB_GTR}
        if m.cat in (3, 4): return {0x3f100000 + k for k in range(12)}
        if m.cat in (0x102, 0x103): return set()
        cat = 523 if m.cat == 0x20b else m.cat
        return set(D.EFFECTS.get((cat, 0 if m.cat == 0x207 else m.id), ("", {}))[1])

    # ---- conversión a un tone .x3m ------------------------------------------------------
    def apply_to(self, tone):
        """Escribe este .l6t sobre `tone` (x3lib.Tone). Devuelve un informe de lo no mapeado.
        - Bloques presentes en el .l6t: se copian id, cat, ON/OFF y los parámetros flotantes (flag 1).
        - Bloques ausentes del .l6t: quedan APAGADOS (se conserva su modelo actual).
        - Parámetros enteros (flag 0), módulos sin bloque equivalente y los 16 parámetros máx.: se reportan.
        """
        report = {"unmapped_modules": [], "int_params": [], "dropped": [], "absent_blocks_off": []}
        seen = set()
        for m in self.mods:
            blk = m.block
            if blk is None or blk in seen:
                report["unmapped_modules"].append(f"cat{m.cat:#x} id{m.id} grupo{m.group} slot{m.slot} on={int(m.on)}")
                continue
            seen.add(blk)
            b = tone.block(blk)
            mid = 0 if m.cat == 0x207 else m.id          # GearBox nuevo guarda el Volume Pedal con id 3; el .x3m usa 0
            b.cat, b.id, b.on = m.cat if m.cat != 0x20b else 523, mid, m.on
            # posición en la cadena: el .x3m guarda slot en base+4 y grupo en base+6 (grupo 2 = antes del amp,
            # 3 = amp/cab/EQ, 5 = después). Es lo que decide el interruptor PRE/POST de Mod/Delay/Reverb/Vol.
            struct.pack_into("<HH", tone.raw, b.base + 4, m.slot, 0)
            struct.pack_into("<H", tone.raw, b.base + 6, m.group)
            allowed = self._allowed_tags(m)
            fl = {}
            for t, f, v in m.params:
                if f != 1 and m.cat == 0x202 and t == 0x3f200000 and v < len(D.DELAY_NOTES): tone.raw[81] = v      # subdivisión del delay
                elif f != 1: report["int_params"].append((blk, hex(t), v))
                elif t in allowed: fl[t] = float(v)
                else: report["dropped"].append((blk, hex(t), round(v, 4)))
            # tags conocidos del modelo que el .l6t no trae: valor por defecto (Max Vol = 1, resto 0.5)
            for t, nm in D.EFFECTS.get((523 if m.cat == 0x20b else m.cat, mid), ("", {}))[1].items():
                if t not in fl and not nm.endswith("?"):
                    fl[t] = 1.0 if nm == "Max Vol" else 0.5; report.setdefault("filled", []).append((blk, nm))
            keep = fl
            b.set_params(keep)
        for blk in D.BLOCKS:
            if blk not in seen and blk != "fxloop":
                tone.block(blk).on = False; report["absent_blocks_off"].append(blk)
        if self.tempo: tone.tempo = self.tempo
        return report


# ---- exportar un tone .x3m -> .l6t -------------------------------------------------------------
# El .x3m no guarda todo lo que trae un .l6t (parámetros enteros, tags 3f20xxxx, módulo 0x20b id 2, asignación de
# footswitch/pedal del tone). Esos campos se rellenan con valores neutros tomados de los .l6t de fábrica de Line 6.
# Los parámetros del .x3m (modelos, ON/OFF, posición, perillas, tempo) se copian tal cual.
_EXTRA_INT = {512: (0x3f100003, 0x3f100004, 0x3f100005), 522: (0x3f100003, 0x3f100004, 0x3f100005),
              514: (0x3f200000,), 515: (0x3f200000,)}
# Campos del tone que SÍ salen del .x3m (verificados comparando con tones guardados por GearBox, 2026-11-30):
#   float @56 tempo -> 3f200001 | float @60 -> 3f20001f | float @96 -> 3f200025 | float @100 -> 3f200017
#   byte 54 pedal control -> 3f200024 | byte 85 -> 3f20001e | byte 87 footswitch -> 3f200020 | byte 86 -> 3f200022
#   float @68 -> módulo 0x20b id 2 (3f100000) | byte 82 -> entero de la cabina | byte 81 -> entero del delay (3f200000)
#   bytes 40,41 -> módulo 0x20b id 12 (3f200009/a) | bytes 43-45 -> id 13 (3f20000b/c/d) | bytes 46-48 -> id 14 (3f20000e/f/10)
# El resto (3f200021, 3f200023, 3f200006...) lleva el valor constante que escribe GearBox.
def _tone_parms(raw):
    u = lambda o: raw[o]
    fl = lambda o: struct.unpack_from("<f", raw, o)[0]
    z = lambda x: 0.0 if abs(x) < 1e-6 else x
    return [(0x3f200001, 1, fl(56)), (0x3f200006, 0, 0), (0x3f200016, 0, 0), (0x3f200017, 1, fl(100)),
            (0x3f200018, 0, 0), (0x3f20001e, 0, u(85)), (0x3f20001f, 1, z(fl(60))), (0x3f200020, 0, u(87)),
            (0x3f200021, 0, 6), (0x3f200022, 0, u(86)), (0x3f200023, 0, 0x3f010001), (0x3f200024, 0, u(54)),
            (0x3f200025, 1, fl(96)), (0x3f200026, 1, 0.0), (0x3f200027, 0, 0)]
_PINF = bytes.fromhex("00000002000c00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001150000")      # versión de formato que escribe GearBox 3.72


def _chunk(tag, body):
    return tag + struct.pack(">I", len(body)) + body + (b"\0" if len(body) & 1 else b"")


def _list(kind, children):
    body = kind + b"".join(children)
    return b"LIST" + struct.pack(">I", len(body)) + body


def _modl(cat, id_, group, slot, on, params):
    ch = [_chunk(b"MINF", struct.pack(">6H", cat, id_, group, slot, 0, 1 if on else 0))]
    for t, fl, v in params:
        raw = struct.pack(">f", v) if fl == 1 else struct.pack(">I", v)
        ch.append(_chunk(b"PARM", struct.pack(">II", t, fl) + raw))
    return _list(b"MODL", ch)


def export_tone(tone, date=None):
    """Convierte un x3lib.Tone en los bytes de un .l6t."""
    import time
    mods = []
    for n, nm in enumerate(D.BLOCKS):
        b = tone.block(n)
        slot = struct.unpack_from("<H", tone.raw, b.base + 4)[0]
        group = struct.unpack_from("<H", tone.raw, b.base + 6)[0]
        if nm == "fxloop" and not (b.cat == D.CAT_MISC and b.id == 10): continue
        if b.cat == 0 and b.id == 0 and nm != "amp": continue
        ps = [(t, 1, float(f)) for t, f in b.params().items()]
        have = {t for t, _, _ in ps}
        ps += [(t, 0, 0) for t in _EXTRA_INT.get(b.cat, ()) if t not in have]
        if b.cat in (258, 259) and not ps: ps = [(0x3f000000, 0, tone.raw[82])]
        if b.cat == 514: ps = [(t, fl, tone.raw[81] if t == 0x3f200000 else v) for t, fl, v in ps]
        mid = 3 if b.cat == 519 else b.id        # GearBox actual guarda el Volume Pedal con id 3
        mods.append((group, slot, n, _modl(b.cat, mid, group, slot, b.on, ps)))
        if nm == "cab":      # módulo 0x20b id 2 (grupo 3, slot 3): sin bloque equivalente en el .x3m
            mods.append((3, 3, 99, _modl(0x20b, 2, 3, 3, True,
                                         [(0x3f100000, 1, struct.unpack_from("<f", tone.raw, 68)[0])])))
    r = tone.raw
    for i, (mid, tags, vals) in enumerate(((12, (9, 10), (r[40], r[41])), (13, (11, 12, 13), (r[43], r[44], r[45])),
                                           (14, (14, 15, 16, 17), (r[46], r[47], r[48], 0)))):
        mods.append((2, 13 + i, 98, _modl(0x20b, mid, 2, 13 + i, True,
                                          [(0x3f200000 + t, 0, v) for t, v in zip(tags, vals)])))
    rank = {2: 0, 3: 1, 5: 2}
    mods.sort(key=lambda m: (rank.get(m[0], 9), m[1], m[2]))
    tparms = _tone_parms(tone.raw)
    amp = tone.block("amp")
    tbl = {2: D.AMPS_GTR, 3: D.AMPS_BASS, 4: D.PREAMPS}.get(amp.cat, {})
    u16 = lambda s: s.encode("utf-16-be")
    unfo = _list(b"UNFO", [_chunk(b"IDAT", u16(str(int(date or time.time())))), _chunk(b"IAMP", u16(tbl.get(amp.id, ""))),
                           _chunk(b"IAPP", u16("GearBox")), _chunk(b"IAPV", u16("3.72"))])
    patc = _list(b"PATC", [_modl(0x3e70, 2, 1, 0, True, tparms)] + [m[3] for m in mods])
    body = b"L6PA" + _chunk(b"PINF", _PINF) + patc + unfo
    return b"FORM" + struct.pack(">I", len(body)) + body
