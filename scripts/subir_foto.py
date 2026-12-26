#!/usr/bin/env python3
"""Sube una o varias fotos a la galería de la web (igual que el botón «Subir fotos»).

Uso: ADMIN_TOKEN=... python3 scripts/subir_foto.py foto1.jpg [foto2.jpg ...]
(Solo el organizador puede subir: hace falta el ADMIN_TOKEN del Worker.)
"""
import io, json, subprocess, sys, tempfile, os
from PIL import Image, ImageOps

API = os.environ.get("API", "https://cena-navidad-cachimba.diego-ov4.workers.dev/api/fotos")
TOKEN = os.environ["ADMIN_TOKEN"]

def jpeg(im, max_side, q):
    im = im.copy()
    im.thumbnail((max_side, max_side))
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=q, optimize=True, progressive=True)
    return buf.getvalue(), im.size

for path in sys.argv[1:]:
    im = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
    full, (w, h) = jpeg(im, 2560, 86)
    mini, _ = jpeg(im, 480, 70)
    with tempfile.TemporaryDirectory() as d:
        fp, mp = os.path.join(d, "foto.jpg"), os.path.join(d, "mini.jpg")
        open(fp, "wb").write(full); open(mp, "wb").write(mini)
        out = subprocess.run(["curl", "-s", "-m", "120", "-H", f"Authorization: Bearer {TOKEN}", "-F", f"foto=@{fp};type=image/jpeg",
                              "-F", f"mini=@{mp};type=image/jpeg", "--form-string", f"w={w}",
                              "--form-string", f"h={h}", API], capture_output=True, text=True).stdout
    try:
        r = json.loads(out); print("OK" if "id" in r else "ERROR", os.path.basename(path), r)
    except Exception:
        print("ERROR", os.path.basename(path), out[:200])
