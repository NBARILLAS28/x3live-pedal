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
        return set(D.EFFECTS.get((cat, m.id), ("", {}))[1])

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
            b.cat, b.id, b.on = m.cat if m.cat != 0x20b else 523, m.id, m.on
            # posición en la cadena: el .x3m guarda slot en base+4 y grupo en base+6 (grupo 2 = antes del amp,
            # 3 = amp/cab/EQ, 5 = después). Es lo que decide el interruptor PRE/POST de Mod/Delay/Reverb/Vol.
            struct.pack_into("<HH", tone.raw, b.base + 4, m.slot, 0)
            struct.pack_into("<H", tone.raw, b.base + 6, m.group)
            allowed = self._allowed_tags(m)
            fl = {}
            for t, f, v in m.params:
                if f != 1: report["int_params"].append((blk, hex(t), v))
                elif t in allowed: fl[t] = float(v)
                else: report["dropped"].append((blk, hex(t), round(v, 4)))
            # tags conocidos del modelo que el .l6t no trae: valor por defecto (Max Vol = 1, resto 0.5)
            for t, nm in D.EFFECTS.get((523 if m.cat == 0x20b else m.cat, m.id), ("", {}))[1].items():
                if t not in fl and not nm.endswith("?"):
                    fl[t] = 1.0 if nm == "Max Vol" else 0.5; report.setdefault("filled", []).append((blk, nm))
            keep = fl
            b.set_params(keep)
        for blk in D.BLOCKS:
            if blk not in seen and blk != "fxloop":
                tone.block(blk).on = False; report["absent_blocks_off"].append(blk)
        if self.tempo: tone.tempo = self.tempo
        return report
