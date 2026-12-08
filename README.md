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

## Flujo de trabajo

Ramas `feat/...` → PR a `develop` → PR de `develop` a `main`, que despliega. Los commits siguen Conventional Commits (lo exige commitlint), porque de ellos sale la versión ([ADR-0003](docs/adr/0003-versiones.md)).
