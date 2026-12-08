"""Genera las opciones de icono de My Xpedal a partir del logo NB.
Uso: python tools/make_icons.py  -> assets/icon.png/.ico/.icns y gui/icon-128.png"""
import os, math
from PIL import Image, ImageDraw, ImageFilter, ImageChops

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(AQUI)
S = 1024

def logo_mask():
    """Logo NB: trazos blancos -> máscara alfa (fondo negro queda transparente)."""
    im = Image.open(os.path.join(RAIZ, "assets", "nb-logo.jpg")).convert("L")
    bb = im.point(lambda v: 255 if v > 60 else 0).getbbox()
    return im.crop(bb)

def tint(mask, size, color):
    m = mask.resize(size, Image.LANCZOS)
    out = Image.new("RGBA", size, color + (0,))
    out.putalpha(m)
    return out

def rounded(size, r, fill):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ImageDraw.Draw(img).rounded_rectangle((0, 0, size - 1, size - 1), r, fill=fill)
    return img

def gradiente(size, c1, c2):
    g = Image.new("RGBA", (size, size))
    px = g.load()
    for y in range(size):
        t = y / (size - 1)
        c = tuple(int(c1[i] + (c2[i] - c1[i]) * t) for i in range(3)) + (255,)
        for x in range(size):
            px[x, y] = c
    return g

def mascara_redondeada(size, r):
    m = Image.new("L", (size, size), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, size - 1, size - 1), r, fill=255)
    return m

