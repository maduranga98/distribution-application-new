import { NavLink } from 'react-router-dom';
import { t, type MessageKey } from '../../../src/lib/i18n';

const ITEMS: { to: string; label: MessageKey }[] = [
  { to: '/', label: 'repApp.nav.home' },
  { to: '/shops', label: 'repApp.nav.shops' },
  { to: '/today', label: 'repApp.nav.activity' },
  { to: '/day', label: 'repApp.nav.day' },
];

export function BottomNav() {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-neutral-200 bg-white pb-[env(safe-area-inset-bottom)]">
      <ul className="mx-auto flex max-w-lg">
        {ITEMS.map((item) => (
          <li key={item.to} className="flex-1">
            <NavLink
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `flex h-14 items-center justify-center text-sm font-medium ${
                  isActive ? 'text-accent-600' : 'text-neutral-500'
                }`
              }
            >
              {t(item.label)}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
