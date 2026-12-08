# SPEC.md — Meditorio (MVP v1)

## 1. Visión y Objetivo del Producto

**Meditorio** es una Progressive Web App (PWA) móvil-first diseñada para gestionar tratamientos médicos personales con múltiples medicamentos y enviar notificaciones push nativas en Android cuando corresponde cada toma.

- **Dominio de producción:** `https://meditorio.osspro.site`
- **Objetivo del MVP (v1):** Permitir que cada usuario cree su cuenta, registre uno o varios tratamientos con N medicamentos (por intervalo fijo o por horas específicas), reciba notificaciones Web Push puntuales desde el servidor y marque cada toma como **Tomada**, **Posponer 10 min** u **Omitida**, manteniendo siempre el horario original de las tomas subsecuentes.
- **Fuera de alcance en v1 (preparar modelo para v2):** Cuidadores o perfiles dependientes ("vigilar" tratamientos de terceros), inventario/alertas de pocas pastillas, interacción medicamentosa y exportación PDF.

---

## 2. Stack Tecnológico y Arquitectura

### 2.1 Estructura del Monorepo

Monorepo gestionado con **Nx** (o npm workspaces + estructura Nx limpia) con separación estricta de responsabilidades:

- `apps/web`: Frontend SPA/PWA en **Angular (última versión estable: v21+)**, standalone components, Signals, `ChangeDetectionStrategy.OnPush`, `@angular/service-worker` y Angular Material / Tailwind CSS (mobile-first).
- `apps/api`: Backend REST + Scheduler en **NestJS (última versión estable)** con TypeScript estricto, Prisma ORM (o TypeORM), `@nestjs/schedule` y `web-push`.
- `libs/shared/contracts`: DTOs, interfaces, enums y validaciones compartidas entre frontend y backend (principio DRY).

### 2.2 Principios de Ingeniería Obligatorios

- **SOLID & DRY:** Separar lógica de dominio pura (cálculo de cronograma de tomas) de infraestructura (controladores HTTP, Prisma, Web Push).
- **Angular Moderno:** 100% Standalone Components, Signals (`signal`, `computed`, `effect`), `input()` / `output()`, control flow nativo (`@if`, `@for`, `@switch`), inyección con `inject()`, sin `NgModules` innecesarios.
- **NestJS Modular:** Módulos cohesionados (`AuthModule`, `UsersModule`, `TreatmentsModule`, `DosesModule`, `NotificationsModule`), `ValidationPipe` global con `class-validator`, manejo centralizado de excepciones y configuración tipada (`@nestjs/config`).
- **Zonas horarias:** Almacenar todos los timestamps en **UTC (`timestamptz`)** en base de datos y enviar/mostrar en la zona horaria del usuario (`America/Mexico_City` o zona detectada por el navegador).

### 2.3 Base de Datos e Infraestructura (Docker Compose)

- **Base de datos:** PostgreSQL 16 (contenedor dedicado con volumen persistente).
- **Reverse Proxy:** Nginx (o integración con el proxy existente en el VPS) sirviendo `apps/web` como archivos estáticos con headers correctos para Service Worker (`Cache-Control: no-cache` en `ngsw.json` y `ngsw-worker.js`) y enrutando `/api/*` hacia `apps/api`.
- **Orquestación:** `docker-compose.yml` con servicios `db`, `api` y `web` en una red interna aislada.

---

## 3. Reglas de Dominio y Flujos Funcionales

### 3.1 Autenticación y Perfiles (v1)

- Registro e inicio de sesión con `email` (o `username`), `name` y `password` (hash con `bcrypt`/`argon2`).
- Autenticación mediante JWT (`access_token` + `refresh_token` o JWT de larga duración configurable para PWA personal).
- Aislamiento estricto por usuario: cada endpoint filtra por `userId` extraído del token.
- _Nota arquitectónica para v2:_ El modelo `Treatment` debe tener `patientUserId` y `createdByUserId` (en v1 ambos apuntan al mismo `userId`) para habilitar en v2 la gestión de pacientes dependientes sin migrar la estructura base.

### 3.2 Alta de Tratamiento y Medicamentos

Un usuario puede tener uno o más tratamientos activos o finalizados:

