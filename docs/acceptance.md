# Prueba de aceptación (Hito 5)

Los seis puntos de `PLAN.md` § Hito 5. Los marcados **en el teléfono** se hacen en Android con Chrome, con la PWA instalada desde https://meditorio.osspro.site. Anota el resultado y la fecha en cada uno.

Antes de empezar:

- **Teléfono:** Android con Chrome actualizado, sin ahorro de batería para Chrome (Ajustes → Apps → Chrome → Batería → Sin restricciones).
- **VPS:** una terminal abierta como **deploy** en `/opt/meditorio`, para leer los logs.

## 1. Tratamiento con 5 medicamentos mixtos: conteo y fin exactos

**Automatizado** en `apps/e2e/tests/acceptance.spec.ts` (`pnpm test:e2e`). Usa el inicio fijo 11 ene 2027, 07:00, en America/Mexico_City:

| Medicamento | Horario                   | Días | Tomas  |
| ----------- | ------------------------- | ---- | ------ |
| Amoxicilina | cada 8 h                  | 7    | 21     |
| Paracetamol | cada 12 h                 | 3    | 6      |
| Omeprazol   | 08:00 y 20:00             | 14   | 28     |
| Ibuprofeno  | cada 6 h                  | 5    | 20     |
| Loratadina  | 22:00                     | 10   | 10     |
| **Total**   | termina dom 24 ene, 20:00 |      | **85** |

La vista previa del asistente y lo que guarda la API (detalle «11 ene 2027 – 24 ene 2027» y lista «0 de 85 tomas») coinciden.

- [x] 2026-12-09: pasa en Chromium (Pixel 7, es-MX).
- [ ] **En el teléfono** (opcional): crea el mismo tratamiento y confirma «85 tomas en total · termina el dom 24 ene, 20:00». Después cancélalo.

## 2. PWA instalada, suscripción y push de prueba con la app cerrada

**En el teléfono:**

1. Abre el sitio en Chrome → menú ⋮ → **Instalar app**.
2. Abre Meditorio desde el ícono → Perfil → **Activar avisos en este teléfono** → Permitir.
3. Toca **Probar notificación** y espera el aviso.
4. Toca **Programar una toma de prueba en 2 minutos**, cierra la app (también desde Recientes) y bloquea el teléfono: el aviso debe llegar con la app cerrada. Esta misma prueba sirve para el punto 3.

- [x] 2026-12-09, v1.2.0 en producción: la app se instaló, los avisos se activaron (Permitir) y llegaron las dos pruebas, la inmediata y la toma en 2 minutos con la app cerrada.

## 3. Push en el minuto exacto de la toma (retraso real)

**En el teléfono:** Perfil → **Programar una toma de prueba en 2 minutos**, cierra la app y bloquea el teléfono. Anota la hora a la que vibra.

**En el VPS**, el retraso del servidor: desde la hora de la toma hasta que el servicio de push aceptó el aviso.

```bash
docker compose logs --since 10m api | grep 'Dose notification sent'
# … "first":true,"devices":1,"delayMs":412 …
```

El retraso total es la hora a la que vibró menos la hora programada. Si `delayMs` es bajo y el total es alto, el retraso lo pone Android (Doze o ahorro de batería), no el servidor.

| Intento | Programada | Vibró    | `delayMs` | Retraso total |
| ------- | ---------- | -------- | --------- | ------------- |
| 1       | 17:12      | 17:12:26 | 156       | 26 s          |
| 2       |            |          |           |               |
| 3       |            |          |           |               |

2026-12-09: en el intento 1 el servidor tardó 156 ms y Android 26 s, con el teléfono bloqueado. Los recordatorios de las 17:15 salieron con `delayMs` de 166 y 295. Dos primeros avisos de las 17:05 muestran `delayMs` 300 000 y `devices: 0`, pero no son retraso: esas tomas eran de las 17:00, se guardaron a las 17:04:38 y el teléfono se suscribió hasta las 17:07:23.

