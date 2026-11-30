// Worker de la comida de Navidad en La Cachimba.
// Sirve la web (carpeta public/) y una API pequeña para la lista de asistentes,
// guardada en un Durable Object con SQLite (no hace falta crear ninguna base de datos).
//
//   GET    /api/asistentes        -> lista completa
//   POST   /api/asistentes        -> añade una entrada {nombre, personas, estado, nota}
//   DELETE /api/asistentes/:id    -> borra una entrada (solo con ADMIN_TOKEN)
//   PATCH  /api/asistentes/:id    -> corrige una entrada (solo con ADMIN_TOKEN)

import { DurableObject } from "cloudflare:workers";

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

export class Lista extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS asistentes (
      id TEXT PRIMARY KEY,
      nombre TEXT NOT NULL,
      personas INTEGER NOT NULL,
      estado TEXT NOT NULL,
      nota TEXT NOT NULL DEFAULT '',
      ts INTEGER NOT NULL
    )`);
  }

  list() {
    return this.sql.exec("SELECT id, nombre, personas, estado, nota, ts FROM asistentes ORDER BY ts ASC").toArray();
  }

  add(entry) {
    const count = this.sql.exec("SELECT COUNT(*) AS n FROM asistentes").one().n;
    if (count >= 500) return { error: "La lista está llena." };
    const row = { id: crypto.randomUUID(), ...entry, ts: Date.now() };
    this.sql.exec(
      "INSERT INTO asistentes (id, nombre, personas, estado, nota, ts) VALUES (?, ?, ?, ?, ?, ?)",
      row.id, row.nombre, row.personas, row.estado, row.nota, row.ts,
    );
    return { row };
  }

  remove(id) {
    return this.sql.exec("DELETE FROM asistentes WHERE id = ?", id).rowsWritten > 0;
  }

  edit(id, entry) {
    return this.sql.exec(
      "UPDATE asistentes SET nombre = ?, personas = ?, estado = ?, nota = ? WHERE id = ?",
      entry.nombre, entry.personas, entry.estado, entry.nota, id,
    ).rowsWritten > 0;
  }
}

function isAdmin(request, env) {
  const token = env.ADMIN_TOKEN;
  if (!token) return false;
  return request.headers.get("authorization") === `Bearer ${token}`;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);

    const lista = env.LISTA.get(env.LISTA.idFromName("navidad-2026"));
    const m = url.pathname.match(/^\/api\/asistentes(?:\/([\w-]{1,64}))?\/?$/);
    if (!m) return json({ error: "No encontrado" }, 404);
    const id = m[1];

    if (!id && request.method === "GET") return json(await lista.list());

    if (!id && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "Datos no válidos." }, 400); }
      const entry = clean(body || {});
      if (!entry.nombre) return json({ error: "Pon tu nombre, porfa." }, 400);
      const res = await lista.add(entry);
      return res.error ? json(res, 409) : json(res.row, 201);
    }

    if (id && (request.method === "DELETE" || request.method === "PATCH")) {
      if (!isAdmin(request, env)) return json({ error: "No autorizado." }, 401);
      if (request.method === "DELETE") return (await lista.remove(id)) ? json({ ok: true }) : json({ error: "No existe." }, 404);
      let body;
      try { body = await request.json(); } catch { return json({ error: "Datos no válidos." }, 400); }
      const entry = clean(body || {});
      if (!entry.nombre) return json({ error: "Falta el nombre." }, 400);
      return (await lista.edit(id, entry)) ? json({ ok: true }) : json({ error: "No existe." }, 404);
    }

    return json({ error: "Método no permitido." }, 405);
  },
};
