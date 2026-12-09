# PLAN.md — Plan de trabajo Meditorio MVP v1

> Basado en `SPEC.md` y en las decisiones tomadas con el dueño del producto el 2026-12-08.
> Este documento es la fuente de verdad cuando difiere del SPEC (ver §2, «Desviaciones del SPEC»).

---

## 0. Decisiones del producto (respondidas)

| Tema                       | Decisión                                                                                                                                                                                                                                |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Notificación ignorada      | Aviso inicial + **hasta 3 recordatorios cada 10 min**. Después la toma queda «vencida» en la app. Se marca automáticamente como `MISSED` cuando vence la siguiente toma del mismo medicamento, o a las 12 h como máximo.                |
| Edición de tratamientos    | **Sí en v1**: `PATCH /api/treatments/:id`. Solo se regeneran las tomas futuras `PENDING`; las tomadas, omitidas y pasadas se conservan.                                                                                                 |
| Registro                   | **Abierto** a cualquiera (email + contraseña).                                                                                                                                                                                          |
| VPS                        | **Nginx en el host + certbot**. El stack Docker expone un solo puerto en `127.0.0.1` y el Nginx del host hace de proxy con TLS.                                                                                                         |
| Botones de la notificación | **Tomada + Posponer 10 min** (Chrome Android admite como máximo 2). «Omitir» se hace desde la app: tocar la notificación abre la toma.                                                                                                  |
| UI                         | **Tailwind CSS** con componentes propios, mobile-first.                                                                                                                                                                                 |
| Sesión                     | **Access token corto (15 min) + refresh token rotativo** en cookie `httpOnly` (30 días). Sin recuperación de contraseña en v1.                                                                                                          |
| Despliegue                 | **La misma filosofía que DepAdmin** (mismo VPS): GitHub Actions → **GHCR** → `deploy.sh <versión>` por SSH, con respaldo previo y vuelta atrás automática; versiones semánticas y GitHub Releases. Ramas `feat/*` → `develop` → `main`. |
| Marca                      | Genero un logo/icono y una paleta sencillos (reemplazables después).                                                                                                                                                                    |

## 1. Versiones objetivo (verificadas con `npm view`, dic-2026)

| Pieza      | Versión                                                      | Nota                                                                                                                      |
| ---------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Node       | 24 LTS (imágenes Docker)                                     | Local hay v26; las imágenes usarán LTS.                                                                                   |
| Monorepo   | pnpm 11 workspaces, **sin Nx**                               | Como DepAdmin (`docs/adr/0001-monorepo-pnpm.md`). El SPEC lo permite.                                                     |
| Angular    | 22.3.x                                                       | Standalone, Signals, zoneless, `@angular/service-worker`.                                                                 |
| NestJS     | 12.6.x                                                       |                                                                                                                           |
| Prisma     | **7.10.x estable**                                           | `latest` en npm apunta a 8.0.0-rc: **no** usar RC. Prisma 7 usa `prisma.config.ts` + driver adapter `@prisma/adapter-pg`. |
| PostgreSQL | **18**                                                       | Igual que DepAdmin en el mismo VPS; el SPEC decía 16 (ADR-0002).                                                          |
| web-push   | 4.0.x                                                        |                                                                                                                           |
| Luxon      | 3.7.x                                                        | Cálculo de horas con zona horaria (DST-safe).                                                                             |
| Tailwind   | 4.x                                                          |                                                                                                                           |
| Hash       | argon2                                                       |                                                                                                                           |
| Tests      | Vitest en todo el monorepo; Testcontainers para integración  |                                                                                                                           |
| Validación | **zod**, con esquemas compartidos en `libs/shared/contracts` | En lugar de class-validator: sin decoradores en el bundle del navegador (ADR-0001).                                       |

---

## 2. Decisiones técnicas y desviaciones del SPEC

