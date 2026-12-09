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

**(con tu usuario administrador, no como deploy)**: `deploy` no tiene `sudo` a propósito; si estás en su sesión, sal con `exit`.

```bash
sudo install -d -o deploy -g deploy -m 750 /opt/meditorio
sudo install -d -o deploy -g deploy -m 700 /var/backups/meditorio
```

## 3. Los secretos del VPS

1. **(en tu computadora)**, dentro del repositorio, genera el par VAPID de Web Push. Se genera **una sola vez**: si cambia, todos los teléfonos pierden su suscripción.

   ```bash
   pnpm vapid:generate
   ```

   Imprime `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` y, de paso, un `ACTION_TOKEN_SECRET` (puedes usarlo o dejar el que genera `openssl` abajo).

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

1. **La llave SSH (en tu computadora).** Meditorio usa su propia llave, aparte de la de DepAdmin, para poder revocarla sin tocar la otra. Genérala sin contraseña, porque GitHub Actions no puede teclearla:

   ```bash
   ssh-keygen -t ed25519 -N "" -C "github-actions-meditorio" -f ~/.ssh/meditorio_deploy
   scp ~/.ssh/meditorio_deploy.pub TU_USUARIO@TU_IP:/tmp/
   ```

   `TU_USUARIO` es tu usuario administrador del VPS, no `deploy`.

2. **Autoriza la llave (en el VPS, con tu usuario administrador).** Se agrega al final de las llaves de `deploy`, sin borrar la de DepAdmin:

   ```bash
   sudo -iu deploy sh -c 'cat >> ~/.ssh/authorized_keys' < /tmp/meditorio_deploy.pub
   rm /tmp/meditorio_deploy.pub
   ```

   **(en tu computadora)** compruébala; debe imprimir `ok` sin pedir contraseña:

   ```bash
   ssh -i ~/.ssh/meditorio_deploy -o IdentitiesOnly=yes deploy@TU_IP 'echo ok'
   ```

3. **Los secrets (en tu computadora, dentro del repositorio).** Con `gh` los valores pasan directo, sin copiar y pegar:

   ```bash
   gh secret set DEPLOY_HOST --body TU_IP
   gh secret set DEPLOY_USER --body deploy
   gh secret set DEPLOY_SSH_KEY < ~/.ssh/meditorio_deploy
   ssh-keyscan -t ed25519 TU_IP | gh secret set DEPLOY_KNOWN_HOSTS
   ```

   | Secret               | Qué es                                                                                     |
   | -------------------- | ------------------------------------------------------------------------------------------ |
   | `DEPLOY_HOST`        | La IP del VPS                                                                              |
   | `DEPLOY_USER`        | `deploy`                                                                                   |
   | `DEPLOY_SSH_KEY`     | La llave **privada** completa, con sus líneas `BEGIN` y `END`                              |
   | `DEPLOY_KNOWN_HOSTS` | La huella pública del VPS: así Actions sabe que habla con tu servidor y no con un impostor |

   Si tu SSH no usa el puerto 22, usa `ssh-keyscan -p PUERTO ...` y crea la variable `DEPLOY_PORT` (punto 4).

   Para asegurarte de que la huella es la del VPS, compara estas dos salidas; deben coincidir:

   ```bash
   ssh-keyscan -t ed25519 TU_IP 2>/dev/null | ssh-keygen -lf -          # en tu computadora
   sudo ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub                # en el VPS
   ```

   **No necesitas guardar la llave privada:** GitHub ya la tiene y no deja leerla. Bórrala de tu computadora con `rm ~/.ssh/meditorio_deploy` (conserva el `.pub` para reconocer su línea en `authorized_keys`). Si algún día hace falta otra, repite los puntos 1 a 3 y quita la línea vieja de `~deploy/.ssh/authorized_keys`. La huella del VPS es pública y siempre se vuelve a sacar con `ssh-keyscan`.

4. **La variable** (no secret) con la dirección pública: `gh variable set APP_URL --body https://meditorio.osspro.site`. Agrega `DEPLOY_PORT` de la misma forma solo si tu SSH no usa el puerto 22.

