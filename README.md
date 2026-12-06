# Comida de Navidad · Sidrería La Cachimba

Web de la comida cóctel de Navidad del 26 de diciembre, con una lista compartida
de quién va y quién no. Funciona como un **Cloudflare Worker**:

**Publicado:**
- Web: https://comidasani.diemo.dev → **GitHub Pages** (CNAME `comidasani` → `diegoov4.github.io`,
  DNS only), fuera de Cloudflare para que no le afecte el bloqueo del fútbol.
- Lista: Worker `cena-navidad-cachimba` (https://cena-navidad-cachimba.diego-ov4.workers.dev)
  con la base de datos D1 `cena-navidad-cachimba`.
- Si el Worker está bloqueado, la web usa la lista guardada en el móvil (o `lista.json`) y
  los apuntes se quedan pendientes en el móvil hasta que vuelve la conexión.

- `public/`: la web (HTML e imágenes). Va empaquetada dentro del Worker.
- `src/worker.js`: la API de la lista. Guarda los datos en una base de datos **D1**
  (binding `DB`). La tabla `asistentes` se crea sola la primera vez.
- `wrangler.jsonc`: la configuración del Worker.
- `artifact/`: la versión que se publicó en claude.ai (no hace falta para el Worker).

## Volver a desplegar

```sh
npm install
npx wrangler deploy
```

La lista está en la D1 `cena-navidad-cachimba` (su `database_id` está en
`wrangler.jsonc`), así que no se pierde al desplegar.

## Ponerle tu dominio

Tu dominio tiene que estar añadido a la misma cuenta de Cloudflare.

1. Entra en el Worker **cena-navidad-cachimba → Settings → Domains & Routes → Add → Custom domain**.
2. Escribe el dominio o subdominio, por ejemplo `navidad.tudominio.com`, y confirma.
   Cloudflare crea el registro DNS y el certificado HTTPS solo, en unos minutos.

## Copia de respaldo para cuando hay fútbol

Durante los partidos, los operadores en España bloquean IPs de Cloudflare y la web
deja de cargar. Hay una copia en **GitHub Pages** (fuera de Cloudflare):
https://diegoov4.github.io/cenaNavidadSanIgnacio/

- La publica `.github/workflows/respaldo.yml`, que cada 10 minutos guarda la lista
  en `lista.json`.
- Si Cloudflare funciona, la copia lee y apunta en directo contra el Worker.
- Si está bloqueado, muestra la última lista guardada y oculta el formulario.
- Para activarla la primera vez: **Settings → Pages → Source: GitHub Actions** en el
  repositorio, y lanzar la tarea desde **Actions → Copia de respaldo → Run workflow**.

## Ver, borrar o corregir a alguien

La web no tiene botón de borrar. Lo más fácil es la consola de D1:
**Storage & Databases → D1 → cena-navidad-cachimba → Console**.

```sql
SELECT id, nombre, personas, estado, nota FROM asistentes ORDER BY ts;
DELETE FROM asistentes WHERE nombre = 'Luis';
UPDATE asistentes SET personas = 3 WHERE nombre = 'Ana y Pablo';
```

También se puede por la API, configurando antes una contraseña:

1. En el Worker, ve a **Settings → Variables and Secrets → Add**, tipo **Secret**,
   nombre `ADMIN_TOKEN` y una contraseña larga que solo sepas tú.
2. Para ver la lista con los `id`: abre `https://tu-dominio/api/asistentes`.
3. Para borrar una entrada:

   ```sh
   curl -X DELETE https://tu-dominio/api/asistentes/<id> -H "Authorization: Bearer <ADMIN_TOKEN>"
   ```

4. Para corregirla (por ejemplo, el número de personas):

   ```sh
   curl -X PATCH https://tu-dominio/api/asistentes/<id> \
     -H "Authorization: Bearer <ADMIN_TOKEN>" -H "content-type: application/json" \
     -d '{"nombre":"Ana y Pablo","personas":3,"estado":"si","nota":""}'
   ```

Sin `ADMIN_TOKEN` configurado nadie puede borrar ni editar.

## Probarlo en local

```sh
npm install
npx wrangler dev
```

y abre http://localhost:8787.
