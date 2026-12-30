import { t } from '../../lib/i18n';
import type { GpsCheck, RepDay, VisitKind } from '../../lib/visits';
import { Badge, Drawer } from '../../ui';

type Props = {
  /** The rep's day to list; null keeps the drawer closed. */
  day: RepDay | null;
  title: string;
  /** A past day: shops not reached were missed. */
  past: boolean;
  onClose: () => void;
};

const TONES: Record<VisitKind, 'success' | 'info' | 'neutral'> = {
  billed: 'success',
  collected: 'info',
  noSale: 'neutral',
};

function GpsNote({ gps }: { gps: GpsCheck }) {
  const warn = gps.status === 'away' || gps.status === 'noLocation';
  return (
    <p className={`text-xs ${warn ? 'text-red-600' : 'text-neutral-500'}`}>
      {gps.status === 'away'
        ? t('routes.gps.away', { metres: gps.metres })
        : t(`routes.gps.${gps.status}`)}
    </p>
  );
}

export function StopsDrawer({ day, title, past, onClose }: Props) {
  return (
    <Drawer open={day !== null} onClose={onClose} title={title}>
      {day && day.stops.length === 0 && (
        <p className="p-4 text-sm text-neutral-500">{t('routes.visits.stops.empty')}</p>
      )}
      <ol className="divide-y divide-neutral-100">
        {day?.stops.map((stop, index) => (
          <li key={stop.customerId} className="flex items-center gap-3 px-4 py-3">
            <span className="w-6 shrink-0 text-right text-sm tabular-nums text-neutral-500">
              {index + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-neutral-900">{stop.name}</p>
              <p className="truncate text-xs text-neutral-500">{stop.address || stop.routeName}</p>
              {stop.reason && (
                <p className="text-xs text-neutral-700">{t(`routes.reason.${stop.reason}`)}</p>
              )}
              {stop.gps && <GpsNote gps={stop.gps} />}
            </div>
            {stop.visit ? (
              <Badge tone={TONES[stop.visit]}>{t(`routes.visit.${stop.visit}`)}</Badge>
            ) : (
              <Badge tone={past ? 'danger' : 'warning'}>
                {t(past ? 'routes.visit.missed' : 'routes.visit.toVisit')}
              </Badge>
            )}
          </li>
        ))}
      </ol>
    </Drawer>
  );
}