1. **Acciones de la notificación con la app cerrada.** `swPush.notificationClicks` solo funciona con una ventana abierta. Con la app cerrada solo corre `data.onActionClick` del service worker de Angular. Verificado en `ngsw-worker.js` v22.3.2: la operación `sendRequest` hace `fetch(url)`, es decir, un **GET sin cabeceras ni JWT**. Por eso:
   - Cada acción lleva una URL firmada: `GET /api/doses/:id/actions/:action?t=<token>`.
   - `token` = JWT firmado con un secreto propio (`ACTION_TOKEN_SECRET`), con claims `{doseId, action, userId, ver}`. `ver` es el `effectiveAt` vigente, así que los tokens viejos se rechazan después de un snooze. Caduca a las 24 h.
   - Las operaciones son idempotentes: «tomar» una toma ya tomada no hace nada.
   - `default` → `navigateLastFocusedOrOpen` a `/today?doseId=…`, donde se muestran los 3 botones.
   - Si la app está abierta, además se escucha `swPush.notificationClicks` para refrescar el estado.
2. **`timestamptz` real.** Prisma mapea `DateTime` a `timestamp(3)` sin zona horaria, así que todos los `DateTime` llevan `@db.Timestamptz(3)`.
3. **Recordatorios y despacho.** El SPEC usa `lastNotifiedAt < effectiveAt`, que solo permite un aviso. Se añaden campos a `DoseEvent`:
   - `nextNotifyAt timestamptz?`: cuándo toca el siguiente aviso. Se indexa `(status, nextNotifyAt)`.
   - `reminderCount int`: se reinicia a 0 en cada snooze.
   - Al crear una toma, `nextNotifyAt = scheduledAt`. Después de cada envío, `nextNotifyAt = now + 10 min` si `reminderCount < 3`, o `null` en caso contrario.
   - Snooze: `effectiveAt = nextNotifyAt =` el minuto actual + 10 min (14:03:25 → 14:13:00), `reminderCount = 0`, `snoozeCount += 1`.
4. **Despacho atómico.** El cron (`0 * * * * *`, segundo 0) reclama las tomas con un solo `UPDATE … WHERE id IN (SELECT … FOR UPDATE SKIP LOCKED) RETURNING …` y actualiza `lastNotifiedAt`, `notifiedCount` y `nextNotifyAt` en la misma sentencia. Además:
   - Un guardia evita ejecuciones solapadas.
   - **Recuperación tras caída**: si `nextNotifyAt` lleva más de 15 min de retraso, no se envía la ráfaga de avisos atrasados. Se manda **un único aviso tardío** («Toma atrasada…»), siempre que la toma no haya pasado aún a `MISSED`, y se continúa con los recordatorios normales a partir de `now`. Así ninguna toma queda sin notificar, y tampoco llegan avisos duplicados ni viejos.
   - Opciones de `web-push`: `urgency: 'high'` (para atravesar Doze), `TTL: 600` y `topic` = id de la toma sin guiones (colapsa duplicados).
   - Si la respuesta es `404` o `410`, se borra la suscripción.
5. **Nuevo estado `MISSED`** en `DoseStatus`. Distingue «omitida por el usuario» (`SKIPPED`) de «no resuelta» (auto). El job de mantenimiento la asigna según la regla de §0.
6. **Fin de tratamiento.** El job de mantenimiento marca `COMPLETED` cuando todas sus tomas están resueltas (`TAKEN`, `SKIPPED` o `MISSED`). Progreso = `TAKEN / total` (se muestran también omitidas y perdidas).
7. **Semántica de horarios** (lógica pura en Luxon, con zona = `user.timezone`):
   - `INTERVAL`: horas absolutas. Toma _i_ = `firstDoseAt + i·intervalHours` para `i ∈ [0, ceil(durationDays·24 / intervalHours))`: todas las tomas que caen en la ventana `[firstDoseAt, firstDoseAt + durationDays·24 h)`, igual que en `FIXED_TIMES`. Si las horas no dividen la ventana, la última toma queda a menos de un intervalo del final (cada 5 h por 1 día = 5 tomas), y un intervalo mayor que la ventana da solo la primera toma. Los segundos de `firstDoseAt` se descartan.
   - `FIXED_TIMES`: horas de reloj **locales** en la zona del usuario. Se generan todas las ocurrencias en la ventana `[firstDoseAt, firstDoseAt + durationDays días locales)`. `firstDoseAt` es el límite inferior, no necesariamente una toma: si no coincide con una hora fija, la primera toma es la siguiente hora fija. Resultado: `durationDays × fixedTimes.length` tomas.
   - Horas que no existen por DST se recorren lo que dura el salto (02:30 → 03:30), y las ambiguas toman la primera ocurrencia (Luxon por sí solo toma la segunda). Si dos horas caen en el mismo instante tras el salto, queda una sola toma. Hay tests con `America/New_York` y `Europe/Madrid` (México ya no tiene horario de verano).
   - `endAt` = máximo `scheduledAt` de todas las tomas.
