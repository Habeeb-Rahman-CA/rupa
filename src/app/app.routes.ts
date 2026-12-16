import { Routes } from '@angular/router';
import { authGuard } from './core/guards/auth.guard';
import { mpinGuard } from './core/guards/mpin.guard';

export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () => import('./features/auth/login.page').then((m) => m.LoginPage),
  },
  // Password-reset landing page for the email link (`?code=` exchange runs
  // during bootstrap). Unguarded on purpose: a dead link must show its own
  // "invalid or expired" state instead of bouncing back to /login.
  {
    path: 'reset-password',
    loadComponent: () =>
      import('./features/auth/reset-password.page').then((m) => m.ResetPasswordPage),
  },
  {
    path: 'terms',
    loadComponent: () => import('./features/legal/terms.page').then((m) => m.TermsPage),
  },
  // MPIN lock screen — top-level (outside the shell) so no feature service
  // or data load while the app is locked. Still requires a valid login: the
  // forgot-MPIN reset is authorized by the existing session.
  {
    path: 'lock',
    loadComponent: () => import('./features/lock/lock.page').then((m) => m.LockPage),
    canActivate: [authGuard],
  },
  {
    path: '',
    loadComponent: () => import('./layout/shell.component').then((m) => m.ShellComponent),
    canActivate: [authGuard, mpinGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'dashboard',
        loadComponent: () =>
          import('./features/dashboard/dashboard.page').then((m) => m.DashboardPage),
      },
      {
        path: 'transactions',
        loadComponent: () =>
          import('./features/transactions/transactions.page').then((m) => m.TransactionsPage),
      },
      {
        path: 'debts',
        loadComponent: () => import('./features/debts/debts.page').then((m) => m.DebtsPage),
      },
      {
        path: 'money-held',
        loadComponent: () =>
          import('./features/money-held/money-held.page').then((m) => m.MoneyHeldPage),
      },
      {
        path: 'bank-accounts',
        loadComponent: () =>
          import('./features/bank-accounts/bank-accounts.page').then((m) => m.BankAccountsPage),
      },
      {
        path: 'transfers',
        loadComponent: () =>
          import('./features/transfers/transfers.page').then((m) => m.TransfersPage),
      },
      {
        path: 'wallets',
        loadComponent: () => import('./features/wallets/wallets.page').then((m) => m.WalletsPage),
      },
      {
        path: 'subscriptions',
        loadComponent: () =>
          import('./features/subscriptions/subscriptions.page').then((m) => m.SubscriptionsPage),
      },
      {
        path: 'budgets',
        loadComponent: () => import('./features/budgets/budgets.page').then((m) => m.BudgetsPage),
      },
      {
        path: 'interest',
        loadComponent: () =>
          import('./features/interest/interest.page').then((m) => m.InterestPage),
      },
      {
        path: 'categories',
        loadComponent: () =>
          import('./features/categories/categories.page').then((m) => m.CategoriesPage),
      },
      {
        path: 'people',
        loadComponent: () => import('./features/people/people.page').then((m) => m.PeoplePage),
      },
      {
        path: 'settings',
        loadComponent: () =>
          import('./features/settings/settings.page').then((m) => m.SettingsPage),
      },
      {
        path: 'settings/app-lock',
        redirectTo: 'settings',
        pathMatch: 'full',
      },
      {
        path: 'reports',
        loadComponent: () => import('./features/reports/reports.page').then((m) => m.ReportsPage),
      },
      {
        path: 'ai-assistant',
        loadComponent: () =>
          import('./features/ai-assistant/ai-assistant.page').then((m) => m.AiAssistantPage),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
