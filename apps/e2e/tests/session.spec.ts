import { expect, test } from '@playwright/test';
import { register, signIn, uniqueEmail } from './support';

test('the session survives a reload and a protected page asks to sign in first', async ({
  page,
  browser,
}) => {
  const email = uniqueEmail('carla');
  await register(page, 'Carla', email);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Hoy' })).toBeVisible();

  // Another browser has no refresh cookie: the guard sends it to the login, then back.
  const other = await browser.newPage();
  await other.goto('/treatments');
  await expect(other).toHaveURL(/\/login\?next=%2Ftreatments$/);
  await signIn(other, email);
  await expect(other).toHaveURL(/\/treatments$/);
  await other.close();

  await page.getByRole('link', { name: 'Perfil' }).click();
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto('/today');
  await expect(page).toHaveURL(/\/login\?next=%2Ftoday$/, { timeout: 15_000 });
});

test('a wrong password says so in Spanish', async ({ page }) => {
  const email = uniqueEmail('dora');
  await register(page, 'Dora', email);
  await page.getByRole('link', { name: 'Perfil' }).click();
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await page.getByLabel('Correo').fill(email);
  await page.getByLabel('Contraseña').fill('no-es-esta');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('alert')).toHaveText('El correo o la contraseña no coinciden.');
});