5. En **Settings → Environments**, crea el entorno `production`. Puede quedar sin reglas.

6. Lleva el trabajo a `main` (PR a `develop`, luego PR de `develop` a `main`). Cuando CI pasa en `main`, el workflow **Deploy** corre solo. También se puede lanzar a mano en **Actions → Deploy → Run workflow**.

7. **Las imágenes nacen privadas en GHCR**, así que el primer despliegue puede fallar en `docker compose pull` con `denied`. Hazlas públicas: en tu perfil de GitHub, **Packages → meditorio-api → Package settings → Change visibility → Public**, y lo mismo con `meditorio-web`. El código ya es público y las imágenes no llevan datos ni secretos. Después pulsa **Re-run failed jobs**.

## 6. Comprobar

**(en tu computadora)**

```bash
curl -s https://meditorio.osspro.site/api/health          # "status":"ok" y la versión, p. ej. "1.0.0"
curl -s https://meditorio.osspro.site/api/health/ready    # lo mismo, solo si la base responde (si no, 503)
curl -sI https://meditorio.osspro.site | grep -iE 'strict-transport|content-security|cache-control'
```

### Los avisos en el teléfono

Desde la versión con el Hito 3, la API **no arranca** si `VAPID_PUBLIC_KEY` o `VAPID_PRIVATE_KEY` no son un par válido (por ejemplo, si quedaron `PEGA_LA_PUBLICA`). `deploy.sh` vuelve entonces a la versión anterior. Antes de desplegarla, comprueba el `.env` del VPS:

```bash
sudo -iu deploy grep -E '^(VAPID_|ACTION_TOKEN_SECRET)' /opt/meditorio/.env | cut -c1-30
```

Deben salir las cuatro variables con valores reales. Si falta alguna o tiene el texto de ejemplo, genera el par con `pnpm vapid:generate` en tu computadora y pégalo con `sudo -iu deploy nano /opt/meditorio/.env`.

Después del despliegue, en el teléfono Android con Chrome:

1. Abre `https://meditorio.osspro.site` y crea una cuenta.
2. Menú de Chrome → **Instalar app**. Abre Meditorio desde el ícono.
3. **Perfil** → **Activar avisos en este teléfono** → permite las notificaciones. En **Detalles técnicos** anota el número de **Botones máximos**.
4. **Probar notificación**: debe llegar de inmediato.
5. **Programar una toma de prueba en 2 minutos** y cierra la app por completo (también desde las apps recientes). El aviso debe llegar a esa hora, con la app cerrada.
6. Toca **Posponer 10 min**: el aviso debe volver 10 minutos después. En ese, toca **Tomada**: ya no debe volver a avisar, y en **Hoy** la toma aparece como tomada.
7. Con la app abierta, espera el aviso de otra toma: además de la notificación, la app muestra la alerta con vibración y tono.

## 7. Respaldos

`deploy.sh` saca un respaldo antes de cada despliegue. Sin `RESTIC_PASSWORD` en el `.env` es un `pg_dump` sin cifrar en `/var/backups/meditorio`, y avisa.

El aviso de privacidad promete una copia **cifrada cada noche**, conservada hasta un año (14 diarias, 8 semanales y 12 mensuales), en el VPS y en Backblaze B2. Estos pasos la dejan funcionando. Usan la cuenta, el bucket y la llave de B2 de DepAdmin (su guía, §9.1), en otra carpeta y con otra contraseña de `restic`.

### 7.1 Los secretos (como deploy)

Copia las llaves de B2 del `.env` de DepAdmin sin mostrarlas, y crea una contraseña de `restic` al azar:

```bash
cd /opt/meditorio
sed -i -E '/^(RESTIC_PASSWORD|RESTIC_REMOTE_REPOSITORY|B2_KEY_ID|B2_APPLICATION_KEY)=$/d' .env
grep -E '^(B2_KEY_ID|B2_APPLICATION_KEY)=.' /opt/depadmin/.env >> .env
echo "RESTIC_REMOTE_REPOSITORY=$(sed -n 's/^RESTIC_REMOTE_REPOSITORY=//p' /opt/depadmin/.env | tail -n 1 | sed 's#/[^/]*$#/meditorio#')" >> .env
echo "RESTIC_PASSWORD=$(openssl rand -base64 32)" >> .env
grep -E '^(RESTIC_PASSWORD|RESTIC_REMOTE_REPOSITORY|B2_KEY_ID|B2_APPLICATION_KEY)=' .env | cut -d= -f1 | sort | uniq -c
grep '^RESTIC_REMOTE_REPOSITORY=' .env     # debe terminar en /meditorio
```