8. **Contradicciones del texto del SPEC.** El modelo Prisma manda: se usa `resolvedAt`, no `takenAt`/`skippedAt`/`snoozedUntil`; el snooze se expresa con `effectiveAt`. Login devuelve `{ accessToken, user }` más la cookie de refresh. `GET /api/treatments?status=` acepta también `CANCELLED`.
9. **Librerías compartidas sin decoradores**, para no meter `class-validator` ni `reflect-metadata` en el bundle de Angular:
   - `libs/shared/contracts`: enums, **esquemas zod** de cada petición (los valida la API con un pipe y los reutilizan los formularios de la PWA), tipos inferidos, constantes (snooze = 10 min, recordatorios = 3, etc.) y payload de push.
   - `libs/shared/schedule-engine`: motor puro de generación de tomas (Luxon). **Lo usan la API (fuente de verdad) y el frontend** (vista previa instantánea del cronograma en el formulario).
10. **Endpoints añadidos** al contrato del SPEC:
    - `POST /api/auth/refresh` y `POST /api/auth/logout`.
    - `PATCH /api/users/me`: nombre y zona horaria.
    - `PATCH /api/treatments/:id`: edición.
    - `GET /api/doses/:id/actions/:action?t=`: acciones desde la notificación.
    - `GET /api/health`.
11. **Primer plano.** La app abierta refresca `/doses/today` al recibir `swPush.messages`, al volver a primer plano (`visibilitychange`) y cada 60 s. Si hay una toma vencida, muestra un modal con los 3 botones, `navigator.vibrate([300,150,300])` y un tono corto (solo si ya hubo interacción del usuario).
12. **Topología de producción.** El contenedor `web` (Nginx) sirve el build de Angular, aplica `Cache-Control: no-cache` a `ngsw.json`, `ngsw-worker.js`, `index.html` y `manifest.webmanifest`, y hace proxy de `/api/*` a `api:3000`. Solo `web` publica puerto, en `127.0.0.1:8080`. El Nginx del host termina TLS (certbot) y hace proxy a ese puerto. `db` y `api` quedan en una red interna.
13. **Migraciones.** Un servicio one-shot `migrate` (`prisma migrate deploy`) corre antes de `api` mediante `depends_on: condition: service_completed_successfully`.
14. **Solo Android/Chrome** es objetivo de v1. iOS Safari soporta Web Push con limitaciones y no se valida.

### Modelo de datos: cambios sobre el SPEC

- `@db.Timestamptz(3)` en todos los `DateTime`.
- `DoseStatus` + `MISSED`.
- `DoseEvent` + `nextNotifyAt DateTime? @db.Timestamptz(3)`, `reminderCount Int @default(0)` e índice `@@index([status, nextNotifyAt])`.
- `RefreshToken` (id, userId, tokenHash, familyId, expiresAt, rotatedAt, replacedById, revokedAt, createdAt): rotación y detección de reutilización, con 30 s de gracia para un reintento cuya respuesta se perdió (migración `refresh_token_rotation`).
- `Medication` + `endedAt DateTime? @db.Timestamptz(3)`: se marca al quitarlo en una edición, para conservar su historial, porque `onDelete: Cascade` borraría sus tomas.
- `Treatment` conserva `patientUserId` y `createdByUserId` (preparado para v2).

---

## 3. Hitos

Cada hito termina con CI en verde (formato, lint, tipos, pruebas y build) y una demo verificable.
**Riesgo principal:** el push con la app cerrada en Android. Por eso se valida **en el dominio real al final del Hito 3**, no en el 5.

### Prerrequisitos

