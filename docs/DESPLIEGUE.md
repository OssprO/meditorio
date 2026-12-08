# Despliegue en el VPS

Esta guía publica Meditorio en **https://meditorio.osspro.site**, en el mismo VPS que DepAdmin y con el mismo método ([ADR-0002](adr/0002-despliegue.md)). Como el VPS ya tiene nginx, Docker, certbot y el usuario `deploy`, aquí solo se agrega lo propio de Meditorio. Se sigue una sola vez, en orden.

```
Navegador ──HTTPS──▶ nginx del VPS (Let's Encrypt; un virtual host por subdominio)
                        │  127.0.0.1:8064
                        ▼
                     contenedor web (nginx: la PWA y sus cabeceras) ──/api──▶ contenedor api (NestJS + cron de avisos)
                                                                                   │
                                                                                   ▼
                                                                          contenedor db (Postgres 18)
```

- **Cada versión nueva se publica sola.** Cuando un cambio llega a `main` y pasa CI, GitHub Actions calcula su versión (`1.0.3`, [ADR-0003](adr/0003-versiones.md)), construye las imágenes, las sube a GHCR, las despliega por SSH con `deploy.sh` y anota la versión en **GitHub Releases**.
- **Ramas:** se trabaja en `feat/...` → PR a `develop` → PR de `develop` a `main` (esto último despliega).
- **Separado de DepAdmin:** proyecto de compose `meditorio`, carpeta `/opt/meditorio`, respaldos en `/var/backups/meditorio`, puerto `8064` e imágenes `ghcr.io/osspro/meditorio-*`. `deploy.sh` solo borra imágenes con la etiqueta de este repositorio.

**Convenciones:** `TU_IP` es la IPv4 del VPS. Los comandos con `sudo` se corren con tu usuario de siempre; los que dicen **(como deploy)**, con `sudo -iu deploy`; los que dicen **(en tu computadora)**, en tu máquina.

---

## 1. Comprobar el DNS y el puerto

**(en tu computadora)**

```bash
dig +short meditorio.osspro.site        # debe imprimir TU_IP
dig +short AAAA meditorio.osspro.site   # vacío, o una IPv6 que sí responda (si no, certbot falla)
```

**En el VPS:**

```bash
ss -ltnp | grep -E ':8064\b' || echo "el puerto 8064 está libre"
docker compose version                  # v2 o posterior
```

Si el 8064 está ocupado, elige otro y úsalo en `WEB_PORT` (paso 3) y en el `proxy_pass` del virtual host (paso 4).

## 2. Las carpetas

```bash
sudo install -d -o deploy -g deploy -m 750 /opt/meditorio
sudo install -d -o deploy -g deploy -m 700 /var/backups/meditorio
```

## 3. Los secretos del VPS

1. **(en tu computadora)**, dentro del repositorio, genera el par VAPID de Web Push. Se genera **una sola vez**: si cambia, todos los teléfonos pierden su suscripción.

   ```bash
   pnpm vapid:generate
   ```

2. **(como deploy)** Crea el `.env`. Las claves salen al azar; pega el par VAPID donde se indica:

   ```bash
   cd /opt/meditorio
   cat > .env <<EOF
   MEDITORIO_IMAGE=ghcr.io/osspro/meditorio
   MEDITORIO_TAG=latest
   WEB_PORT=8064
   POSTGRES_PASSWORD=$(openssl rand -hex 32)
   JWT_SECRET=$(openssl rand -hex 32)
   ACTION_TOKEN_SECRET=$(openssl rand -hex 32)
   VAPID_PUBLIC_KEY=PEGA_LA_PUBLICA
   VAPID_PRIVATE_KEY=PEGA_LA_PRIVADA
   VAPID_SUBJECT=mailto:admin@osspro.site
   BACKUP_DIR=/var/backups/meditorio
   EOF
   chmod 600 .env
   exit
   ```

- `POSTGRES_PASSWORD` se usa solo la primera vez, cuando se crea la base.
- Respalda este `.env` en tu gestor de contraseñas. La lista completa de variables está en [`infra/env.production.example`](../infra/env.production.example).

## 4. El virtual host y el HTTPS

1. Crea el virtual host a partir de [`infra/nginx/meditorio.osspro.site.conf`](../infra/nginx/meditorio.osspro.site.conf). **(en tu computadora)**, desde el repositorio:

   ```bash
   scp infra/nginx/meditorio.osspro.site.conf TU_USUARIO@TU_IP:/tmp/
   ```

   En el VPS:

   ```bash
   sudo mv /tmp/meditorio.osspro.site.conf /etc/nginx/sites-available/meditorio.osspro.site
   sudo ln -s /etc/nginx/sites-available/meditorio.osspro.site /etc/nginx/sites-enabled/
   sudo nginx -t                    # «syntax is ok» y «test is successful»
   sudo systemctl reload nginx
   ```

   El archivo define un `log_format` propio que no guarda la query string: los botones de las notificaciones llevan un token firmado en `?t=` que no debe quedar en ningún log.

