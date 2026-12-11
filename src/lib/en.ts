/** English dictionary. Add new languages as sibling files with the same keys. */
export const en = {
  'app.name': 'Rep App',

  'nav.home': 'Home',
  'nav.customers': 'Customers',
  'nav.bills': 'Bills',
  'nav.more': 'More',
  'nav.payments': 'Payments',
  'nav.attendance': 'Attendance',
  'nav.stock': 'Stock',
  'nav.closing': 'Day closing',
  'nav.menu': 'Menu',
  'nav.primary': 'Main navigation',

  'screen.placeholder.title': 'Coming soon',
  'screen.placeholder.body': 'This screen is not built yet.',
  'screen.notFound.title': 'Page not found',
  'screen.notFound.body': 'The page you are looking for does not exist.',
  'screen.notFound.action': 'Go home',

  'sync.slot': 'Sync status',

  'pwa.updateReady': 'Update ready',
  'pwa.reload': 'Reload',

  'common.close': 'Close',
  'common.cancel': 'Cancel',
  'common.confirm': 'Confirm',
  'common.loading': 'Loading',
  'common.dismiss': 'Dismiss',
  'common.selectPlaceholder': 'Select…',

  'badge.pending': 'Pending',
  'badge.synced': 'Synced',

  'error.generic': 'Something went wrong.',
  'error.firebaseEnv': 'Missing Firebase setting: {name}. Copy .env.example to .env.',
} as const;

export type MessageKey = keyof typeof en;
export type Dictionary = Record<MessageKey, string>;