- [x] Repositorio en GitHub: `OssprO/meditorio` (público).
- [x] DNS: `meditorio.osspro.site` → VPS.
- [x] VPS: Docker, nginx, certbot y el usuario `deploy` (ya los usa DepAdmin).
- [x] VPS: `/opt/meditorio`, `.env`, virtual host y certificado (`docs/DESPLIEGUE.md` §1–4).
- [x] GitHub: secrets `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY` y `DEPLOY_KNOWN_HOSTS`, variable `APP_URL` y entorno `production` (`docs/DESPLIEGUE.md` §5).
- [x] Un teléfono Android con Chrome.

### Hito 1 — Monorepo, Docker, esquema y CI/CD ✅ (v1.0.0)

- pnpm workspaces: `apps/web` (Angular 22 + Tailwind 4, zoneless), `apps/api` (Nest 12, ESM), `libs/shared/contracts`, `libs/shared/schedule-engine` y `tools/release` (copiado de DepAdmin).
- ESLint (typescript-eslint + angular-eslint, con OnPush y signals obligatorios), Prettier, TypeScript estricto, husky, commitlint y lint-staged.
- Prisma 7.10: `prisma.config.ts`, esquema completo (con los cambios de §2) y migración `init`. Cliente ESM, como DepAdmin: el spike de CommonJS ya no aplica.
- API base:
  - configuración validada con zod;
  - filtro global con Problem Details (RFC 9457);
  - prefijo `/api`, Helmet, sin CORS (mismo origen);
  - `TRUST_PROXY`;
  - logs pino sin query string ni credenciales;
  - `GET /api/health` y `/api/health/ready`.
- Docker:
  - `Dockerfile` con targets `api` y `web`;
  - `infra/web/default.conf`: cabeceras del SW, CSP y caché inmutable de los archivos con hash;
  - `docker-compose.yml` en la raíz (stack local);
  - `infra/docker-compose.yml` (producción) y `infra/docker-compose.dev.yml` (Postgres en `:5435`).
- `infra/deploy.sh` y `infra/backup.sh` adaptados de DepAdmin con nombres propios; virtual host en `infra/nginx/`.
- GitHub Actions: `ci.yml` (formato, lint, tipos, unit, integración, build, auditoría e imágenes) y `deploy.yml` (versión, GHCR, SSH y Release). Más Dependabot hacia `develop`.
- Documentación: `docs/DESPLIEGUE.md` y los ADR 0001–0003.
- **Demo:** `docker compose up -d --build` levanta todo en `http://localhost:8064`; la PWA muestra la versión que reporta `/api/health`.
- **Cierra:** criterio 6 (stack con un solo comando).

### Hito 2 — Autenticación + motor de cronogramas ✅ (v1.1.0)

- `AuthModule`/`UsersModule` (capas `domain` / `application` / `infrastructure` / `http`, como DepAdmin):
  - register (con zona horaria; entra de inmediato), login, refresh (rotación + detección de reutilización + gracia de 30 s), logout, `GET /auth/me`, `PATCH /users/me`.
  - argon2id (parámetros OWASP), access token JWT HS256 de 15 min con `jose`, refresh token en cookie `meditorio_refresh` (`HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/api/auth`), guardia global `AccessTokenGuard` con `@Public()`, decorador `@CurrentUser()`.
  - Límite de intentos: `AUTH_ATTEMPTS_PER_MINUTE` (10 por defecto) por IP en el registro y por IP + email en el login.
  - Errores del dominio sin framework (`AppError`) y validación con zod (`ZodValidationPipe`) → Problem Details `VALIDATION_FAILED` con `errors[]`.
- Contratos compartidos: esquemas zod de registro, login, perfil y cronograma de un medicamento (`medicationScheduleSchema`, con límites: 365 días, 168 h, 12 horas fijas, 3000 tomas).
- `libs/shared/schedule-engine`, funciones puras:
  - `generateDoses(schedule, timezone): Date[]`
  - `computeEndAt(instants)`
  - `diffForEdit(existingDoses, plannedInstants, now)` por medicamento: qué tomas conservar, quitar o crear. **Nunca se borra el historial**: las resueltas y las ya vencidas se conservan; solo se quitan las futuras `PENDING`/`SNOOZED` que el plan ya no tiene; nunca se crean tomas con `scheduledAt <= now`. Conservar la fila de `Medication` con `endedAt`, o borrarla si no tiene tomas resueltas, le toca al servicio de tratamientos (Hito 3).
  - El envoltorio Nest (`ScheduleGeneratorService`) pasa al Hito 3, junto con su primer usuario, `TreatmentsModule`.