- **Datos del tratamiento:**
  - `diagnosisName` (ej. _"Faringitis estreptocócica"_).
  - `notes` (opcional).
  - `startAt` (fecha y hora de inicio general del tratamiento).
  - `endAt` (calculado automáticamente como el `scheduledAt` máximo de todas las tomas generadas en sus medicamentos).
  - `status`: `ACTIVE` | `COMPLETED` | `CANCELLED`.
- **Medicamentos (`N` por tratamiento):**
  - `name` (ej. _"Amoxicilina 500 mg"_).
  - `dosage` (ej. _"1 cápsula"_, _"5 ml"_).
  - `instructions` (opcional, ej. _"Con alimentos"_).
  - `durationDays` (entero positivo, ej. `7`).
  - `firstDoseAt` (fecha/hora de la primera toma de este medicamento; por defecto hereda `treatment.startAt`, editable por fármaco).
  - `scheduleMode`:
    1. **`INTERVAL` (Por intervalo fijo):** El usuario define `intervalHours` (ej. `6`, `8`, `12`, `24`). El sistema genera todas las tomas desde `firstDoseAt` sumando `intervalHours` hasta cubrir `durationDays` (`totalDoses = Math.floor((durationDays * 24) / intervalHours)`).
    2. **`FIXED_TIMES` (Horas específicas):** El usuario define un arreglo de horas locales del día (ej. `["08:00", "16:00", "23:00"]`) y `firstDoseAt`. El sistema genera las tomas correspondientes durante `durationDays` a partir de `firstDoseAt` (omitiendo en el día 1 las horas anteriores a `firstDoseAt` y completando los días restantes hasta cumplir las tomas del periodo).

### 3.3 Ciclo de Vida y Reglas de las Tomas (`DoseEvent`)

Al crear o editar un tratamiento, el motor de dominio pre-genera todos los registros `DoseEvent` en base de datos para garantizar consultas rápidas y confiables del scheduler.

- **Estados de `DoseEvent`:**
  - `PENDING`: Toma programada aún no resuelta.
  - `TAKEN`: Marcada como tomada por el usuario (`takenAt` registrado).
  - `SNOOZED`: Pospuesta 10 minutos (`snoozedUntil = now + 10 min`, `snoozeCount` incrementado).
  - `SKIPPED`: Omitida explícitamente por el usuario (`skippedAt` registrado).
- **Regla de inmutabilidad del horario original:**
  - Si una toma programada a las `14:00` se marca como `TAKEN` a las `15:30` o se pospone 10 minutos, **las tomas posteriores (`22:00`, etc.) conservan intacto su `scheduledAt` original**.

---

## 4. Modelo de Datos (PostgreSQL / Prisma)

```prisma
enum TreatmentStatus {
  ACTIVE
  COMPLETED
  CANCELLED
}

enum ScheduleMode {
  INTERVAL
  FIXED_TIMES
}

enum DoseStatus {
  PENDING
  SNOOZED
  TAKEN
  SKIPPED
}

model User {
  id                String             @id @default(uuid())
  email             String             @unique
  name              String
  passwordHash      String
  timezone          String             @default("America/Mexico_City")
  createdAt         DateTime           @default(now())
  updatedAt         DateTime           @updatedAt
  treatments        Treatment[]        @relation("PatientTreatments")
  createdTreatments Treatment[]        @relation("CreatorTreatments")
  pushSubscriptions PushSubscription[]
}

model PushSubscription {
  id        String   @id @default(uuid())
  userId    String
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  endpoint  String   @unique
  p256dh    String
  auth      String
  userAgent String?
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@index([userId])
}

model Treatment {
  id              String          @id @default(uuid())
  patientUserId   String
  createdByUserId String
  patient         User            @relation("PatientTreatments", fields: [patientUserId], references: [id], onDelete: Cascade)
  createdBy       User            @relation("CreatorTreatments", fields: [createdByUserId], references: [id], onDelete: Cascade)
  diagnosisName   String
  notes           String?
  startAt         DateTime
  endAt           DateTime
  status          TreatmentStatus @default(ACTIVE)
  medications     Medication[]
  createdAt       DateTime        @default(now())
  updatedAt       DateTime        @updatedAt

  @@index([patientUserId, status])
}

model Medication {
  id            String       @id @default(uuid())
  treatmentId   String
  treatment     Treatment    @relation(fields: [treatmentId], references: [id], onDelete: Cascade)
  name          String
  dosage        String
  instructions  String?
  durationDays  Int
  firstDoseAt   DateTime
  scheduleMode  ScheduleMode
  intervalHours Int?
  fixedTimes    String[]     // Ej: ["08:00", "16:00", "23:00"]
  doses         DoseEvent[]
  createdAt     DateTime     @default(now())
  updatedAt     DateTime     @updatedAt

  @@index([treatmentId])
}

model DoseEvent {
  id             String     @id @default(uuid())
  medicationId   String
  medication     Medication @relation(fields: [medicationId], references: [id], onDelete: Cascade)
  scheduledAt    DateTime
  effectiveAt    DateTime   // Igual a scheduledAt; si se pospone, apunta al nuevo disparo (+10 min)
  status         DoseStatus @default(PENDING)
  notifiedCount  Int        @default(0)
  lastNotifiedAt DateTime?
  snoozeCount    Int        @default(0)
  resolvedAt     DateTime?
  createdAt      DateTime   @default(now())
  updatedAt      DateTime   @updatedAt

  @@index([status, effectiveAt])
  @@index([medicationId, scheduledAt])
}
```

