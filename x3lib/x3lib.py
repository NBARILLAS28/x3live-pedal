"""x3lib — leer, editar y escribir bundles .x3m del Line 6 POD X3 Live (offline, sin USB).

Formato: cabecera 'X3MM' de 16 bytes + 256 registros de 2048 bytes.
Índice de registro = ((banco-1)*4 + canal)*2 + (tone-1), banco 1..32, canal A..D (0..3), tone 1..2.
Cada registro: campos del tone (0-227) + 12 bloques de 140 bytes desde el 228.
Parámetros de bloque: pares (tag u32, float32) desde base+12; último par tag 0.

Regla de seguridad: todo lo que no se modifica explícitamente se conserva byte a byte.
"""
import struct, shutil, hashlib, os, sys, time
import x3data as D

HDR = 16
REC = 2048
NREC = 256
SIZE = HDR + NREC * REC          # 524304
BLK0, BLKSZ = 228, 140
MAXPAIRS = (BLKSZ - 12) // 8     # 16 pares por bloque (incluye el terminador)
CH = "ABCD"


def index(bank, ch, tone=1):
    """bank 1..32, ch 'A'..'D' (o 0..3), tone 1..2 -> índice 0..255"""
    c = CH.index(ch.upper()) if isinstance(ch, str) else ch
    assert 1 <= bank <= 32 and 0 <= c <= 3 and tone in (1, 2)
    return ((bank - 1) * 4 + c) * 2 + (tone - 1)


def label(i):
    ch, t = divmod(i, 2)
    return f"{ch // 4 + 1:02d}{CH[ch % 4]}-T{t + 1}"


class Block:
    """Vista editable de un bloque de 140 bytes dentro de un Tone."""

    def __init__(self, tone, n):
        self.tone, self.n = tone, n
        self.base = BLK0 + BLKSZ * n

    @property
    def name_slot(self): return D.BLOCKS[self.n]

    def _u16(self, off): return struct.unpack_from("<H", self.tone.raw, self.base + off)[0]
    def _set16(self, off, v): struct.pack_into("<H", self.tone.raw, self.base + off, v)

    id = property(lambda s: s._u16(0), lambda s, v: s._set16(0, v))
    cat = property(lambda s: s._u16(2), lambda s, v: s._set16(2, v))
    on = property(lambda s: bool(s.tone.raw[s.base + 8]),
                  lambda s, v: s.tone.raw.__setitem__(s.base + 8, 1 if v else 0))

    def params(self):
        """dict tag -> float, en el orden almacenado."""
        out, o = {}, self.base + 12
        for _ in range(MAXPAIRS):
            t, f = struct.unpack_from("<If", self.tone.raw, o)
            if t == 0: break
            out[t] = f
            o += 8
        return out

    def set_params(self, params):
        """Reescribe la lista de parámetros (dict tag->float). Pone nº de parámetros en base+11."""
        items = list(params.items())
        if len(items) > MAXPAIRS - 1:
            raise ValueError("demasiados parámetros")
        o = self.base + 12
        for t, f in items:
            struct.pack_into("<If", self.tone.raw, o, t, f); o += 8
        end = self.base + BLKSZ
        self.tone.raw[o:end] = bytes(end - o)          # terminador + relleno a cero
        self.tone.raw[self.base + 11] = len(items)

    def set(self, tag, value):
        """Cambia un parámetro existente o lo agrega. tag: int completo, o 'tN' / nombre de perilla."""
        tag = self.resolve(tag)
        p = self.params(); p[tag] = float(value); self.set_params(p)

    def resolve(self, key):
        if isinstance(key, int): return key
        k = key.strip()
        if k.lower().startswith("t") and k[1:].isdigit(): return 0x3f100000 + int(k[1:])
        for tag, nm in self.knob_names().items():
            if nm.lower() == k.lower(): return tag
        raise KeyError(f"perilla desconocida: {key!r}")

    # ---- nombres -----------------------------------------------------------
    def model_name(self):
        c, i = self.cat, self.id
        if self.n == 0:
            tbl = {D.CAT_AMP_GTR: D.AMPS_GTR, D.CAT_AMP_BASS: D.AMPS_BASS, D.CAT_PREAMP: D.PREAMPS}.get(c, {})
            return tbl.get(i, f"amp cat{c} id{i}") if not (c == 2 and i == 0) else "No Amp"
        if self.n == 1:
            tbl = {D.CAT_CAB_GTR: D.CABS_GTR, D.CAT_CAB_BASS: D.CABS_BASS}.get(c, {})
            return tbl.get(i, "No Cabinet" if i == 0 else f"cab cat{c} id{i}")
        return D.EFFECTS.get((c, i), (f"cat{c} id{i}", {}))[0]

    def knob_names(self):
        if self.n == 0 and self.cat in (D.CAT_AMP_GTR, D.CAT_AMP_BASS, D.CAT_PREAMP):
            tbl = {D.CAT_AMP_GTR: D.KNOB_GTR, D.CAT_AMP_BASS: D.KNOB_BASS, D.CAT_PREAMP: D.KNOB_PRE}[self.cat]
            if self.cat == D.CAT_PREAMP and self.id not in (1, 4): tbl = D.KNOB_PRE_OTHER.get(self.id, {})
            return {0x3f100000 + k: v for k, v in tbl.items()}
        return D.EFFECTS.get((self.cat, self.id), ("", {}))[1] if self.n > 1 else {}

    def describe(self):
        names = self.knob_names()
        ps = ", ".join(f"{names.get(t, hex(t))}={f:.3g}" for t, f in self.params().items())
        return f"{self.name_slot:7s} {'ON ' if self.on else 'off'} {self.model_name()}  [{ps}]"