- CI aplica de verdad los pisos de cobertura: `test` corre con `--coverage` en el motor (95 %) y en la API (90 % de `domain/` y `application/`).
- **Tests exhaustivos del motor**:
  - Intervalo: 6/8/12/24 h y no divisores (5 h, 7 h) → `ceil` (ventana `[firstDoseAt, +durationDays·24 h)`).
  - Horas fijas: primer día parcial, `firstDoseAt` igual a una hora fija, horas desordenadas o duplicadas, cruce de medianoche (23:00 y 00:30).
  - DST hacia adelante y hacia atrás (NY, Madrid) y `America/Mexico_City`.
  - `endAt` con varios medicamentos.
  - Inmutabilidad: snooze o toma tardía no alteran el `scheduledAt` de las demás.
  - Escenario de 5 medicamentos mixtos con conteo exacto.
  - Cobertura ≥ 95 % en el motor (hoy: 100 % de líneas, 97 % de ramas).
- **Pruebas de la API:** unitarias de los casos de uso con dobles en memoria (100 %) e integración HTTP contra Postgres 18: cabeceras de la cookie, rotación, reutilización, dos refresh simultáneos con el mismo token, logout, perfil y límites de intentos.
- **Cierra (lógica):** criterio 1.

### Hito 3 — Tratamientos, tomas, notificaciones y validación en el dominio real ✅ (v1.1.0; falta la validación en el teléfono, `docs/acceptance.md`)

- `ScheduleGeneratorService` (`ScheduleGenerator`): el motor con la zona del usuario, leída al crear o editar.
- `TreatmentsModule`:
  - `POST`, `GET` (`?status=`), `GET :id` (progreso por tratamiento y por medicamento), `PATCH :id` y `PATCH :id/cancel`.
  - Edición: el cuerpo es el tratamiento completo. Un medicamento con `id` se cambia, uno sin `id` se agrega y uno omitido se quita. Todo en una transacción con la fila del tratamiento bloqueada (`FOR UPDATE`), usando `diffForEdit`. Un medicamento quitado con historial queda con `endedAt` y sus tomas vencidas abiertas pasan a `SKIPPED`; sin historial, se borra. `endAt` se recalcula.
  - Cancelar pasa a `SKIPPED` **todas** las tomas abiertas, no solo las futuras: una vencida de un tratamiento cancelado no debe seguir avisando.
  - Un tratamiento que empezó días atrás conserva sus tomas pasadas (cuentan en el progreso), pero solo se notifican las de los últimos 15 min; las demás no generan una ráfaga de avisos atrasados. El mantenimiento las marca `MISSED`.
  - Límite: 20 medicamentos por tratamiento.
- `DosesModule`:
  - `GET /doses/today`: día local del usuario, más las abiertas de las últimas 12 h; sin tratamientos cancelados.
  - Máquina de estados (`decide`): tomar u omitir desde `PENDING`, `SNOOZED` o `MISSED`; repetir la misma acción no hace nada; pasar de `TAKEN` a `SKIPPED` o al revés es 409. Posponer solo una toma abierta y ya vencida. Actualización con compare-and-set (estado + `effectiveAt`).
  - `GET /doses/:id/actions/:action?t=` (`@Public`): JWT HS256 con `ACTION_TOKEN_SECRET` y audiencia propia, 24 h, `ver` = `effectiveAt`. Repetir una acción ya aplicada es inocuo; un enlace anterior al último snooze se rechaza (409 `STALE_ACTION_LINK`).
