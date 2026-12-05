"""Gera o ícone do app (só o logo CA, opção 1) a partir do ícone A do site."""
import sys, os
from PIL import Image, ImageDraw, ImageFilter

# Imagem de origem guardada no próprio repositório (o site bloqueia download por robô).
ORIGEM = os.path.join(os.path.dirname(os.path.abspath(__file__)), "icone-origem.png")
src = Image.open(ORIGEM).convert("RGB").resize((1024, 1024))

S = 1024
# fundo escuro com luz suave no centro
bg = Image.new("RGB", (S, S))
cx, cy, r0, r1 = 512, 400, 40, 760
px = bg.load()
stops = [(0.0, (0x3a, 0x3b, 0x3e)), (0.45, (0x1d, 0x1e, 0x21)), (1.0, (0x08, 0x09, 0x0b))]
for y in range(S):
    for x in range(S):
        t = max(0.0, min(1.0, (((x - cx) ** 2 + (y - 512) ** 2) ** 0.5 - r0) / (r1 - r0)))
        for i in range(len(stops) - 1):
            a, ca = stops[i]; b, cb = stops[i + 1]
            if t <= b:
                k = (t - a) / (b - a)
                px[x, y] = tuple(int(ca[j] + (cb[j] - ca[j]) * k) for j in range(3))
                break

# recorte do logo com transparência (pixels claros ou azuis)
sx, sy, sw, sh = 230, 275, 560, 305
logo = src.crop((sx, sy, sx + sw, sy + sh)).convert("RGBA")
lp = logo.load()
for y in range(sh):
    for x in range(sw):
        r, g, b, _ = lp[x, y]
        lum = (r + g + b) / 3
        blue = b - max(r, g)
        a = max((lum - 55) / 45, (blue - 25) / 30)
        lp[x, y] = (r, g, b, int(max(0, min(1, a)) * 255))

w = 880
h = round(w * sh / sw)
logo = logo.resize((w, h), Image.LANCZOS)
dx, dy = (S - w) // 2, (S - h) // 2
# sombra
sombra = Image.new("RGBA", (S, S), (0, 0, 0, 0))
alpha = logo.split()[3].point(lambda v: int(v * 0.6))
sombra.paste((0, 0, 0, 255), (dx, dy + 10), alpha)
sombra = sombra.filter(ImageFilter.GaussianBlur(15))
out = bg.convert("RGBA")
out = Image.alpha_composite(out, sombra)
out.alpha_composite(logo, (dx, dy))
destino = sys.argv[1] if len(sys.argv) > 1 else "assets/icon-only.png"
out.convert("RGB").save(destino)
print("ícone gerado", out.size)

# Android (ícone adaptável, Android 8+): fundo e logo separados. Sem estes dois arquivos
# o Android mostra o ícone padrão do Capacitor no lugar do logo.
pasta = os.path.dirname(destino) or "."
bg.save(os.path.join(pasta, "icon-background.png"))
# O gerador já põe margem de segurança (o Android recorta em círculo/gota); o logo ocupa a largura toda aqui.
wf = 900
hf = round(wf * sh / sw)
logo_f = logo.resize((wf, hf), Image.LANCZOS)
fx, fy = (S - wf) // 2, (S - hf) // 2
frente = Image.new("RGBA", (S, S), (0, 0, 0, 0))
sombra_f = Image.new("RGBA", (S, S), (0, 0, 0, 0))
sombra_f.paste((0, 0, 0, 255), (fx, fy + 8), logo_f.split()[3].point(lambda v: int(v * 0.6)))
frente = Image.alpha_composite(frente, sombra_f.filter(ImageFilter.GaussianBlur(12)))
frente.alpha_composite(logo_f, (fx, fy))
frente.save(os.path.join(pasta, "icon-foreground.png"))
print("ícone Android (fundo + logo) gerado")