Con el teléfono bloqueado, Android a veces muestra el aviso hasta que se desbloquea. Es Doze, del sistema operativo, y se acepta.

## 4. Posponer 10 min: vuelve a avisar y las siguientes tomas no cambian

**En el teléfono**, con un tratamiento de varias tomas, por ejemplo cada 8 h durante 2 días:

1. Cuando llegue el aviso, toca **Posponer 10 min** en la notificación. Debe volver a avisar a los 10 minutos.
2. Repite desde la app: en Hoy, **+10 min**.
3. En el detalle del tratamiento, las tomas siguientes conservan su hora original.

- [x] Desde la notificación, 2026-12-09: pospuesta a las 17:17 desde el aviso; volvió a avisar a las 17:27.
- [x] Desde la app, 2026-12-09: **+10 min** en Hoy; volvió a avisar a los 10 minutos.

## 5. Tomada u Omitir: no vuelve a avisar y el progreso se actualiza

**En el teléfono:**

1. Toca **Tomada** en un aviso. No llegan recordatorios a los 10, 20 ni 30 minutos, y en Tratamientos sube «N de M tomas».
2. En otra toma, toca **Omitir** en Hoy: tampoco vuelve a avisar.

- [x] Tomada, 2026-12-09: en el aviso de las 17:27; no volvió a avisar.
- [x] Omitir, 2026-12-09: desde Hoy, en el aviso que volvió; no volvió a avisar.

## 6. `docker compose up -d --build` levanta todo

- [x] 2026-12-09, en la computadora de desarrollo:
  - partió de un volumen vacío (`docker compose down -v`);
  - construyó las dos imágenes en unos 9 minutos;
  - `db`, `api` y `web` quedaron `healthy` y `migrate` terminó bien;
  - la PWA respondió en http://localhost:8064.

## Otras comprobaciones del Hito 5 (2026-12-09, build de Docker)

- **Actualización del service worker:**
  - con la v1 controlando la página, se desplegó una v2;
  - al volver la app a primer plano apareció «Hay una versión nueva de Meditorio»;
  - **Actualizar** cargó la v2;
  - la app nunca recarga sola.
  - Los teléfonos que tengan una versión anterior a esta reciben esta actualización sin el aviso, la próxima vez que abran la app.
- **Instalable:** Chrome no reporta errores de instalación ni de manifiesto (`Page.getInstallabilityErrors`). Lighthouse 13 ya no tiene la categoría PWA.
- **Lighthouse 13.7, móvil, `/login`** (la única pantalla sin sesión):

  | Categoría        | Producción (PageSpeed, 2026-12-09) | Local (Docker) |
  | ---------------- | ---------------------------------- | -------------- |
  | Rendimiento      | **99**                             | 71–73          |
  | Accesibilidad    | **100**                            | 100            |
  | Buenas prácticas | **96**                             | 96             |
  | SEO              | 66 (a propósito)                   | —              |
  - **Producción** (PageSpeed Insights, Moto G Power emulado, 4G lenta): FCP 0.9 s, LCP 2.0 s, TBT 0 ms, CLS 0 y Speed Index 1.3 s. Lo único que sugiere con ahorro es HTTP/2: el virtual host del VPS sirve HTTP/1.1 (unos 300 ms estimados). Es opcional y está fuera del repositorio (`http2 on;` en el `server` de nginx del VPS).
  - **Local:** el TBT salió en 1.7–2.5 s porque Lighthouse advirtió que el CPU de la computadora de prueba es más lento de lo que espera (índice 318–450) y encima aplica 4× de lentitud. La medición que cuenta es la de producción.
  - Buenas prácticas: solo marca el 401 de `/api/auth/refresh` en la consola cuando no hay sesión, que es lo esperado.
  - SEO: sale bajo a propósito, por el `noindex`, el `X-Robots-Tag` y el `robots.txt` que bloquea todo, porque son datos de salud.