---

## 5. Arquitectura de Notificaciones Web Push (Android + VPS)

### 5.1 Flujo Técnico End-to-End

1. **Configuración VAPID:** Variables `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` y `VAPID_SUBJECT=mailto:admin@osspro.site` en `.env` del backend.
2. **Registro en PWA (`apps/web`):**
   - `ngsw-config.json` configurado para caché de assets y app shell.
   - Servicio Angular `PushNotificationService` que usa `SwPush`:
     - Solicita permiso (`Notification.requestPermission()`).
     - Llama `swPush.requestSubscription({ serverPublicKey })`.
     - Envía `POST /api/notifications/subscriptions` con el objeto de suscripción.
   - Escucha `swPush.notificationClicks` para manejar acciones directas (`take`, `snooze`, `skip`) o navegar al detalle de la toma.
3. **Worker / Cron en NestJS (`apps/api`):**
   - `@Cron(CronExpression.EVERY_MINUTE)` ejecuta `DoseSchedulerService.dispatchDueDoses()`.
   - Busca `DoseEvent` donde:
     - `status IN ('PENDING', 'SNOOZED')`
     - `effectiveAt <= now()`
     - `lastNotifiedAt IS NULL OR lastNotifiedAt < effectiveAt` (evita duplicados en el mismo minuto o tras un snooze).
   - Obtiene todas las `PushSubscription` del `patientUserId`.
   - Envía el payload Web Push con `web-push`:
     ```json
     {
       "notification": {
         "title": "Hora de tu medicina: Amoxicilina 500 mg",
         "body": "1 cápsula · Faringitis estreptocócica (14:00)",
         "icon": "/icons/icon-192x192.png",
         "badge": "/icons/badge-72x72.png",
         "vibrate": [300, 150, 300, 150, 300],
         "tag": "dose-<doseId>",
         "renotify": true,
         "requireInteraction": true,
         "actions": [
           { "action": "take", "title": "Tomada" },
           { "action": "snooze", "title": "Posponer 10 min" },
           { "action": "skip", "title": "Omitir" }
         ],
         "data": {
           "doseId": "<doseId>",
           "url": "/today?doseId=<doseId>"
         }
       }
     }
     ```
   - Si Google FCM responde `410 Gone` o `404 Not Found`, eliminar automáticamente esa suscripción expirada de la tabla `PushSubscription`.
4. **Refuerzo en primer plano:** Si la PWA está abierta cuando vence una toma, mostrar modal/banner de alerta inmediata con botones **Tomada**, **Posponer 10 min** y **Omitir**, disparando `navigator.vibrate([300, 150, 300])` y un tono corto opcional si hubo interacción previa.

---

## 6. Contratos API REST (`/api`)

### Auth & Perfil

- `POST /api/auth/register` — Registro de usuario (`email`, `name`, `password`, `timezone`).
- `POST /api/auth/login` — Retorna `{ accessToken, user }`.
- `GET /api/auth/me` — Perfil actual.

### Notificaciones Push

- `GET /api/notifications/vapid-public-key` — Retorna `{ publicKey }`.
- `POST /api/notifications/subscriptions` — Registra o actualiza suscripción push del dispositivo.
- `DELETE /api/notifications/subscriptions` — Elimina suscripción al cerrar sesión o desactivar avisos.
- `POST /api/notifications/test` — Envía una notificación push inmediata de prueba al usuario autenticado (indispensable para validar instalación PWA en Android).

