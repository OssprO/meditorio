# ADR-0001: Monorepo con pnpm workspaces

**Estado:** Aceptado · **Fecha:** 2026-12-08

## Contexto

El SPEC pide un monorepo «con Nx (o npm workspaces + estructura Nx limpia)». El mismo autor mantiene DepAdmin en el mismo VPS, con pnpm workspaces y sin Nx (su ADR-0001), y pidió seguir la misma filosofía.

## Decisión

- pnpm workspaces sin Nx, con la estructura del SPEC: `apps/web` (Angular), `apps/api` (NestJS), `libs/shared/contracts`, `libs/shared/schedule-engine` y `tools/release`.
- Versiones fijadas con `packageManager` (pnpm 11) y `.nvmrc` (Node 24 LTS).
- Las librerías compartidas se compilan a `dist/` (ESM + `.d.ts`) en el `postinstall`; Angular y Nest las consumen como paquetes.
- **Validación con zod en lugar de class-validator.** Los esquemas viven en `libs/shared/contracts` y los usan la API (pipe de validación) y la PWA (formularios), sin decoradores ni `reflect-metadata` en el bundle del navegador. El SPEC menciona class-validator; esta es la desviación consciente.

## Consecuencias

- Un cambio de contrato y sus dos consumidores van en el mismo commit.
- pnpm 11 exige `minimumReleaseAge`: no entran versiones publicadas hace menos de un día, y los scripts de instalación se declaran en `allowBuilds`.
- Sin caché de tareas: hoy no compensa la complejidad de Nx.
