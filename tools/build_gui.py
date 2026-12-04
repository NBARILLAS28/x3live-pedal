"""Genera gui/data.json (tablas de x3data) y gui/my-xpedal.html (un solo archivo, sin dependencias)."""
import base64, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "x3lib"))
import x3data as D  # noqa: E402


def tbl(d):
    return {str(k): v for k, v in d.items()}


def build_data():
    eff = {f"{c},{i}": [n, {str(t): k for t, k in kn.items()}] for (c, i), (n, kn) in D.EFFECTS.items()}
    return {
        "blocks": D.BLOCKS,
        "ampsGtr": tbl(D.AMPS_GTR), "ampsBass": tbl(D.AMPS_BASS), "preamps": tbl(D.PREAMPS),
        "cabsGtr": tbl(D.CABS_GTR), "cabsBass": tbl(D.CABS_BASS),
        "knobGtr": {str(0x3f100000 + k): v for k, v in D.KNOB_GTR.items()},
        "knobBass": {str(0x3f100000 + k): v for k, v in D.KNOB_BASS.items()},
        "knobPre": {str(0x3f100000 + k): v for k, v in D.KNOB_PRE.items()},
        "knobPreOther": {str(i): {str(0x3f100000 + k): v for k, v in d.items()} for i, d in D.KNOB_PRE_OTHER.items()},
        "preTags": {str(i): [0x3f100000 + k for k in t] for i, t in D.PRE_TAGS.items()},
        "effects": eff,
        "pedalControl": tbl(D.PEDAL_CONTROL), "footswitch": tbl(D.FOOTSWITCH),
    }


def main():
    gui = os.path.join(ROOT, "gui")
    data = build_data()
    with open(os.path.join(gui, "data.json"), "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    rd = lambda n: open(os.path.join(gui, n), encoding="utf-8").read()
    html = rd("index.tpl.html")
    with open(os.path.join(gui, "icon-128.png"), "rb") as f:                # icono del programa, incrustado (un solo archivo)
        icono = "data:image/png;base64," + base64.b64encode(f.read()).decode()
    html = html.replace("__ICON__", icono)
    html = (html.replace("/*__CSS__*/", rd("style.css"))
                .replace("/*__DATA__*/", "const DATA = " + json.dumps(data, ensure_ascii=False) + ";")
                .replace("/*__CORE__*/", rd("core.js"))
                .replace("/*__UI__*/", rd("ui.js")))
    out = os.path.join(gui, "my-xpedal.html")
    with open(out, "w", encoding="utf-8") as f:
        f.write(html)
    pub = os.path.join(ROOT, "public")                      # carpeta que publica Cloudflare Workers (assets estáticos)
    os.makedirs(pub, exist_ok=True)
    with open(os.path.join(pub, "index.html"), "w", encoding="utf-8") as f:
        f.write(html)
    print("OK", out, len(html), "bytes (copia en public/index.html)")


if __name__ == "__main__":
    main()
