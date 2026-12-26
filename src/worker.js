// Worker de la comida de Navidad en La Cachimba.
// Sirve la web (carpeta public/, empaquetada en el Worker) y una API pequeña para la lista de asistentes,
// guardada en una base de datos D1 (binding DB). La tabla se crea sola.
//
//   GET    /api/asistentes        -> lista completa
//   POST   /api/asistentes        -> añade una entrada {nombre, personas, estado, nota}
//   DELETE /api/asistentes/:id    -> borra una entrada (solo con ADMIN_TOKEN)
//   PATCH  /api/asistentes/:id    -> corrige una entrada (solo con ADMIN_TOKEN)
//
//   GET    /api/fotos             -> lista de fotos (metadatos, en D1)
//   POST   /api/fotos             -> sube una foto, solo con ADMIN_TOKEN (multipart: foto + mini, JPEG; se guardan en R2)
//   GET    /api/fotos/:id         -> la foto (?dl=1 para descargarla)
//   GET    /api/fotos/:id/mini    -> su miniatura
//   DELETE /api/fotos/:id         -> borra una foto (solo con ADMIN_TOKEN)

import html from "../public/index.html";
import icono from "../public/img/icono.jpg";
import fondo from "../public/img/fondo.jpg";
import portada from "../public/img/portada.jpg";
import sw from "../public/sw.js";
import jszip from "../public/vendor/jszip.min.js";

const FILES = {
  "/": [html, "text/html; charset=utf-8", "public, max-age=300"],
  "/index.html": [html, "text/html; charset=utf-8", "public, max-age=300"],
  "/img/icono.jpg": [icono, "image/jpeg", "public, max-age=86400"],
  "/img/fondo.jpg": [fondo, "image/jpeg", "public, max-age=86400"],
  "/img/portada.jpg": [portada, "image/jpeg", "public, max-age=86400"],
  "/sw.js": [sw, "text/javascript; charset=utf-8", "no-cache"],
  "/vendor/jszip.min.js": [jszip, "text/javascript; charset=utf-8", "public, max-age=604800"],
};

