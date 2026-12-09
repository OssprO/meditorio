import { expect, test } from '@playwright/test';
import { register, uniqueEmail } from './support';

// PLAN.md Hito 4: registro → crear tratamiento mixto → ver Hoy → tomar / posponer.
test('a mixed treatment, from the wizard to taking and snoozing its doses', async ({ page }) => {
  await register(page, 'Ana', uniqueEmail('ana'));
  await expect(page.getByText('No tienes tomas hoy.')).toBeVisible();

  await page.getByRole('link', { name: 'Nuevo tratamiento' }).click();
  await page.getByLabel('Diagnóstico o motivo').fill('Infección respiratoria');
  // «Inicio» defaults to now, so the interval medications are due right away.
  await page.getByRole('button', { name: 'Siguiente' }).click();

  const first = page.getByRole('group', { name: 'Medicamento 1' });
  await first.getByLabel('Nombre').fill('Amoxicilina');
  await first.getByLabel('Dosis').fill('500 mg');
  await first.getByLabel('Cada cuántas horas').fill('8');
  await first.getByLabel('Durante cuántos días').fill('7');
  await expect(first.getByText('21 tomas')).toBeVisible();

  await page.getByRole('button', { name: '+ Agregar medicamento' }).click();
  const second = page.getByRole('group', { name: 'Medicamento 2' });
  await second.getByLabel('Nombre').fill('Paracetamol');
  await second.getByLabel('Dosis').fill('1 tableta');
  await second.getByRole('button', { name: '12 h' }).click();
  await second.getByLabel('Durante cuántos días').fill('3');

  await page.getByRole('button', { name: '+ Agregar medicamento' }).click();
  const third = page.getByRole('group', { name: 'Medicamento 3' });
  await third.getByLabel('Nombre').fill('Omeprazol');
  await third.getByLabel('Dosis').fill('20 mg');
  await third.getByRole('radio', { name: 'Horas específicas' }).click();
  await third.getByLabel('Hora a agregar').fill('08:00');
  await third.getByRole('button', { name: 'Agregar', exact: true }).click();
  await third.getByLabel('Hora a agregar').fill('20:00');
  await third.getByRole('button', { name: 'Agregar', exact: true }).click();
  await third.getByLabel('Durante cuántos días').fill('14');

  // 21 + 6 + 28, computed in the browser by the same engine the API uses.
  await expect(page.getByText('55 tomas en total')).toBeVisible();
  await page.getByRole('button', { name: 'Crear' }).click();

  await expect(page.getByRole('heading', { name: 'Infección respiratoria' })).toBeVisible();
  await expect(page.getByText('Cada 8 h · 7 días')).toBeVisible();
  await expect(page.getByText('08:00, 20:00 · 14 días')).toBeVisible();

  await page.getByRole('link', { name: 'Hoy' }).click();
  const now = page.getByRole('region', { name: 'Ahora' });
  const amoxicillin = now.getByRole('article', { name: /Amoxicilina/ });
  const paracetamol = now.getByRole('article', { name: /Paracetamol/ });
  await expect(amoxicillin).toBeVisible();
  await expect(paracetamol).toBeVisible();

  await amoxicillin.getByRole('button', { name: 'Tomada' }).click();
  await expect(amoxicillin).toBeHidden();
  const day = page.getByRole('region', { name: 'Tu día' });
  await expect(day.getByRole('listitem').filter({ hasText: 'Amoxicilina' }).first()).toContainText(
    'Tomada',
  );

  await paracetamol.getByRole('button', { name: '+10 min' }).click();
  await expect(paracetamol).toBeHidden();
  const later = page.getByRole('region', { name: 'Más tarde' });
  await expect(later.getByRole('article', { name: /Paracetamol/ })).toContainText('pospuesta');

  // What the server kept, not only what the page shows.
  await page.reload();
  await expect(page.getByRole('region', { name: 'Ahora' }).getByText('Amoxicilina')).toBeHidden();
  await expect(
    page.getByRole('region', { name: 'Más tarde' }).getByRole('article', { name: /Paracetamol/ }),
  ).toBeVisible();

  await page.getByRole('link', { name: 'Tratamientos' }).click();
  await expect(page.getByText('1 de 55 tomas')).toBeVisible();
});

test('editing changes the schedule from now on; cancelled, it can still be deleted', async ({
  page,
}) => {
  await register(page, 'Bea', uniqueEmail('bea'));
  await page.goto('/treatments/new');
  await page.getByLabel('Diagnóstico o motivo').fill('Gastritis');
  await page.getByRole('button', { name: 'Siguiente' }).click();
  const first = page.getByRole('group', { name: 'Medicamento 1' });
  await first.getByLabel('Nombre').fill('Omeprazol');
  await first.getByLabel('Dosis').fill('20 mg');
  await first.getByRole('button', { name: '24 h' }).click();
  await first.getByLabel('Durante cuántos días').fill('10');
  await page.getByRole('button', { name: 'Crear' }).click();
  await expect(page.getByText('Cada 24 h · 10 días')).toBeVisible();

  await page.getByRole('link', { name: 'Editar tratamiento' }).click();
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await page
    .getByRole('group', { name: 'Medicamento 1' })
    .getByRole('button', { name: '12 h' })
    .click();
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(page.getByText('Cada 12 h · 10 días')).toBeVisible();

  await page.getByRole('button', { name: 'Cancelar tratamiento' }).click();
  await page.getByRole('button', { name: 'Sí, cancelar' }).click();
  await expect(page.getByText('Cancelado', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Editar tratamiento' })).toBeHidden();

  await page.getByRole('button', { name: 'Borrar tratamiento' }).click();
  await page.getByRole('button', { name: 'Sí, borrar' }).click();
  await expect(page.getByText('Tratamiento borrado.')).toBeVisible();
  await expect(page).toHaveURL(/\/treatments$/);
  await expect(page.getByText('Gastritis')).toBeHidden();
});