- `NotificationsModule`: `vapid-public-key` (pública; 503 `PUSH_NOT_CONFIGURED` sin claves), suscripciones (upsert por `endpoint`; un dispositivo pasa a la última cuenta que lo suscribió), `test` y `PushNotifier` con `web-push` (borra la suscripción en 404/410; del endpoint solo se registra el host).
- `DoseScheduler` (segundo 0 de cada minuto) y `DoseMaintenance` (cada 5 min, segundo 30):
  - Claim en una sola sentencia: `FOR UPDATE OF d SKIP LOCKED`, lotes de 200. Excluye tratamientos no activos, medicamentos terminados, tomas de más de 12 h y tomas ya superadas por la siguiente del mismo medicamento.
  - Aviso inicial y 3 recordatorios cada 10 min; un snooze vuelve a empezar. Tras una caída, un solo aviso «Toma atrasada».
  - Todo cae en minutos enteros: el tick se redondea a su minuto (aunque el timer dispare unos milisegundos antes o después) y los recordatorios y snoozes se calculan desde el inicio del minuto, para que el siguiente tick los encuentre vencidos.
  - `web-push`: `urgency: high`, `TTL: 600`, `topic` = id de la toma.
  - Mantenimiento: `MISSED` y `COMPLETED`. Un job diario (04:15 UTC) borra los refresh tokens vencidos.
  - Los timers solo se registran con `JOBS_ENABLED` (`ConditionalModule`).
- Configuración: `ACTION_TOKEN_SECRET` obligatoria; el par VAPID es opcional en `env.ts` (sin él no se envían avisos), pero obligatorio en `infra/docker-compose.yml`. Claves VAPID mal formadas detienen la API al arrancar. Script `pnpm vapid:generate`.
- **Push-lab en `apps/web`**: service worker de Angular (solo en build de producción), manifest, íconos generados (`tools/icons`), entrar o crear cuenta, «Activar avisos», «Probar notificación», «Programar una toma de prueba en 2 minutos» y el valor de `Notification.maxActions`.
- Pruebas: unitarias de dominio y casos de uso (99 % de líneas) e integración contra Postgres 18: tratamientos (escenario de 5 medicamentos = 77 tomas), tomas y enlaces firmados, el claim con 4 llamadas concurrentes sobre 40 tomas sin duplicados, recordatorios, snooze, aviso atrasado, `MISSED` y `COMPLETED`, y suscripciones.
- **Pendiente: despliegue real y validación en el teléfono** (`docs/DESPLIEGUE.md` §6, «Los avisos en el teléfono»): registrar `Notification.maxActions`, instalar la PWA, recibir el push con la app cerrada y probar «Tomada» y «Posponer» desde la notificación.
- **Cierra:** criterios 2, 3 y 5 (backend); la parte backend del 4.

### Hito 4 — Frontend PWA completo ✅ (v1.1.0; falta probarlo en el teléfono, `docs/acceptance.md`)

**Hecho:**

- Rutas: `/login`, `/register`, `/today`, `/treatments`, `/treatments/new`, `/treatments/:id`, `/treatments/:id/edit` y `/profile`, con una barra inferior (Hoy, Tratamientos, Perfil).
- Sesión (`Session`):
  - el access token vive solo en memoria;
  - se restaura al arrancar (`provideAppInitializer`);
  - se renueva 1 min antes de vencer;
  - una sola renovación a la vez: una promesa compartida por pestaña y `navigator.locks` entre pestañas.
  - Sus llamadas usan `HttpBackend`, así que un 401 nunca vuelve a entrar al interceptor.
- Interceptor: ante un 401, renueva la sesión una vez y reintenta; si no puede, manda a `/login`.
- Formularios con **Signal Forms**, estables (`@publicApi 22.0`).
- El wizard convierte las horas locales con la zona **del perfil** (Luxon) y muestra la vista previa con `generateDoses`.
- Hoy:
  - cada tap se aplica al instante y se deshace si la API lo rechaza;
  - una respuesta que salió antes del tap no lo deshace;
  - se recarga con cada push, con cada clic en una notificación y al volver a la pestaña;
  - «+10 min» solo aparece en las tomas que ya tocan.
- API nueva:
  - `GET /api/notifications/subscriptions`: dispositivos sin su endpoint;
  - `DELETE /api/notifications/subscriptions/:id`;
  - `POST /api/notifications/subscriptions` responde `{id}`, y la PWA vuelve a registrar el dispositivo en cada arranque.
