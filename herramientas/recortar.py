"""Recorta una figura de una página escaneada.

Uso:
  python -I herramientas/recortar.py <pagina> <x0> <y0> <x1> <y1> <nombre>

  pagina : número de página del manual (1-187)
  x0..y1 : coordenadas en píxeles sobre _paginas/pNNN.png (1280 x 1650)
  nombre : archivo de salida dentro de web/img/ (p. ej. p021-fig04.png)

Ejecutar desde la carpeta del proyecto.
"""
import sys
from pathlib import Path
from PIL import Image, ImageOps

base = Path(__file__).resolve().parent.parent
pag, x0, y0, x1, y1 = (int(v) for v in sys.argv[1:6])
nombre = sys.argv[6]
src = base / "_paginas" / f"p{pag:03d}.png"
out = base / "web" / "img" / nombre
out.parent.mkdir(parents=True, exist_ok=True)

im = Image.open(src).convert("L")
w, h = im.size
pad = 8
box = (max(0, x0 - pad), max(0, y0 - pad), min(w, x1 + pad), min(h, y1 + pad))
crop = ImageOps.autocontrast(im.crop(box), cutoff=1)
crop.save(out, optimize=True)
print(f"{out.relative_to(base)}  {crop.size[0]}x{crop.size[1]}")
