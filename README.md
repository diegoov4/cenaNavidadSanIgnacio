# Comida de Navidad · Sidrería La Cachimba

Web de la comida cóctel de Navidad del 26 de diciembre, con una lista compartida
de quién va y quién no. Funciona como un **Cloudflare Worker**:

- `public/`: la web (HTML e imágenes).
- `src/worker.js`: la API de la lista. Guarda los datos en una base de datos **D1**
  (binding `DB`). La tabla `asistentes` se crea sola la primera vez.
- `wrangler.jsonc`: la configuración del Worker.
- `artifact/`: la versión que se publicó en claude.ai (no hace falta para el Worker).

## Publicarlo en Cloudflare (desde el navegador)

1. En el panel de Cloudflare entra en **Workers & Pages → Create → Import a repository**.
2. Conecta GitHub y elige este repositorio y la rama `ccr-c2415849-by726t`
   (o `main`, si la fusionas).
3. Deja los valores por defecto: comando de despliegue `npx wrangler deploy`,
   directorio raíz `/`. Pulsa **Deploy**.
4. Cuando termine tendrás una dirección `cena-navidad-cachimba.<tu-cuenta>.workers.dev`.

La base de datos D1 `cena-navidad-cachimba` se crea sola en ese primer despliegue
(no lleva `database_id` en `wrangler.jsonc`). Si prefieres usar una D1 que ya tengas,
pon su `database_id` en `wrangler.jsonc` antes de desplegar.

Cada vez que se suba un cambio a esa rama, Cloudflare vuelve a desplegar solo.
La lista no se pierde al desplegar.

## Ponerle tu dominio

Tu dominio tiene que estar añadido a la misma cuenta de Cloudflare.

1. Entra en el Worker **cena-navidad-cachimba → Settings → Domains & Routes → Add → Custom domain**.
2. Escribe el dominio o subdominio, por ejemplo `navidad.tudominio.com`, y confirma.
   Cloudflare crea el registro DNS y el certificado HTTPS solo, en unos minutos.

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
