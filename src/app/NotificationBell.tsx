import { Link } from 'react-router-dom';
import { useLastSeen, useNotifications } from '../data/useNotifications';
import { formatDateTime } from '../lib/dates';
import { t } from '../lib/i18n';
import {
  newestTime,
  notificationKey,
  unreadCount,
  type OrderNotification,
} from '../lib/orderNotifications';
import { Popover } from '../ui/Popover';
import { BellIcon } from '../ui/icons';
import { useReadySession } from './session-context';

function bellLink(note: OrderNotification): string {
  if (note.kind === 'sms') return '/sms?status=failed';
  if (note.kind === 'finance') return '/balances';
  if (note.kind === 'loading') return `/loading/${note.loadingId}`;
  if (note.kind === 'credit') return '/balances?tab=customer';
  if (note.kind === 'cheques') return '/payments/cheques';
  return `/orders/${note.orderId}`;
}

/**
 * The bell: new orders and status changes for this role, and balance drift
 * reports. Orders exist only in principal mode, so in direct mode the bell is
 * for the owner and managers' finance notes alone.
 */
export function NotificationBell() {
  const { companyId, role, distributorId, company, user } = useReadySession();
  const enabled = company.mode === 'principal' || role === 'owner' || role === 'manager';
  const notes = useNotifications(companyId, role, distributorId, enabled);
  const [seen, setSeen] = useLastSeen(`notifications-seen:${companyId}:${user.uid}`);
  if (!enabled || role === 'rep') return null;

  const rows = notes.status === 'ready' ? notes.rows : [];
  const unread = unreadCount(rows, seen);

  return (
    <Popover
      trigger={(props, open) => (
        <button
          type="button"
          {...props}
          onClick={() => {
            if (!open) setSeen(newestTime(rows, seen));
            props.onClick();
          }}
          aria-label={t('notifications.title')}
          className="relative inline-flex size-10 items-center justify-center rounded-lg text-neutral-600 hover:bg-neutral-100"
        >
          <BellIcon />
          {unread > 0 && (
            <span className="absolute right-1.5 top-1.5 flex min-w-4 items-center justify-center rounded-full bg-accent-600 px-1 text-[10px] font-semibold leading-4 text-white">
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </button>
      )}
    >
      {(close) => (
        <div className="w-80 max-w-[calc(100vw-2rem)]">
          <p className="border-b border-neutral-100 px-4 py-3 text-sm font-semibold">
            {t('notifications.title')}
          </p>
          {notes.status === 'loading' && (
            <p className="px-4 py-6 text-sm text-neutral-500">{t('common.loading')}</p>
          )}
          {notes.status === 'error' && (
            <p role="alert" className="px-4 py-6 text-sm text-red-600">
              {notes.message}
            </p>
          )}
          {notes.status === 'ready' && rows.length === 0 && (
            <p className="px-4 py-6 text-sm text-neutral-500">{t('notifications.empty')}</p>
          )}
          <ul className="max-h-96 divide-y divide-neutral-100 overflow-y-auto">
            {rows.map((note) => (
              <li key={note.id}>
                <Link
                  to={bellLink(note)}
                  onClick={close}
                  className="block px-4 py-3 text-sm hover:bg-neutral-50"
                >
                  <p className="text-neutral-900">
                    {t(notificationKey(note), {
                      number: note.kind === 'loading' ? note.loadingNo : note.orderNo,
                      distributor: note.distributorName,
                      count: note.count,
                    })}
                  </p>
                  {note.createdAt && (
                    <p className="text-neutral-500">{formatDateTime(note.createdAt)}</p>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Popover>
  );
}
