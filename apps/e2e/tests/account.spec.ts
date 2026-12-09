import { expect, test } from '@playwright/test';
import { PASSWORD, register, signIn, uniqueEmail } from './support';

test('the privacy notice is open to everyone', async ({ page }) => {
  await page.goto('/register');
  await page.getByRole('link', { name: 'aviso de privacidad' }).click();
  await expect(page.getByRole('heading', { name: 'Aviso de privacidad' })).toBeVisible();
  await expect(page.getByText('Las copias se conservan hasta un año')).toBeVisible();
  await expect(page.getByRole('link', { name: 'osspro@live.com.mx' })).toHaveAttribute(
    'href',
    'mailto:osspro@live.com.mx',
  );
});

test('deleting the account erases it, only with the password', async ({ page }) => {
  const email = uniqueEmail('fer');
  await register(page, 'Fer', email);
  await page.getByRole('link', { name: 'Perfil' }).click();
  await page.getByRole('button', { name: 'Borrar mi cuenta' }).click();

  const dialog = page.getByRole('alertdialog', { name: '¿Borrar tu cuenta?' });
  await dialog.getByLabel('Escribe tu contraseña para confirmar').fill('no-es-esta');
  await dialog.getByRole('button', { name: 'Sí, borrar mi cuenta' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('La contraseña no es correcta.');

  await dialog.getByLabel('Escribe tu contraseña para confirmar').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Sí, borrar mi cuenta' }).click();
  await expect(page).toHaveURL(/\/login\?deleted=1$/);
  await expect(page.getByText('Tu cuenta y todos sus datos se borraron.')).toBeVisible();

  // The account is gone: the same email and password no longer sign in, and a reload has
  // no session to restore.
  await signIn(page, email);
  await expect(page.getByRole('alert')).toHaveText('El correo o la contraseña no coinciden.');
  await page.goto('/today');
  await expect(page).toHaveURL(/\/login\?next=%2Ftoday$/);
});
