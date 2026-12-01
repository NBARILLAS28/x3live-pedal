"""Prueba: leer y volver a escribir un .x3m debe dar bytes idénticos; una edición solo toca el registro editado.
Uso: python tests/test_roundtrip.py ruta/a/bundle.x3m"""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "x3lib"))
import x3lib as X

raw = open(sys.argv[1], "rb").read()
b = X.Bundle(raw)
assert b.to_bytes() == raw, "round-trip NO idéntico"
t = b.get(1, "A", 1)
t.name = "TEST"; t.block("amp").set("Drive", 0.5); t.block("delay").on = False
out = b.to_bytes()
changed = [i for i in range(len(raw)) if raw[i] != out[i]]
assert all(16 <= i < 16 + X.REC for i in changed), "la edición tocó otros registros"
print(f"OK: round-trip idéntico; edición cambió {len(changed)} bytes, solo en el registro 01A-T1")
