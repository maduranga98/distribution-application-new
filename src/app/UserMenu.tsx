import { t } from '../lib/i18n';
import { Popover } from '../ui/Popover';
import { useReadySession } from './session-context';
import { signInName } from '../lib/signInName';

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : [parts[0]];
  return (
    letters
      .map((part) => part?.charAt(0) ?? '')
      .join('')
      .toUpperCase() || '?'
  );
}

export function UserMenu() {
  const { user, role, signOut } = useReadySession();
  const login = user.email ? signInName(user.email) : '';
  const name = user.displayName ?? login;

  return (
    <Popover
      trigger={(props) => (
        <button
          type="button"
          aria-label={t('user.menu')}
          className="flex size-10 items-center justify-center rounded-full bg-accent-100 text-sm font-semibold text-accent-700 hover:bg-accent-50"
          {...props}
        >
          {initials(name)}
        </button>
      )}
    >
      {(close) => (
        <div className="flex flex-col">
          <div className="px-3 py-2">
            {user.displayName && <p className="truncate text-sm font-medium">{user.displayName}</p>}
            {login && <p className="truncate text-sm text-neutral-500">{login}</p>}
            <p className="mt-1 text-xs text-neutral-500">{t(`role.${role}`)}</p>
          </div>
          <div className="my-1 border-t border-neutral-100" />
          <button
            type="button"
            onClick={() => {
              close();
              void signOut();
            }}
            className="h-10 rounded-lg px-3 text-left text-sm hover:bg-neutral-100"
          >
            {t('user.signOut')}
          </button>
        </div>
      )}
    </Popover>
  );
}