- El penúltimo comando debe listar las cuatro variables, **una vez cada una**.
- **Copia `RESTIC_PASSWORD` (`grep '^RESTIC_PASSWORD=' .env`) a tu gestor de contraseñas.** Si el VPS se pierde, sin ella nadie puede abrir los respaldos de B2.
- `HEALTHCHECKS_PING_URL` es opcional. Si la usas, que sea la de **otro proyecto** de healthchecks.io: con la de DepAdmin, los dos respaldos avisarían a la misma revisión `backup`.

### 7.2 Crear los repositorios y probar (como deploy)

```bash
cd /opt/meditorio
./backup.sh init     # crea el repositorio del VPS y el de B2; si falla, corrige el .env y se repite
./backup.sh          # el respaldo de cada noche, ahora a mano
./backup.sh list     # debe mostrar una copia en el VPS y otra en B2
```

### 7.3 Cada noche (como deploy)

Con `crontab -e`, agrega esta línea debajo de la de DepAdmin. Corre a las 3:45, un cuarto de hora después de DepAdmin, para que no coincidan:

```
45 3 * * * /opt/meditorio/backup.sh >> /var/backups/meditorio/backup.log 2>&1
```

Para comprobar que el nocturno corre: `crontab -l` como **deploy** debe mostrar esa línea, y `tail /var/backups/meditorio/backup.log` una entrada de cada noche. Los `.dump` sin cifrar de antes se borran solos a las dos semanas. Cómo restaurar: [README → «Restaurar un respaldo»](../README.md#restaurar-un-respaldo).

---

## El día a día

Como **deploy**, dentro de `/opt/meditorio`:

| Para                         | Haz                                                                                                                   |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Publicar una versión         | Llévala a `main`. `deploy.sh` respalda, migra y, si la versión nueva no arranca sana, regresa sola a la anterior.     |
| Ver si todo está bien        | `docker compose ps`                                                                                                   |
| Ver los logs                 | `docker compose logs -f api` (o `web`, `db`, `migrate`)                                                               |
| Volver a la versión anterior | `./deploy.sh 1.0.2`, con una versión de **Releases**. Si la nueva agregó una migración, restaura también el respaldo. |
| Restaurar un respaldo        | [README → «Restaurar un respaldo»](../README.md#restaurar-un-respaldo)                                                |
| Rotar las llaves VAPID       | [README → «Rotar las llaves VAPID»](../README.md#rotar-las-llaves-vapid)                                              |
| Cerrar todas las sesiones    | Cambia `JWT_SECRET` en `.env` y corre `docker compose up -d`                                                          |

## Si algo falla

| Síntoma                                 | Causa probable y solución                                                                            |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Certbot falla al validar                | El DNS no apunta al VPS, hay un `AAAA` que no responde o el puerto 80 está cerrado                   |
| **502 Bad Gateway**                     | Los contenedores no están arriba (`docker compose ps`), o `WEB_PORT` no coincide con el `proxy_pass` |
| Deploy: `Permission denied (publickey)` | `DEPLOY_SSH_KEY` o `DEPLOY_USER` están mal                                                           |
| Deploy: `Host key verification failed`  | `DEPLOY_KNOWN_HOSTS` no corresponde al VPS                                                           |
| Deploy: `denied` al bajar las imágenes  | Los paquetes de GHCR son privados (paso 5.7)                                                         |
| Deploy: `migrate` falla                 | `docker compose logs migrate`. `deploy.sh` ya regresó a la versión anterior                          |
| «Demasiados intentos» para todos        | El virtual host no envía `X-Forwarded-For`, y la API cuenta a todos como una sola IP                 |