- El laboratorio de avisos del Hito 3 pasó a **Perfil**: probar notificación, toma de prueba en 2 min y «Detalles técnicos».
- E2E con Playwright en `apps/e2e`, con `pnpm test:e2e`. Corre local y necesita Docker. Levanta:
  - PostgreSQL 18 con Testcontainers;
  - la API compilada;
  - `ng serve`.
  - Todavía no corre en CI.

**Plan original:**

- Infraestructura:
  - App zoneless; `provideServiceWorker`.
  - `ngsw-config.json`: app shell prefetch, assets lazy. `/api` **no aparece en `dataGroups`**, así que esas peticiones van directo a la red y no se guardan datos de salud en Cache Storage.
  - Manifest e iconos generados: 192, 512, maskable y `badge-72` monocromo.
  - Paleta y tipografía en Tailwind.
- Capa de datos:
  - `AuthStore` (signals) y un interceptor que adjunta el access token y reintenta tras `refresh` (con cola para refresh concurrente).
  - Guards de ruta.
  - Servicios HTTP tipados con `libs/shared/contracts`.
- `PushNotificationService` (`SwPush`): estado del permiso, suscribir/desuscribir, prueba y manejo de `notificationClicks`/`messages`.
- Vistas:
  1. **Login / Registro**: detecta `Intl…timeZone`.
  2. **Hoy**:
     - banner del estado de avisos;
     - tarjetas de vencidas y pendientes con Tomada, +10 min y Omitir (actualización optimista);
     - línea de tiempo del día;
     - modal de alerta en primer plano (vibración y tono);
     - `?doseId=` resalta o abre la toma.
  3. **Nuevo / Editar tratamiento**: wizard en 2 pasos.
     - Lista dinámica de N medicamentos: Signal Forms si son estables en v22; si no, Reactive Forms `FormArray` + `toSignal`.
     - Modo «Cada X horas» o «Horas específicas» (chips de horas).
     - **Vista previa del cronograma** calculada con `schedule-engine` en vivo, junto con la fecha de fin.
  4. **Mis tratamientos**: activos y pasados, barra de progreso, detalle, cancelar y editar.
  5. **Perfil**: zona horaria, dispositivos con avisos activos y cerrar sesión (desuscribe).
- Accesibilidad: botones ≥ 48 px, contraste AA, `aria-live` en alertas. Estados vacíos, de carga y de error en español.
- **Un solo refresh a la vez.** Dos refresh simultáneos con la misma cookie pueden dejar en el navegador el token que ya rotó (las dos respuestas traen `Set-Cookie` y gana la última), y el siguiente refresh, pasada la gracia de 30 s, revocaría la sesión. La PWA comparte una sola promesa de refresh por pestaña y usa `navigator.locks` entre pestañas.
- Tests:
  - unitarios de stores y servicios;
  - de componentes en el wizard y en Hoy;
  - **Playwright E2E**: registro → crear tratamiento mixto → ver Hoy → tomar/posponer.
- **Cierra:** criterio 4 completo; experiencia completa de los criterios 1 y 5.

### Hito 5 — Producción, verificación en Android y checklist (rama `feat/hito-5`; falta la aceptación en el teléfono)

**Plan original:**

- Endurecimiento:
  - el `?t=` de las URLs de acciones no se escribe en los access logs (formato de log sin query string en ambos Nginx);
  - cabeceras de seguridad (CSP compatible con el SW), gzip/brotli y caché inmutable de assets con hash;
  - límites de tamaño de body;
  - logs estructurados (pino);
  - backup diario de Postgres (`pg_dump` con cron en el host o un contenedor) con retención.
- Lighthouse PWA/performance en móvil; prueba de actualización del SW (nueva versión → aviso «Actualizar»).
- **Prueba de aceptación en Android**, con resultados registrados en `docs/acceptance.md` (los 6 puntos).
- `README.md`: desarrollo local, variables, despliegue, rotación de VAPID y restauración del backup.

**Hecho:**

