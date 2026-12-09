# Meditorio

PWA mobile-first para llevar tratamientos médicos con varios medicamentos y recibir una notificación push nativa en Android en cada toma. Producción: **https://meditorio.osspro.site**.

- Qué hace y por qué: [`SPEC.md`](SPEC.md) · Plan y decisiones: [`PLAN.md`](PLAN.md)
- Despliegue: [`docs/DESPLIEGUE.md`](docs/DESPLIEGUE.md) · Decisiones de arquitectura: [`docs/adr/`](docs/adr)

## Estructura

| Carpeta                       | Qué es                                                                       |
| ----------------------------- | ---------------------------------------------------------------------------- |
| `apps/web`                    | PWA en Angular 22 (standalone, Signals, zoneless, Tailwind 4)                |
| `apps/api`                    | API REST + cron de avisos en NestJS 12, Prisma 7 y PostgreSQL 18             |
| `libs/shared/contracts`       | Enums, tipos, esquemas zod y reglas compartidas entre la PWA y la API        |
| `libs/shared/schedule-engine` | Motor puro que calcula las tomas; lo usan la API y la vista previa de la PWA |
| `tools/release`               | Calcula la versión semántica de cada despliegue a partir de los commits      |
| `infra/`                      | Compose de producción, `deploy.sh`, respaldos y la configuración de nginx    |

## Desarrollo local

Requisitos: Node 24 (`.nvmrc`), pnpm 11 (`corepack enable`) y Docker.

```bash
pnpm install                               # también compila libs/ y genera el cliente de Prisma
cp apps/api/.env.example apps/api/.env     # y pon un JWT_SECRET propio (openssl rand -base64 48)
pnpm db:up                                 # Postgres de desarrollo en 127.0.0.1:5435
pnpm --filter @meditorio/api db:migrate    # aplica las migraciones
pnpm dev                                   # API en :3000 y PWA en http://localhost:4200 (proxy /api)
```

| Comando                        | Qué hace                                              |
| ------------------------------ | ----------------------------------------------------- |
| `pnpm test`                    | Pruebas unitarias de todo el monorepo                 |
| `pnpm test:int`                | Pruebas de integración de la API contra Postgres real |
| `pnpm lint` / `pnpm typecheck` | ESLint y TypeScript                                   |
| `pnpm format`                  | Prettier                                              |
| `pnpm vapid:generate`          | Genera el par de llaves VAPID de Web Push             |

### Todo el stack en contenedores

```bash
docker compose up -d --build     # http://localhost:8064
docker compose down              # agrega -v para borrar también la base
```

## Producción

Corre en un VPS con Docker Compose, detrás del nginx del propio VPS; cada merge a `main` despliega solo. La puesta en marcha paso a paso, los respaldos y qué hacer si algo falla están en [`docs/DESPLIEGUE.md`](docs/DESPLIEGUE.md).

### Variables

Viven en `/opt/meditorio/.env` (plantilla comentada: [`infra/env.production.example`](infra/env.production.example)). Guarda una copia de los secretos fuera del VPS.

| Variable                                      | Para qué                                                                |
| --------------------------------------------- | ----------------------------------------------------------------------- |
| `POSTGRES_PASSWORD`                           | Contraseña de la base                                                   |
| `JWT_SECRET`                                  | Firma las sesiones; cambiarlo cierra todas                              |
| `ACTION_TOKEN_SECRET`                         | Firma los botones de las notificaciones (Tomada, Posponer)              |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`       | Par de llaves de Web Push (`pnpm vapid:generate`)                       |
| `VAPID_SUBJECT`                               | Contacto que ven los servicios de push (`mailto:…`)                     |
| `WEB_PORT`, `LOG_LEVEL`                       | Puerto local al que reenvía nginx (8064) y nivel de log                 |
| `MEDITORIO_TAG`                               | Versión en marcha; la reescribe `deploy.sh`                             |
| `RESTIC_PASSWORD`, `RESTIC_REMOTE_REPOSITORY` | Cifrado de los respaldos y su copia en Backblaze B2                     |
| `B2_KEY_ID`, `B2_APPLICATION_KEY`             | Llaves S3 de B2 para esa copia                                          |
| `BACKUP_DIR`, `HEALTHCHECKS_PING_URL`         | Carpeta de los respaldos y aviso a healthchecks.io si el nocturno falla |

### Rotar las llaves VAPID

Solo hace falta si la llave privada se filtró.

1. En tu computadora: `pnpm vapid:generate`.
2. En el VPS, como **deploy**: reemplaza `VAPID_PUBLIC_KEY` y `VAPID_PRIVATE_KEY` en `/opt/meditorio/.env` y corre `docker compose up -d` en `/opt/meditorio`.

Desde ese momento, los servicios de push rechazan (403) los envíos a las suscripciones hechas con la llave anterior, y la API las borra. Cada teléfono se vuelve a suscribir con la llave nueva **la próxima vez que se abre la app**, sin volver a pedir permiso. Hasta entonces no recibe avisos, así que pide a cada persona que abra Meditorio una vez. En `docker compose logs api` se ve un `Push subscription rejects this VAPID key` por cada suscripción vieja.

### Restaurar un respaldo

Como **deploy**, en `/opt/meditorio`. Los respaldos guardan datos de salud: el archivo sin cifrar se borra al terminar.

1. Elige la copia: `./backup.sh list` con restic, o `ls -lt /var/backups/meditorio/*.dump` sin restic.
2. Con restic, sácala a un archivo. Usa `latest` o el id de la lista:

   ```bash
   docker compose run --rm -T --user "$(id -u):$(id -g)" restic \
     dump --host meditorio latest /meditorio.dump > /var/backups/meditorio/restore.dump
   ```

   Si el VPS perdió sus respaldos, sácala de B2 agregando `-r <RESTIC_REMOTE_REPOSITORY>` después de `restic`. Sin restic, usa directamente el `.dump` elegido.

3. Respalda lo que hay ahora, por si acaso: `./backup.sh local`.
4. Detén la API, porque el cron escribe en la base, y restaura:

   ```bash
   docker compose stop api
   docker compose exec -T db pg_restore -U meditorio -d meditorio \
     --clean --if-exists --no-owner --single-transaction < /var/backups/meditorio/restore.dump
   docker compose up -d     # aplica las migraciones que la copia no tenga y arranca la API
   ```

5. Comprueba con `curl -s http://127.0.0.1:8064/api/health` y borra el archivo: `rm /var/backups/meditorio/restore.dump`.

Una copia anterior a la versión en marcha se pone al día sola (el paso 4 corre las migraciones). Una copia **más nueva** que la versión en marcha no sirve con ella: despliega antes la versión de esa fecha (`./deploy.sh <versión>`).

## Flujo de trabajo

Ramas `feat/...` → PR a `develop` → PR de `develop` a `main`, que despliega. Los commits siguen Conventional Commits (lo exige commitlint), porque de ellos sale la versión ([ADR-0003](docs/adr/0003-versiones.md)).