def sombra(img_alpha, blur, offset, op=140):
    sh = Image.new("RGBA", img_alpha.size, (0, 0, 0, 0))
    sh.putalpha(img_alpha.point(lambda v: v * op // 255))
    sh = sh.filter(ImageFilter.GaussianBlur(blur))
    out = Image.new("RGBA", img_alpha.size, (0, 0, 0, 0))
    out.alpha_composite(sh, offset)
    return out

# ---------- Opción A: "Sello" — perilla con el logo NB ----------
def opcion_a():
    base = gradiente(S, (30, 30, 34), (8, 8, 10))
    base.putalpha(mascara_redondeada(S, 230))
    d = ImageDraw.Draw(base)
    c = S // 2
    # marcas de perilla (270°) alrededor
    for i in range(0, 31):
        ang = math.radians(135 + i * 9)  # de 135° a 405°
        r1, r2 = 440, 470 if i % 5 else 490
        x1, y1 = c + r1 * math.cos(ang), c + r1 * math.sin(ang)
        x2, y2 = c + r2 * math.cos(ang), c + r2 * math.sin(ang)
        col = (255, 122, 26, 255) if i <= 21 else (90, 90, 96, 255)
        d.line((x1, y1, x2, y2), fill=col, width=14 if i % 5 == 0 else 8)
    # disco de la perilla
    disco = gradiente(700, (58, 58, 64), (20, 20, 24))
    disco.putalpha(Image.new("L", (700, 700), 0))
    m = Image.new("L", (700, 700), 0)
    ImageDraw.Draw(m).ellipse((0, 0, 699, 699), fill=255)
    disco.putalpha(m)
    base.alpha_composite(sombra(m, 18, (c - 350 + 0, c - 350 + 14)).resize((700, 700)), (c - 350, c - 350)) if False else None
    base.alpha_composite(disco, (c - 350, c - 350))
    ImageDraw.Draw(base).ellipse((c - 350, c - 350, c + 349, c + 349), outline=(255, 255, 255, 40), width=4)
    # logo NB centrado
    lg = logo_mask()
    w = 560
    h = int(lg.height * w / lg.width)
    base.alpha_composite(tint(lg, (w, h), (255, 255, 255)), (c - w // 2, c - h // 2))
    # indicador naranja
    d.ellipse((c - 18, c - 350 + 24, c + 18, c - 350 + 60), fill=(255, 122, 26, 255))
    return base

# ---------- Opción B: "Pedal" — pedalera con el logo NB como placa ----------
def opcion_b():
    base = gradiente(S, (255, 140, 40), (214, 74, 8))   # fondo naranja
    base.putalpha(mascara_redondeada(S, 230))
    d = ImageDraw.Draw(base)
    # cuerpo del pedal (vista superior)
    px0, py0, px1, py1 = 190, 130, 834, 894
    cuerpo = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(cuerpo).rounded_rectangle((px0, py0, px1, py1), 90, fill=(20, 20, 24, 255))
    base.alpha_composite(sombra(cuerpo.getchannel("A"), 22, (0, 22), 170))
    base.alpha_composite(cuerpo)
    d = ImageDraw.Draw(base)
    d.rounded_rectangle((px0, py0, px1, py1), 90, outline=(255, 255, 255, 50), width=5)
    # tornillos
    for (x, y) in [(px0 + 52, py0 + 52), (px1 - 52, py0 + 52), (px0 + 52, py1 - 52), (px1 - 52, py1 - 52)]:
        d.ellipse((x - 11, y - 11, x + 11, y + 11), fill=(70, 70, 76, 255))
    # tres perillas pequeñas
    for cx in (S // 2 - 170, S // 2, S // 2 + 170):
        cy = 270
        d.ellipse((cx - 52, cy - 52, cx + 52, cy + 52), fill=(46, 46, 52, 255), outline=(255, 255, 255, 60), width=4)
        d.line((cx, cy, cx + 22, cy - 38), fill=(255, 122, 26, 255), width=9)
    # placa con el logo NB
    pw, ph = 420, 300
    placa = Image.new("RGBA", (pw, ph), (0, 0, 0, 0))
    ImageDraw.Draw(placa).rounded_rectangle((0, 0, pw - 1, ph - 1), 36, fill=(0, 0, 0, 255), outline=(255, 255, 255, 80), width=4)
    lg = logo_mask()
    w = 250
    h = int(lg.height * w / lg.width)
    placa.alpha_composite(tint(lg, (w, h), (255, 255, 255)), ((pw - w) // 2, (ph - h) // 2))
    base.alpha_composite(placa, ((S - pw) // 2, 372))
    # LEDs
    d = ImageDraw.Draw(base)
    for i, cx in enumerate((S // 2 - 60, S // 2, S // 2 + 60)):
        d.ellipse((cx - 13, 705 - 13, cx + 13, 705 + 13), fill=((255, 122, 26) if i < 2 else (80, 80, 86)) + (255,))
    # interruptor de pie
    cx, cy, r = S // 2, 792, 52
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(200, 200, 206, 255), outline=(255, 255, 255, 120), width=4)
    d.ellipse((cx - r + 16, cy - r + 16, cx + r - 16, cy + r - 16), fill=(130, 130, 136, 255))
    return base

def previa(a, b):
    """Hoja comparativa con tamaños reales (256/64/32)."""
    W, H = 1500, 800
    hoja = Image.new("RGB", (W, H), (236, 236, 238))
    for i, (img, nombre) in enumerate(((a, "A"), (b, "B"))):
        x0 = 60 + i * 720
        g = img.resize((460, 460), Image.LANCZOS)
        hoja.paste(g, (x0, 70), g)
        for j, t in enumerate((128, 64, 32)):
            p = img.resize((t, t), Image.LANCZOS)
            hoja.paste(p, (x0 + 500 + (0 if j == 0 else 150 if j == 1 else 150 + 80), 70 + (0 if j == 0 else 0)), p)
        ImageDraw.Draw(hoja).text((x0, 560), f"Opción {nombre}", fill=(20, 20, 20))
    return hoja

if __name__ == "__main__":
    a = opcion_a()                      # elegida por Nery: fondo negro con perilla
    a.save(os.path.join(RAIZ, "assets", "icon.png"))
    a.save(os.path.join(RAIZ, "assets", "icon.ico"), sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (24, 24), (16, 16)])
    a.resize((128, 128), Image.LANCZOS).save(os.path.join(RAIZ, "gui", "icon-128.png"), optimize=True)   # va incrustado en la interfaz
    # .icns para Mac (más adelante): el formato lo escribe Pillow
    try:
        a.save(os.path.join(RAIZ, "assets", "icon.icns"))
    except Exception as e:
        print("icns no generado:", e)
    print("ok")