2. Saca el certificado. Certbot agrega solo el bloque HTTPS y la redirección:

   ```bash
   sudo certbot --nginx -d meditorio.osspro.site
   ```

3. Abre https://meditorio.osspro.site: debe salir el candado y un **502 Bad Gateway**, porque la app todavía no corre.

## 5. GitHub y el primer despliegue

1. **La llave SSH.** Es el mismo usuario `deploy` que usa DepAdmin, así que puedes reutilizar su llave y su huella. Si prefieres una propia, sigue el paso 3 de la guía de DepAdmin con el nombre `meditorio_deploy`.

2. En GitHub, en **OssprO/meditorio → Settings → Secrets and variables → Actions**, crea estos **secrets**:

   | Nombre               | Valor                                                                    |
   | -------------------- | ------------------------------------------------------------------------ |
   | `DEPLOY_HOST`        | `TU_IP`                                                                  |
   | `DEPLOY_USER`        | `deploy`                                                                 |
   | `DEPLOY_SSH_KEY`     | La llave privada completa, con sus líneas `BEGIN` y `END`                |
   | `DEPLOY_KNOWN_HOSTS` | La línea de `ssh-keyscan -t ed25519 TU_IP` (la misma que tiene DepAdmin) |

3. En la pestaña **Variables**, crea `APP_URL` = `https://meditorio.osspro.site`. Agrega `DEPLOY_PORT` solo si tu SSH no usa el puerto 22.

4. En **Settings → Environments**, crea el entorno `production`. Puede quedar sin reglas.

5. Lleva el trabajo a `main` (PR a `develop`, luego PR de `develop` a `main`). Cuando CI pasa en `main`, el workflow **Deploy** corre solo. También se puede lanzar a mano en **Actions → Deploy → Run workflow**.

6. **Las imágenes nacen privadas en GHCR**, así que el primer despliegue puede fallar en `docker compose pull` con `denied`. Hazlas públicas: en tu perfil de GitHub, **Packages → meditorio-api → Package settings → Change visibility → Public**, y lo mismo con `meditorio-web`. El código ya es público y las imágenes no llevan datos ni secretos. Después pulsa **Re-run failed jobs**.

## 6. Comprobar

**(en tu computadora)**

```bash
curl -s https://meditorio.osspro.site/api/health          # "status":"ok" y la versión, p. ej. "1.0.0"
curl -s https://meditorio.osspro.site/api/health/ready    # lo mismo, solo si la base responde (si no, 503)
curl -sI https://meditorio.osspro.site | grep -iE 'strict-transport|content-security|cache-control'
```

## 7. Respaldos

`deploy.sh` saca un respaldo antes de cada despliegue. Sin `RESTIC_PASSWORD` en el `.env` es un `pg_dump` sin cifrar en `/var/backups/meditorio`, y avisa.

Para el respaldo nocturno cifrado hacia Backblaze B2 se sigue el mismo procedimiento que en DepAdmin (su guía, §9), con estos cambios:

- otro bucket o prefijo en `RESTIC_REMOTE_REPOSITORY`;
- otra contraseña de restic;
- un cron en `/opt/meditorio`:

  ```bash
  30 3 * * * /opt/meditorio/backup.sh >> /var/backups/meditorio/backup.log 2>&1
  ```

  Usa otro minuto si el de DepAdmin corre a la misma hora.

---

## El día a día

Como **deploy**, dentro de `/opt/meditorio`:

| Para                         | Haz                                                                                                                   |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Publicar una versión         | Llévala a `main`. `deploy.sh` respalda, migra y, si la versión nueva no arranca sana, regresa sola a la anterior.     |
| Ver si todo está bien        | `docker compose ps`                                                                                                   |
| Ver los logs                 | `docker compose logs -f api` (o `web`, `db`, `migrate`)                                                               |
| Volver a la versión anterior | `./deploy.sh 1.0.2`, con una versión de **Releases**. Si la nueva agregó una migración, restaura también el respaldo. |
| Cerrar todas las sesiones    | Cambia `JWT_SECRET` en `.env` y corre `docker compose up -d`                                                          |

## Si algo falla

| Síntoma                                 | Causa probable y solución                                                                            |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Certbot falla al validar                | El DNS no apunta al VPS, hay un `AAAA` que no responde o el puerto 80 está cerrado                   |
| **502 Bad Gateway**                     | Los contenedores no están arriba (`docker compose ps`), o `WEB_PORT` no coincide con el `proxy_pass` |
| Deploy: `Permission denied (publickey)` | `DEPLOY_SSH_KEY` o `DEPLOY_USER` están mal                                                           |
| Deploy: `Host key verification failed`  | `DEPLOY_KNOWN_HOSTS` no corresponde al VPS                                                           |
| Deploy: `denied` al bajar las imágenes  | Los paquetes de GHCR son privados (paso 5.6)                                                         |
| Deploy: `migrate` falla                 | `docker compose logs migrate`. `deploy.sh` ya regresó a la versión anterior                          |
| «Demasiados intentos» para todos        | El virtual host no envía `X-Forwarded-For`, y la API cuenta a todos como una sola IP                 |
