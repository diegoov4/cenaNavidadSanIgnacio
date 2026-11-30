// Worker de la comida de Navidad en La Cachimba.
// Sirve la web (carpeta public/, empaquetada en el Worker) y una API pequeña para la lista de asistentes,
// guardada en una base de datos D1 (binding DB). La tabla se crea sola.
//
//   GET    /api/asistentes        -> lista completa
//   POST   /api/asistentes        -> añade una entrada {nombre, personas, estado, nota}
//   DELETE /api/asistentes/:id    -> borra una entrada (solo con ADMIN_TOKEN)
//   PATCH  /api/asistentes/:id    -> corrige una entrada (solo con ADMIN_TOKEN)

import html from "../public/index.html";
import icono from "../public/img/icono.jpg";
import fondo from "../public/img/fondo.jpg";

const FILES = {
  "/": [html, "text/html; charset=utf-8", "public, max-age=300"],
  "/index.html": [html, "text/html; charset=utf-8", "public, max-age=300"],
  "/img/icono.jpg": [icono, "image/jpeg", "public, max-age=86400"],
  "/img/fondo.jpg": [fondo, "image/jpeg", "public, max-age=86400"],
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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return serveStatic(request, url);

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
        const body = await readBody(request);
        if (!body) return json({ error: "Datos no válidos." }, 400);
        const e = clean(body);
        if (!e.nombre) return json({ error: "Pon tu nombre, porfa." }, 400);
        const { n } = await db.prepare("SELECT COUNT(*) AS n FROM asistentes").first();
        if (n >= 500) return json({ error: "La lista está llena." }, 409);
        const row = { id: crypto.randomUUID(), ...e, ts: Date.now() };
        await db
          .prepare("INSERT INTO asistentes (id, nombre, personas, estado, nota, ts) VALUES (?, ?, ?, ?, ?, ?)")
          .bind(row.id, row.nombre, row.personas, row.estado, row.nota, row.ts)
          .run();
        return json(row, 201);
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
  },
};