class Tone:
    def __init__(self, raw, idx=0):
        assert len(raw) == REC
        self.raw, self.idx = bytearray(raw), idx

    name = property(
        lambda s: bytes(s.raw[:16]).split(b"\0")[0].decode("latin1"),
        lambda s, v: s.raw.__setitem__(slice(0, 16), v.encode("latin1")[:16].ljust(16, b"\0")))
    dual_tone = property(lambda s: bool(s.raw[85]), lambda s, v: s.raw.__setitem__(85, 1 if v else 0))
    pedal_control = property(lambda s: s.raw[54], lambda s, v: s.raw.__setitem__(54, v))   # solo Tone 1
    footswitch = property(lambda s: s.raw[87], lambda s, v: s.raw.__setitem__(87, v))
    tempo = property(lambda s: struct.unpack_from("<f", s.raw, 56)[0],
                     lambda s, v: struct.pack_into("<f", s.raw, 56, v))

    delay_note = property(lambda s: s.raw[81], lambda s, v: s.raw.__setitem__(81, v))      # índice en D.DELAY_NOTES

    def sync_delay_time(self):
        """Con una nota (no Off) el Time del delay sale de BPM x pulsos, como hace GearBox. Devuelve True si lo cambió."""
        n = self.delay_note
        d = self.block("delay")
        if not (1 <= n < len(D.DELAY_NOTES)) or d.cat != 514 or 0x3f100000 not in d.params(): return False
        ms = min(2000.0, max(20.0, 60000.0 / self.tempo * D.DELAY_NOTES[n][1]))
        d.set_params({**d.params(), 0x3f100000: (ms - 20) / 1980})
        return True

    def block(self, key):
        n = key if isinstance(key, int) else D.BLOCKS.index(key)
        return Block(self, n)

    blocks = property(lambda s: [Block(s, n) for n in range(12)])

    def is_empty(self): return not any(self.raw)

    def describe(self):
        h = (f"{label(self.idx)} '{self.name}'  tempo={self.tempo:.0f}  "
             f"FS={D.FOOTSWITCH.get(self.footswitch, self.footswitch)}")
        if self.idx % 2 == 0:
            h += f"  PedalCtl={D.PEDAL_CONTROL.get(self.pedal_control, self.pedal_control)}"
        else:
            h += f"  DualTone={'on' if self.dual_tone else 'off'}"
        return h + "\n  " + "\n  ".join(b.describe() for b in self.blocks)


