import { useState } from 'react';
import { Link } from 'react-router-dom';
import { saveAttendance } from '../../../src/data/rep/repWrite';
import { useNumbersLeft } from '../../../src/data/rep/invoiceNumbers';
import { t } from '../../../src/lib/i18n';
import { formatLkr } from '../../../src/lib/money';
import type { AttendanceKind, Coordinates } from '../../../src/lib/repDocs';
import { Button } from '../../../src/ui/Button';
import { StatCard } from '../../../src/ui/StatCard';
import { useRep } from '../context';
import { Confirm } from '../ui/kit';

function currentPosition(): Promise<Coordinates | null> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        resolve({ lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  });
}

export function Home() {
  const { rep, data, outbox, signOut } = useRep();
  const [locating, setLocating] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const numbers = useNumbersLeft(rep);

  const mark = async (kind: AttendanceKind) => {
    setLocating(true);
    // Attendance is recorded even when the phone cannot give a position.
    saveAttendance(rep, kind, await currentPosition());
    setLocating(false);
  };

  const sales = data.sales.filter((s) => s.date === data.today && s.type === 'sale');
  const taken = data.payments.filter((p) => p.status !== 'bounced' && p.status !== 'cancelled');
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  const failed = outbox.filter((e) => e.status === 'failed').length;

  return (
    <div className="flex flex-col gap-4">
      <header>
        <h1 className="text-xl font-semibold">{t('repApp.home.hello', { name: rep.name })}</h1>
        <p className="text-sm text-neutral-500">{data.company.name}</p>
      </header>

      {!rep.vehicleId && <p className="text-sm text-red-600">{t('repApp.home.noVehicle')}</p>}
      {failed > 0 && (
        <Link to="/today" className="text-sm font-medium text-red-600">
          {t('repApp.home.failed', { count: failed })}
        </Link>
      )}

      {data.checkedOut ? (
        <p className="text-sm text-neutral-500">{t('repApp.home.checkedOut')}</p>
      ) : (
        <Button
          className="h-12"
          variant={data.checkedIn ? 'secondary' : 'primary'}
          loading={locating}
          onClick={() => void mark(data.checkedIn ? 'out' : 'in')}
        >
          {t(data.checkedIn ? 'repApp.home.checkOut' : 'repApp.home.checkIn')}
        </Button>
      )}

      <div className="grid grid-cols-2 gap-3">
        <StatCard
          label={t('repApp.home.sales')}
          value={formatLkr(sum(sales.map((s) => s.total)))}
        />
        <StatCard label={t('repApp.home.bills')} value={String(sales.length)} />
        <StatCard
          label={t('repApp.home.cash')}
          value={formatLkr(sum(taken.filter((p) => p.method === 'cash').map((p) => p.amount)))}
        />
        <StatCard
          label={t('repApp.home.cheques')}
          value={formatLkr(sum(taken.filter((p) => p.method === 'cheque').map((p) => p.amount)))}
        />
      </div>

      <Link
        to="/stock"
        className="rounded-xl border border-neutral-200 bg-white px-4 py-3 text-sm font-medium"
      >
        {t('repApp.home.stock')} →
      </Link>

      <p className="text-sm text-neutral-500">
        {numbers > 0 ? t('repApp.home.numbers', { count: numbers }) : t('repApp.home.noNumbers')}
      </p>
      {data.pendingCount > 0 && (
        <p className="text-sm text-neutral-500">
          {t('repApp.home.pending', { count: data.pendingCount })}
        </p>
      )}

      <Button variant="ghost" onClick={() => setLeaving(true)}>
        {t('repApp.signOut')}
      </Button>
      <Confirm
        open={leaving}
        message={t(
          outbox.some((e) => e.status === 'pending')
            ? 'repApp.signOutPending'
            : 'repApp.signOutConfirm',
        )}
        onCancel={() => setLeaving(false)}
        onConfirm={() => {
          setLeaving(false);
          if (!outbox.some((e) => e.status === 'pending')) void signOut();
        }}
      />
    </div>
  );
}
