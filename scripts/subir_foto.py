#!/usr/bin/env python3
"""Sube una o varias fotos o vídeos (.mp4/.mov) a la galería de la web (igual que el botón «Subir fotos»).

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

def video(path, d):
    """Pasa el vídeo a H.264 (se ve en cualquier móvil) y saca la miniatura."""
    out, mini = os.path.join(d, "video.mp4"), os.path.join(d, "mini.jpg")
    codec = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                            "stream=codec_name", "-of", "csv=p=0", path], capture_output=True, text=True).stdout.strip()
    if codec == "h264":  # ya se ve en todos lados: se copia tal cual, sin perder calidad
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", path, "-map", "0:v:0", "-map", "0:a:0?",
                        "-c", "copy", "-movflags", "+faststart", out], check=True)
    else:
      subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", path, "-map", "0:v:0", "-map", "0:a:0?",
                    "-c:v", "libx264", "-preset", "medium", "-crf", "21", "-pix_fmt", "yuv420p",
                    "-vf", "scale='min(1920,iw)':-2", "-c:a", "aac", "-b:a", "160k",
                    "-movflags", "+faststart", out], check=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", "0.5", "-i", out, "-frames:v", "1",
                    "-vf", "scale=480:-2", "-q:v", "4", mini], check=True)
    w, h = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                           "stream=width,height", "-of", "csv=p=0", out],
                          capture_output=True, text=True).stdout.strip().split(",")[:2]
    return out, mini, int(w), int(h)

for path in sys.argv[1:]:
    with tempfile.TemporaryDirectory() as d:
        if path.lower().endswith((".mp4", ".mov", ".m4v")):
            fp, mp, w, h = video(path, d)
            field = "video"
        else:
            im = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
            full, (w, h) = jpeg(im, 2560, 86)
            mini, _ = jpeg(im, 480, 70)
            fp, mp = os.path.join(d, "foto.jpg"), os.path.join(d, "mini.jpg")
            open(fp, "wb").write(full); open(mp, "wb").write(mini)
            field = "foto"
        out = subprocess.run(["curl", "-s", "-m", "600", "-H", f"Authorization: Bearer {TOKEN}",
                              "-F", f"{field}=@{fp}", "-F", f"mini=@{mp};type=image/jpeg",
                              "--form-string", f"w={w}", "--form-string", f"h={h}", API],
                             capture_output=True, text=True).stdout
    try:
        r = json.loads(out); print("OK" if "id" in r else "ERROR", os.path.basename(path), r)
    except Exception:
        print("ERROR", os.path.basename(path), out[:200])