### Tratamientos y Tomas

- `POST /api/treatments` — Crea tratamiento + lista de medicamentos y genera automáticamente todos los `DoseEvent`.
- `GET /api/treatments` — Lista tratamientos del usuario (`?status=ACTIVE|COMPLETED`).
- `GET /api/treatments/:id` — Detalle de tratamiento, medicamentos y progreso de cumplimiento.
- `PATCH /api/treatments/:id/cancel` — Cancela tratamiento y marca tomas futuras pendientes como `SKIPPED`.
- `GET /api/doses/today` — Tomas del día agrupadas por estado (`DUE_NOW`, `UPCOMING`, `COMPLETED`), ordenadas cronológicamente.
- `POST /api/doses/:id/take` — Marca `status = TAKEN`, `resolvedAt = now()`.
- `POST /api/doses/:id/snooze` — Marca `status = SNOOZED`, `effectiveAt = now() + 10 min`, `snoozeCount += 1` (sin alterar `scheduledAt` ni las tomas futuras).
- `POST /api/doses/:id/skip` — Marca `status = SKIPPED`, `resolvedAt = now()`.

---

## 7. Vistas UI/UX (Mobile-First PWA)

1. **Login / Registro:** Formulario minimalista con detección automática de `Intl.DateTimeFormat().resolvedOptions().timeZone`.
2. **Hoy (Vista Principal):**
   - Banner superior de estado de notificaciones push (si no están activas en el dispositivo, botón prominente _"Activar avisos en este teléfono"_ + botón _"Probar notificación"_).
   - Tarjetas de **Tomas pendientes / vencidas** con 3 botones claros: **Tomada**, **+10 min**, **Omitir**.
   - Línea de tiempo del resto del día.
3. **Nuevo Tratamiento (Wizard o formulario dinámico):**
   - Paso 1: Diagnóstico y fecha/hora de inicio.
   - Paso 2: Lista dinámica (`FormArray` con Signals) para agregar/quitar N medicamentos, eligiendo entre **Cada X horas** u **Horas específicas**, duración en días y vista previa del cronograma generado antes de guardar.
4. **Mis Tratamientos:** Lista de tratamientos activos y pasados con barra de progreso (`tomas tomadas / total de tomas`).

---

## 8. Criterios de Aceptación del MVP

- [ ] Al crear un tratamiento con 5 medicamentos (mezclando modo intervalo y horas fijas), se generan exactamente las tomas esperadas y se calcula correctamente la fecha de fin del tratamiento.
- [ ] Al instalar la PWA en Android (`https://meditorio.osspro.site`), el usuario puede suscribirse a Web Push y recibir una notificación de prueba con la app cerrada.
- [ ] El cron de NestJS dispara la notificación push en el minuto exacto en que vence `effectiveAt`.
- [ ] Al tocar **Posponer 10 min** (desde la notificación o desde la app), se vuelve a notificar exactamente 10 minutos después, mientras el horario original de las siguientes tomas permanece sin cambios.
- [ ] Al marcar **Tomada** u **Omitir**, la toma no vuelve a notificar y actualiza el porcentaje de avance del tratamiento.
- [ ] Todo el stack levanta con un único `docker compose up -d --build`.

---

## 9. Instrucciones de Ejecución para Claude Code

1. Lee este documento completo y propón un plan técnico dividido en 5 hitos incrementales antes de escribir código:
   - **Hito 1:** Inicialización del monorepo, `docker-compose.yml` (PostgreSQL + API + Web) y esquema Prisma + migración inicial.
   - **Hito 2:** Módulo de autenticación JWT y motor puro de generación de cronogramas (`ScheduleGeneratorService`) con pruebas unitarias exhaustivas (intervalos, horas fijas, cambios de día y mantenimiento de horario original tras snooze).
   - **Hito 3:** Endpoints de tratamientos y tomas + `NotificationsModule` con `web-push` y `@Cron` cada minuto.
   - **Hito 4:** Frontend Angular PWA (`@angular/service-worker`), flujo de suscripción push, vista "Hoy" y formulario dinámico de creación de tratamientos.
   - **Hito 5:** Configuración de Nginx para producción (`meditorio.osspro.site`), verificación PWA en Android y checklist de despliegue.
2. Mantén cobertura de pruebas unitarias en la lógica de cálculo de horarios y en el scheduler de notificaciones.