function serveStatic(request, url) {
  const f = FILES[url.pathname];
  if (!f || (request.method !== "GET" && request.method !== "HEAD")) {
    return new Response("No encontrado", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
  return new Response(request.method === "HEAD" ? null : f[0], { headers: { "content-type": f[1], "cache-control": f[2] } });
}

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

const text = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

function clean(body) {
  const estado = body.estado === "no" ? "no" : "si";
  const nombre = text(body.nombre, 60);
  const nota = text(body.nota, 100);
  let personas = parseInt(body.personas, 10);
  personas = estado === "no" ? 0 : Math.max(1, Math.min(30, Number.isFinite(personas) ? personas : 1));
  return { nombre, personas, estado, nota };
}

let ready = null;
function ensureTable(db) {
  ready ??= db
    .prepare(`CREATE TABLE IF NOT EXISTS asistentes (
      id TEXT PRIMARY KEY,
      nombre TEXT NOT NULL,
      personas INTEGER NOT NULL,
      estado TEXT NOT NULL,
      nota TEXT NOT NULL DEFAULT '',
      ts INTEGER NOT NULL
    )`)
    .run()
    .catch((e) => { ready = null; throw e; });
  return ready;
}

function isAdmin(request, env) {
  const token = env.ADMIN_TOKEN;
  if (!token) return false;
  return request.headers.get("authorization") === `Bearer ${token}`;
}

async function readBody(request) {
  try { return (await request.json()) || {}; } catch { return null; }
}

// La copia de respaldo en GitHub Pages (fuera de Cloudflare) puede leer y apuntar.
const ALLOWED_ORIGINS = ["https://diegoov4.github.io", "https://comidasani.diemo.dev"];

function withCors(request, response) {
  const origin = request.headers.get("origin");
  if (!ALLOWED_ORIGINS.includes(origin)) return response;
  const r = new Response(response.body, response);
  r.headers.set("access-control-allow-origin", origin);
  r.headers.set("access-control-allow-methods", "GET, POST, OPTIONS");
  r.headers.set("access-control-allow-headers", "content-type, range");
  r.headers.set("access-control-expose-headers", "content-disposition, content-range, content-length, accept-ranges");
  r.headers.set("access-control-max-age", "86400");
  r.headers.append("vary", "origin");
  return r;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return serveStatic(request, url);
    if (request.method === "OPTIONS") return withCors(request, new Response(null, { status: 204 }));
    if (url.pathname.startsWith("/api/fotos")) return withCors(request, await fotos(request, env, url));
    return withCors(request, await api(request, env, url));
  },
};

async function api(request, env, url) {
  {

    const m = url.pathname.match(/^\/api\/asistentes(?:\/([\w-]{1,64}))?\/?$/);
    if (!m) return json({ error: "No encontrado" }, 404);
    const id = m[1];
    const db = env.DB;

    try {
      await ensureTable(db);

      if (!id && request.method === "GET") {
        const { results } = await db
          .prepare("SELECT id, nombre, personas, estado, nota, ts FROM asistentes ORDER BY ts ASC")
          .all();
        return json(results);
      }

      if (!id && request.method === "POST") {
      if (!isAdmin(request, env)) return json({ error: "No autorizado." }, 401);
        const body = await readBody(request);
        if (!body) return json({ error: "Datos no válidos." }, 400);
        const e = clean(body);
        if (!e.nombre) return json({ error: "Pon tu nombre, porfa." }, 400);
        const { n } = await db.prepare("SELECT COUNT(*) AS n FROM asistentes").first();
        if (n >= 500) return json({ error: "La lista está llena." }, 409);
        // La página manda su propio id: si una entrada guardada sin conexión se
        // reenvía varias veces, solo se guarda una.
        const id = typeof body.id === "string" && /^[\w-]{8,64}$/.test(body.id) ? body.id : crypto.randomUUID();
        const now = Date.now();
        const ts = Number.isFinite(body.ts) && body.ts > now - 30 * 864e5 && body.ts < now + 5 * 6e4 ? Math.round(body.ts) : now;
        const row = { id, ...e, ts };
        const r = await db
          .prepare("INSERT OR IGNORE INTO asistentes (id, nombre, personas, estado, nota, ts) VALUES (?, ?, ?, ?, ?, ?)")
          .bind(row.id, row.nombre, row.personas, row.estado, row.nota, row.ts)
          .run();
        return json(row, r.meta.changes ? 201 : 200);
      }

      if (id && (request.method === "DELETE" || request.method === "PATCH")) {
        if (!isAdmin(request, env)) return json({ error: "No autorizado." }, 401);
        if (request.method === "DELETE") {
          const r = await db.prepare("DELETE FROM asistentes WHERE id = ?").bind(id).run();
          return r.meta.changes ? json({ ok: true }) : json({ error: "No existe." }, 404);
        }
        const body = await readBody(request);
        if (!body) return json({ error: "Datos no válidos." }, 400);
        const e = clean(body);
        if (!e.nombre) return json({ error: "Falta el nombre." }, 400);
        const r = await db
          .prepare("UPDATE asistentes SET nombre = ?, personas = ?, estado = ?, nota = ? WHERE id = ?")
          .bind(e.nombre, e.personas, e.estado, e.nota, id)
          .run();
        return r.meta.changes ? json({ ok: true }) : json({ error: "No existe." }, 404);
      }

      return json({ error: "Método no permitido." }, 405);
    } catch (err) {
      console.error(err);
      return json({ error: "No se pudo guardar. Inténtalo de nuevo." }, 500);
    }
  }
}

// ---------------- Fotos ----------------

let fotosReady = null;
function ensureFotos(db) {
  fotosReady ??= db
    .prepare(`CREATE TABLE IF NOT EXISTS fotos (
      id TEXT PRIMARY KEY,
      ts INTEGER NOT NULL,
      w INTEGER NOT NULL,
      h INTEGER NOT NULL,
      bytes INTEGER NOT NULL
    )`)
    .run()
    // Columna para distinguir fotos y vídeos (se añade una sola vez).
    .then(() => db.prepare("ALTER TABLE fotos ADD COLUMN tipo TEXT NOT NULL DEFAULT 'foto'").run().catch(() => {}))
    .catch((e) => { fotosReady = null; throw e; });
  return fotosReady;
}

const MAX_FOTO = 8 * 1024 * 1024;
const MAX_VIDEO = 95 * 1024 * 1024;
const MAX_MINI = 400 * 1024;
const MAX_FOTOS = 1500;

async function isJpeg(file) {
  const head = new Uint8Array(await file.slice(0, 3).arrayBuffer());
  return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
}

async function isMp4(file) {
  const head = new Uint8Array(await file.slice(4, 8).arrayBuffer());
  return String.fromCharCode(...head) === "ftyp";
}

async function fotos(request, env, url) {
  const m = url.pathname.match(/^\/api\/fotos(?:\/([\w-]{8,64})(\/mini)?)?\/?$/);
  if (!m) return json({ error: "No encontrado" }, 404);
  const [, id, mini] = m;
  const db = env.DB;
  try {
    await ensureFotos(db);

    if (!id && request.method === "GET") {
      const { results } = await db.prepare("SELECT id, ts, w, h, bytes, tipo FROM fotos ORDER BY ts ASC").all();
      return json(results);
    }

    if (!id && request.method === "POST") {
      if (!isAdmin(request, env)) return json({ error: "No autorizado." }, 401);
      let form;
      try { form = await request.formData(); } catch { return json({ error: "Datos no válidos." }, 400); }
      const video = form.get("video"), foto = video || form.get("foto"), peq = form.get("mini");
      const tipo = video ? "video" : "foto";
      if (!(foto instanceof File) || !(peq instanceof File)) return json({ error: "Falta la foto." }, 400);
      if (foto.size > (video ? MAX_VIDEO : MAX_FOTO) || peq.size > MAX_MINI) return json({ error: "Demasiado grande." }, 413);
      if (!(await (video ? isMp4(foto) : isJpeg(foto))) || !(await isJpeg(peq))) return json({ error: "Formato no válido." }, 415);
      const { n } = await db.prepare("SELECT COUNT(*) AS n FROM fotos").first();
      if (n >= MAX_FOTOS) return json({ error: "Ya no caben más fotos." }, 409);
      const w = Math.max(1, Math.min(10000, parseInt(form.get("w"), 10) || 1));
      const h = Math.max(1, Math.min(10000, parseInt(form.get("h"), 10) || 1));
      const fid = crypto.randomUUID();
      const meta = (ct) => ({ httpMetadata: { contentType: ct, cacheControl: "public, max-age=31536000, immutable" } });
      if (video) await env.FOTOS.put(`videos/${fid}.mp4`, foto.stream(), meta("video/mp4"));
      else await env.FOTOS.put(`fotos/${fid}.jpg`, await foto.arrayBuffer(), meta("image/jpeg"));
      await env.FOTOS.put(`mini/${fid}.jpg`, await peq.arrayBuffer(), meta("image/jpeg"));
      const row = { id: fid, ts: Date.now(), w, h, bytes: foto.size, tipo };
      await db.prepare("INSERT INTO fotos (id, ts, w, h, bytes, tipo) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(row.id, row.ts, row.w, row.h, row.bytes, row.tipo).run();
      return json(row, 201);
    }

    if (id && request.method === "GET") {
      let key = `mini/${id}.jpg`, ct = "image/jpeg", ext = "jpg";
      if (!mini) {
        const r = await db.prepare("SELECT tipo FROM fotos WHERE id = ?").bind(id).first();
        if (!r) return json({ error: "No existe." }, 404);
        if (r.tipo === "video") { key = `videos/${id}.mp4`; ct = "video/mp4"; ext = "mp4"; }
        else key = `fotos/${id}.jpg`;
      }
      // Los vídeos se piden por trozos (Range): el móvil lo necesita para reproducirlos.
      const wantsRange = request.headers.has("range");
      const obj = await env.FOTOS.get(key, wantsRange ? { range: request.headers } : {});
      if (!obj) return json({ error: "No existe." }, 404);
      const headers = new Headers({ "content-type": ct, "cache-control": "public, max-age=31536000, immutable", "accept-ranges": "bytes" });
      if (url.searchParams.has("dl")) headers.set("content-disposition", `attachment; filename="cachimba-${id.slice(0, 8)}.${ext}"`);
      if (wantsRange && obj.range) {
        const size = obj.size;
        let start, len;
        if ("suffix" in obj.range) { len = Math.min(obj.range.suffix, size); start = size - len; }
        else { start = obj.range.offset ?? 0; len = obj.range.length ?? size - start; }
        headers.set("content-range", `bytes ${start}-${start + len - 1}/${size}`);
        headers.set("content-length", String(len));
        return new Response(obj.body, { status: 206, headers });
      }
      headers.set("content-length", String(obj.size));
      return new Response(obj.body, { headers });
    }

    if (id && !mini && request.method === "DELETE") {
      if (!isAdmin(request, env)) return json({ error: "No autorizado." }, 401);
      await env.FOTOS.delete([`fotos/${id}.jpg`, `videos/${id}.mp4`, `mini/${id}.jpg`]);
      await db.prepare("DELETE FROM fotos WHERE id = ?").bind(id).run();
      return json({ ok: true });
    }

    return json({ error: "Método no permitido." }, 405);
  } catch (err) {
    console.error(err);
    return json({ error: "Algo ha fallado. Inténtalo de nuevo." }, 500);
  }
}
