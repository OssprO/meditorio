import { expect, test } from '@playwright/test';
import { register, uniqueEmail } from './support';

// PLAN.md Hito 5, acceptance 1: five mixed medications give the exact dose count and endAt.
// A fixed start (Mexico City has no DST), so the numbers are known: 21 + 6 + 28 + 20 + 10.
test('five mixed medications: exact dose count and end', async ({ page }) => {
  await register(page, 'Elena', uniqueEmail('elena'));
  await page.goto('/treatments/new');
  await page.getByLabel('Diagnóstico o motivo').fill('Neumonía');
  await page.getByLabel('Inicio').fill('2027-01-11T07:00');
  await page.getByRole('button', { name: 'Siguiente' }).click();

  const medications = [
    { name: 'Amoxicilina', every: '8', days: '7', count: '21 tomas' },
    { name: 'Paracetamol', every: '12', days: '3', count: '6 tomas' },
    { name: 'Omeprazol', times: ['08:00', '20:00'], days: '14', count: '28 tomas' },
    { name: 'Ibuprofeno', every: '6', days: '5', count: '20 tomas' },
    { name: 'Loratadina', times: ['22:00'], days: '10', count: '10 tomas' },
  ];
  for (const [index, medication] of medications.entries()) {
    if (index > 0) await page.getByRole('button', { name: '+ Agregar medicamento' }).click();
    const group = page.getByRole('group', { name: `Medicamento ${index + 1}` });
    await group.getByLabel('Nombre').fill(medication.name);
    await group.getByLabel('Dosis').fill('1 tableta');
    if (medication.times) {
      await group.getByRole('radio', { name: 'Horas específicas' }).click();
      for (const time of medication.times) {
        await group.getByLabel('Hora a agregar').fill(time);
        await group.getByRole('button', { name: 'Agregar', exact: true }).click();
      }
    } else {
      await group.getByLabel('Cada cuántas horas').fill(medication.every);
    }
    await group.getByLabel('Durante cuántos días').fill(medication.days);
    await expect(group.getByText(medication.count)).toBeVisible();
  }

  // The preview (the engine in the browser) and then what the API stored.
  await expect(page.getByText('85 tomas en total')).toBeVisible();
  await expect(page.getByText(/termina el\s+dom 24 ene, 20:00/)).toBeVisible();
  await page.getByRole('button', { name: 'Crear' }).click();

  await expect(page.getByRole('heading', { name: 'Neumonía' })).toBeVisible();
  await expect(page.getByText('11 ene 2027 – 24 ene 2027')).toBeVisible();
  await page.getByRole('link', { name: 'Tratamientos', exact: true }).click();
  await expect(page.getByText('0 de 85 tomas')).toBeVisible();
});