- **Ya desde el Hito 1:**
  - logs sin query string en ambos nginx;
  - CSP y cabeceras de seguridad;
  - gzip y caché inmutable;
  - límites de body (1 MB en nginx, 100 KB en la API);
  - pino con redacción;
  - `backup.sh` con restic, B2 y retención de 14 copias diarias, 8 semanales y 12 mensuales.
- **Brotli: no.** La imagen oficial de nginx no trae el módulo, y gzip basta para el tamaño de la app. No vale una imagen propia.
- **Aviso «Hay una versión nueva · Actualizar»** (`AppUpdates`):
  - comprueba al volver a primer plano y cada hora;
  - nunca recarga solo;
  - recarga ante un estado irrecuperable del SW.
  - Probado de verdad sobre el build de Docker, de v1 a v2.
- **Rotación de VAPID** sin intervención:
  - la API borra las suscripciones que responden 403 (llave anterior);
  - la PWA reemplaza la suya con la llave nueva al abrirse, sin pedir permiso otra vez.
- **Aviso de privacidad** (`/privacidad`), enlazado desde Entrar, Crear cuenta y Perfil. Dice que los respaldos conservan los datos hasta un año.
- **Borrar la cuenta:**
  - `DELETE /api/users/me` pide la contraseña (403 `WRONG_PASSWORD` si no coincide), tiene el mismo límite que el login y borra todo en cascada;
  - en Perfil, «Borrar mi cuenta» con confirmación.
- **Borrar un tratamiento** (`DELETE /treatments/:id`), en cualquier estado, desde su detalle y con confirmación. Así se quitan los tratamientos de «Programar una toma de prueba» y los capturados por error.
- **Log `Dose notification sent`** con `delayMs` por aviso, sin datos clínicos, para medir el retraso real (aceptación 3).
- **E2E de aceptación 1:** 5 medicamentos mixtos, 85 tomas, fin el dom 24 ene 2027, 20:00. También E2E de privacidad y de borrado de cuenta.
- **Comprobado en local:**
  - `docker compose up -d --build` desde cero (aceptación 6);
  - instalable sin errores;
  - Lighthouse con los resultados en `docs/acceptance.md`;
  - restauración con `pg_restore` y `restic dump`.
- **README:** variables, rotación de VAPID y restauración del respaldo. `robots.txt` que bloquea todo.

**Estimación total:** ≈ 13–18 días de trabajo efectivo.

---

## 4. Riesgos y mitigaciones

| Riesgo                                             | Mitigación                                                                                                                                                                                                                    |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Doze/ahorro de batería de Android retrasa el push  | `urgency: high`, TTL corto; medición real en el Hito 3; nota en la UI para excluir Chrome de la optimización de batería.                                                                                                      |
| Acciones de la notificación sin JWT                | Tokens firmados por toma y acción, versionados por `effectiveAt` e idempotentes.                                                                                                                                              |
| GET con efectos (limitación de ngsw `sendRequest`) | Token de alcance mínimo, `Cache-Control: no-store` y `Referrer-Policy: no-referrer`. Alternativa documentada: SW personalizado que importa `ngsw-worker.js` y hace `POST`.                                                    |
| Cron caído o lento                                 | Claim con `SKIP LOCKED`, guardia anti-solapamiento, ventana de recuperación y healthcheck.                                                                                                                                    |
| Errores de zona horaria                            | Todo en UTC/`timestamptz`; horas fijas calculadas con Luxon en la zona del usuario; tests de DST.                                                                                                                             |
| Prisma 7/8 en transición                           | Fijar 7.10.x; no usar RC.                                                                                                                                                                                                     |
| Datos de salud (privacidad)                        | Aislamiento por `userId` en cada consulta (tests de acceso cruzado), HTTPS, sin datos clínicos en logs y aviso de privacidad básico. Un endpoint para borrar la cuenta (`DELETE /users/me`) queda como opcional en el Hito 5. |

## 5. Fuera de alcance v1 (el modelo queda preparado)

Cuidadores y pacientes dependientes (`patientUserId` ≠ `createdByUserId`), inventario, interacciones, exportación PDF, recuperación de contraseña por email, i18n (solo español) e iOS.
