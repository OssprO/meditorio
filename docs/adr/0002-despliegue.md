# ADR-0002: Despliegue con imágenes en GHCR y el nginx del VPS

**Estado:** Aceptado · **Fecha:** 2026-12-08

## Contexto

El VPS ya sirve DepAdmin con su nginx y certbot. El dueño pidió el mismo método de despliegue.

## Decisión

- **Un solo `Dockerfile`** con dos targets: `api`, que también corre las migraciones, y `web`, un nginx sin privilegios que sirve la PWA y hace proxy de `/api`.
- **CI** (`ci.yml`) en cada PR y en cada push a `develop` y `main`: formato, lint, tipos, pruebas unitarias y de integración (Postgres con Testcontainers), build, auditoría y build de las imágenes.
- **Deploy** (`deploy.yml`) tras CI verde en `main`:
  1. versión semántica (ADR-0003);
  2. imágenes a GHCR;
  3. `scp` del compose y los scripts;
  4. `ssh deploy.sh <versión>`;
  5. Release en GitHub.
- **`deploy.sh`:**
  1. baja la versión;
  2. respalda la base;
  3. migra (servicio `migrate`);
  4. espera a que todo esté sano.

  Si falla, regresa a la versión anterior.

- Solo `web` se publica, en `127.0.0.1:8064`. El nginx del VPS termina TLS y reenvía `X-Forwarded-For`, y la API confía en los proxies privados (`TRUST_PROXY`).
- Todo lleva nombre propio para no tocar DepAdmin: el proyecto de compose `meditorio`, el filtro de `docker image prune`, `/opt/meditorio`, `/var/backups/meditorio` y el host de restic.
- **PWA:** `index.html`, `manifest.webmanifest`, `ngsw.json` y `ngsw-worker.js` se sirven con `Cache-Control: no-cache`; los archivos con hash, `immutable`. CSP estricta para scripts, y la inserción de CSS crítico de Angular desactivada porque usa un `onload` en línea.
- **Logs sin query string,** en ambos nginx y en la API: los botones de las notificaciones llevan un token en `?t=`.
- **Postgres 18**, igual que DepAdmin (el SPEC decía 16). Una sola versión mayor que operar y respaldar en el VPS.
- `docker compose up -d --build` en la raíz levanta todo el stack local desde el código (criterio 6 del SPEC).

## Consecuencias

- Volver atrás es `./deploy.sh 1.0.2`. Si hubo una migración, se restaura además el respaldo previo.
- El primer despliegue requiere hacer públicos los paquetes de GHCR, o un `docker login` en el VPS.
