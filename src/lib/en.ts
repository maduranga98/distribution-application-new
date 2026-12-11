/** English dictionary. Add new languages as sibling files with the same keys. */
export const en = {
  'app.name': 'Company Dashboard',

  'nav.overview': 'Overview',
  'nav.orders': 'Orders',
  'nav.grn': 'GRN',
  'nav.bills': 'Bills',
  'nav.distributors': 'Distributors',
  'nav.products': 'Products',
  'nav.stores': 'Stores',
  'nav.customers': 'Customers',
  'nav.reps': 'Reps and vehicles',
  'nav.payments': 'Payments',
  'nav.balances': 'Balances',
  'nav.reports': 'Reports',
  'nav.settings': 'Settings',
  'nav.group.operations': 'Operations',
  'nav.group.masterData': 'Master data',
  'nav.group.finance': 'Finance',
  'nav.label': 'Main navigation',
  'nav.openMenu': 'Open navigation',
  'nav.collapse': 'Collapse sidebar',
  'nav.expand': 'Expand sidebar',

  'role.owner': 'Owner',
  'role.manager': 'Manager',
  'role.store': 'Store',
  'role.distributor': 'Distributor',
  'role.rep': 'Rep',

  'mode.principal': 'Principal',
  'mode.direct': 'Direct',
  'mode.label': 'Company mode: {mode}',

  'user.menu': 'User menu',
  'user.signOut': 'Sign out',

  'session.loading': 'Loading your workspace',
  'session.signedOut.title': 'You are signed out',
  'session.signedOut.body': 'Sign in to open the dashboard.',
  'session.noAccess.title': 'No access to the dashboard',
  'session.noAccess.body':
    'Your account is not linked to a company or its role cannot use the dashboard.',
  'session.error.title': 'Could not load your workspace',

  'page.placeholder.title': 'Coming soon',
  'page.placeholder.body': 'This page is not built yet.',
  'page.forbidden.title': 'Not available',
  'page.forbidden.body': 'Your role or this company mode does not include this page.',
  'page.notFound.title': 'Page not found',
  'page.notFound.body': 'The page you are looking for does not exist.',
  'page.notFound.action': 'Go to overview',

  'common.close': 'Close',
  'common.cancel': 'Cancel',
  'common.confirm': 'Confirm',
  'common.loading': 'Loading',
  'common.dismiss': 'Dismiss',

  'table.search': 'Search',
  'table.columns': 'Columns',
  'table.exportCsv': 'Export CSV',
  'table.empty': 'Nothing here yet',
  'table.noResults': 'No results match your search.',
  'table.error': 'Could not load this list',
  'table.showing': 'Showing {from}–{to} of {total}',
  'table.rowsPerPage': 'Rows per page',
  'table.perPage': '{count} / page',
  'table.previous': 'Previous page',
  'table.next': 'Next page',

  'dateRange.from': 'From',
  'dateRange.to': 'To',
  'dateRange.today': 'Today',
  'dateRange.last7': 'Last 7 days',
  'dateRange.thisMonth': 'This month',
  'dateRange.clear': 'Clear',

  'error.generic': 'Something went wrong.',
  'error.firebaseEnv': 'Missing Firebase setting: {name}. Copy .env.example to .env.',
} as const;

export type MessageKey = keyof typeof en;
export type Dictionary = Record<MessageKey, string>;