class Bundle:
    def __init__(self, data):
        if len(data) != SIZE or data[:4] != b"X3MM":
            raise ValueError("no es un .x3m válido (tamaño/cabecera)")
        self.header = bytearray(data[:HDR])
        self.tones = [Tone(data[HDR + i * REC: HDR + (i + 1) * REC], i) for i in range(NREC)]

    @classmethod
    def load(cls, path):
        with open(path, "rb") as f: return cls(f.read())

    def to_bytes(self):
        return bytes(self.header) + b"".join(bytes(t.raw) for t in self.tones)

    def save(self, path, backup=True):
        """Guarda; si el destino existe y backup=True, copia antes un respaldo con sello de tiempo."""
        if backup and os.path.exists(path):
            shutil.copy2(path, f"{path}.bak-{time.strftime('%Y%m%d-%H%M%S')}")
        data = self.to_bytes()
        assert len(data) == SIZE
        with open(path, "wb") as f: f.write(data)
        return hashlib.sha256(data).hexdigest()

    def get(self, bank, ch, tone=1): return self.tones[index(bank, ch, tone)]

    # ---- operaciones sobre canales (par Tone1+Tone2) ---------------------------
    def copy_channel(self, src, dst):
        """src, dst = (banco, canal). Copia ambos tones; el nombre queda igual."""
        for t in (1, 2):
            a, b = index(*src, t), index(*dst, t)
            self.tones[b].raw[:] = self.tones[a].raw

    def swap_channels(self, a, b):
        for t in (1, 2):
            i, j = index(*a, t), index(*b, t)
            self.tones[i].raw, self.tones[j].raw = self.tones[j].raw, self.tones[i].raw

    def clear_channel(self, ch):
        for t in (1, 2): self.tones[index(*ch, t)].raw[:] = bytes(REC)

    def listing(self):
        for t in self.tones[0::2]:
            t2 = self.tones[t.idx + 1]
            yield f"{label(t.idx)[:3]}  {t.name:16s} | T2 {t2.name:16s} DT={'si' if t2.dual_tone else 'no'}"

    def diff(self, other):
        """Lista de (índice, offsets_distintos[:5]) para tones que cambian."""
        out = []
        for a, b in zip(self.tones, other.tones):
            if a.raw != b.raw:
                offs = [i for i in range(REC) if a.raw[i] != b.raw[i]]
                out.append((a.idx, offs))
        return out


def _cli(argv):
    import argparse
    ap = argparse.ArgumentParser(prog="x3lib", description="Editor offline de bundles .x3m (POD X3 Live)")
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("list"); p.add_argument("file")
    p = sub.add_parser("show"); p.add_argument("file"); p.add_argument("bank", type=int); p.add_argument("ch")
    p = sub.add_parser("diff"); p.add_argument("a"); p.add_argument("b")
    p = sub.add_parser("rename"); p.add_argument("file"); p.add_argument("bank", type=int)
    p.add_argument("ch"); p.add_argument("tone", type=int); p.add_argument("name"); p.add_argument("-o", "--out", required=True)
    p = sub.add_parser("l6t", help="ver un .l6t"); p.add_argument("file")
    p = sub.add_parser("import-l6t", help="copiar un .l6t a un tone de un .x3m")
    p.add_argument("bundle"); p.add_argument("l6t"); p.add_argument("bank", type=int); p.add_argument("ch")
    p.add_argument("tone", type=int); p.add_argument("-o", "--out", required=True)
    p = sub.add_parser("export-l6t", help="guardar un tone de un .x3m como .l6t")
    p.add_argument("bundle"); p.add_argument("bank", type=int); p.add_argument("ch"); p.add_argument("tone", type=int)
    p.add_argument("-o", "--out", required=True)
    a = ap.parse_args(argv)
    if a.cmd == "list":
        for l in Bundle.load(a.file).listing(): print(l)
    elif a.cmd == "show":
        b = Bundle.load(a.file)
        for t in (1, 2): print(b.get(a.bank, a.ch, t).describe())
    elif a.cmd == "diff":
        A, B = Bundle.load(a.a), Bundle.load(a.b)
        for i, offs in A.diff(B): print(label(i), A.tones[i].name, "->", B.tones[i].name, f"{len(offs)} bytes", offs[:8])
    elif a.cmd == "l6t":
        import l6t; print(l6t.L6Tone.load(a.file).describe())
    elif a.cmd == "import-l6t":
        import l6t
        b, t = Bundle.load(a.bundle), l6t.L6Tone.load(a.l6t)
        tone = b.get(a.bank, a.ch, a.tone); rep = t.apply_to(tone)
        tone.name = os.path.splitext(os.path.basename(a.l6t))[0][:16]
        print(tone.describe())
        for k, v in rep.items():
            if v: print(f"  [{k}]", v)
        print("sha256", b.save(a.out, backup=False))
    elif a.cmd == "export-l6t":
        import l6t
        t = Bundle.load(a.bundle).get(a.bank, a.ch, a.tone)
        data = l6t.export_tone(t)
        with open(a.out, "wb") as f: f.write(data)
        print(f"{a.out}: {len(data)} bytes  ({t.name})")
    elif a.cmd == "rename":
        b = Bundle.load(a.file); b.get(a.bank, a.ch, a.tone).name = a.name
        print("sha256", b.save(a.out, backup=False))


if __name__ == "__main__":
    _cli(sys.argv[1:])
