"""Exporta cada tone de un .x3m a .l6t, lo vuelve a importar y compara bloques (modelo, ON/OFF, posición, perillas).
Uso: python tests/test_export_l6t.py "<bundle>.x3m" """
import sys, os, struct
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "x3lib"))
import x3lib as X, l6t as L, x3data as D

b = X.Bundle.load(sys.argv[1])
bad = n = 0
for i, t in enumerate(b.tones):
    if not t.raw[0]: continue
    r = L.L6Tone(L.export_tone(t))
    n += 1
    mods = {}
    for m in r.mods:
        if m.block: mods[m.block] = m
    for k, nm in enumerate(D.BLOCKS):
        a = t.block(k)
        if nm == "fxloop" and not (a.cat == D.CAT_MISC and a.id == 10): continue
        if not (a.cat or a.id) and nm != "amp": continue
        m = mods.get(nm)
        if m is None: bad += 1; print("FALTA", X.label(i), nm); continue
        pos = (struct.unpack_from("<H", t.raw, a.base + 4)[0], struct.unpack_from("<H", t.raw, a.base + 6)[0])
        fl = {tg: round(v, 5) for tg, f, v in m.params if f == 1}
        orig = {tg: round(v, 5) for tg, v in a.params().items()}
        if (m.cat, 0 if m.cat == 0x207 else m.id, m.on, (m.slot, m.group)) != (a.cat, a.id, a.on, pos) or fl != orig:
            bad += 1; print("DIFIERE", X.label(i), t.name, nm)
    if abs(r.tempo - t.tempo) > 1e-3: bad += 1; print("tempo", X.label(i))
print("tones exportados:", n, "| diferencias:", bad)
print("TODO OK" if bad == 0 else "HAY DIFERENCIAS")
