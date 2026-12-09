import type { Routes } from '@angular/router';
import { signedInGuard, signedOutGuard } from './core/auth/guards';

export const routes: Routes = [
  {
    path: 'login',
    title: 'Entrar · Meditorio',
    canActivate: [signedOutGuard],
    loadComponent: () => import('./auth/login').then((m) => m.Login),
  },
  {
    path: 'register',
    title: 'Crear cuenta · Meditorio',
    canActivate: [signedOutGuard],
    loadComponent: () => import('./auth/register').then((m) => m.Register),
  },
  {
    path: 'privacidad',
    title: 'Aviso de privacidad · Meditorio',
    loadComponent: () => import('./privacy/privacy').then((m) => m.Privacy),
  },
  {
    path: '',
    canActivate: [signedInGuard],
    canActivateChild: [signedInGuard],
    loadComponent: () => import('./shell/shell').then((m) => m.Shell),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'today' },
      {
        // Notifications open `/today?doseId=…` (the API's doseNotice).
        path: 'today',
        title: 'Hoy · Meditorio',
        loadComponent: () => import('./today/today').then((m) => m.Today),
      },
      {
        path: 'treatments',
        title: 'Tratamientos · Meditorio',
        loadComponent: () => import('./treatments/treatment-list').then((m) => m.TreatmentList),
      },
      {
        path: 'treatments/new',
        title: 'Nuevo tratamiento · Meditorio',
        loadComponent: () => import('./treatments/treatment-form').then((m) => m.TreatmentForm),
      },
      {
        path: 'treatments/:id',
        title: 'Tratamiento · Meditorio',
        loadComponent: () => import('./treatments/treatment-detail').then((m) => m.TreatmentDetail),
      },
      {
        path: 'treatments/:id/edit',
        title: 'Editar tratamiento · Meditorio',
        loadComponent: () => import('./treatments/treatment-form').then((m) => m.TreatmentForm),
      },
      {
        path: 'profile',
        title: 'Perfil · Meditorio',
        loadComponent: () => import('./profile/profile').then((m) => m.Profile),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
