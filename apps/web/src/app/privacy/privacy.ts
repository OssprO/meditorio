import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Session } from '../core/auth/session';

/**
 * What Meditorio keeps and for how long, in plain words. Open to everyone: it is linked from
 * «Crear cuenta». The backup retention and where the copies go must match infra/backup.sh.
 */
@Component({
  selector: 'app-privacy',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="mx-auto max-w-md space-y-6 p-6 pb-16 text-slate-800">
      <a
        class="inline-flex min-h-12 items-center font-semibold text-brand-800 underline"
        [routerLink]="session.signedIn() ? '/profile' : '/register'"
      >
        ← Volver
      </a>
      <h1 class="text-3xl font-bold text-brand-900">Aviso de privacidad</h1>
      <p>
        Meditorio te recuerda las tomas de tus tratamientos. Es un recordatorio: no sustituye las
        indicaciones de tu médico.
      </p>

      <section class="space-y-2">
        <h2 class="text-xl font-semibold">Qué guardamos</h2>
        <ul class="list-disc space-y-1 pl-5">
          <li>Tu correo, tu nombre y tu zona horaria.</li>
          <li>
            Tu contraseña, nunca tal cual: solo una huella cifrada (Argon2) que no se revierte.
          </li>
          <li>
            Tus tratamientos: diagnóstico, notas, medicamentos, horarios y lo que registras en cada
            toma.
          </li>
          <li>
            Los teléfonos donde activas avisos: la dirección que da tu navegador para enviarlos y el
            tipo de navegador.
          </li>
        </ul>
      </section>

      <section class="space-y-2">
        <h2 class="text-xl font-semibold">Para qué</h2>
        <p>
          Solo para mostrarte tus tratamientos y avisarte a tiempo. No hay publicidad ni analítica,
          y tus datos no se venden ni se comparten.
        </p>
      </section>

      <section class="space-y-2">
        <h2 class="text-xl font-semibold">Dónde están</h2>
        <p>
          En un servidor propio, con conexión cifrada (HTTPS). Cada aviso pasa por el servicio de
          notificaciones de tu navegador (en Chrome, el de Google) cifrado de punta a punta: ese
          servicio lo entrega, pero no puede leerlo.
        </p>
        <p>
          El servidor guarda registros técnicos de acceso (dirección IP, navegador y la página
          pedida, nunca el contenido de tus tratamientos), que se borran solos al rotarse.
        </p>
      </section>

      <section class="space-y-2">
        <h2 class="text-xl font-semibold">Respaldos</h2>
        <p>
          Para no perder tus datos si algo falla, cada noche se guarda una copia cifrada de la base
          de datos en el servidor y otra en Backblaze B2, un servicio de almacenamiento externo que
          solo recibe la copia cifrada y no puede leerla. Las copias se conservan hasta un año y
          después se borran.
        </p>
      </section>

      <section class="space-y-2">
        <h2 class="text-xl font-semibold">Borrar tus datos</h2>
        <p>
          Un tratamiento suelto se borra desde su detalle, con <strong>Borrar tratamiento</strong>.
          Toda la cuenta, en <strong>Perfil → Borrar mi cuenta</strong>. Se borran al momento tu
          cuenta, tus tratamientos, tus tomas y tus dispositivos. Las copias de respaldo que ya
          existían los conservan hasta que caducan (como máximo un año); no se usan para nada más
          que recuperar el servicio.
        </p>
      </section>

      <section class="space-y-2">
        <h2 class="text-xl font-semibold">Contacto</h2>
        <p>
          Si tienes dudas sobre tus datos o quieres pedir algo sobre ellos, escribe a
          <a class="font-semibold text-brand-800 underline" href="mailto:osspro@live.com.mx"
            >osspro&#64;live.com.mx</a
          >.
        </p>
      </section>
    </main>
  `,
})
export class Privacy {
  protected readonly session = inject(Session);
}
