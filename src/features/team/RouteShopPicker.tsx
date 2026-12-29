import { useCallback, useMemo, useState } from 'react';
import { collection, query, where } from 'firebase/firestore';
import { addCustomersToRoute } from '../../data/routesWrite';
import { useLiveQuery } from '../../data/useLive';
import { db } from '../../firebase';
import { t } from '../../lib/i18n';
import type { Route } from '../../lib/routes';
import { parsePlanCustomer, type PlanCustomer } from '../../lib/visits';
import { Button, Checkbox, Input, Spinner, useToast } from '../../ui';
import { teamErrorMessage } from './errors';
import { useTeamContext } from './useTeamContext';

const SHOWN = 50;

type Props = {
  route: Route;
  /** Names of the distributor's routes, to show where a shop is now. */
  routeNames: ReadonlyMap<string, string>;
  /** The highest position already used on the route. */
  last: number;
  onDone: () => void;
};

/** Shops of the route's distributor that are not on it yet. */
export function RouteShopPicker({ route, routeNames, last, onDone }: Props) {
  const { companyId, actor } = useTeamContext();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const distributorId = route.distributorId ?? '';

  const createQuery = useCallback(
    () =>
      query(
        collection(db, 'companies', companyId, 'customers'),
        where('distributorId', '==', distributorId),
      ),
    [companyId, distributorId],
  );
  const live = useLiveQuery<PlanCustomer>(
    `routePicker/${companyId}/${distributorId}`,
    createQuery,
    parsePlanCustomer,
  );
  const matches = useMemo(() => {
    if (live.status !== 'ready') return [];
    const needle = search.trim().toLowerCase();
    return live.rows
      .filter((shop) => shop.active && shop.routeId !== route.id)
      .filter((shop) => `${shop.name} ${shop.address}`.toLowerCase().includes(needle))
      .sort(
        (a, b) =>
          Number(a.routeId !== '') - Number(b.routeId !== '') || a.name.localeCompare(b.name),
      );
  }, [live, search, route.id]);

  const toggle = (id: string, on: boolean) =>
    setChosen((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const add = async () => {
    setSaving(true);
    try {
      await addCustomersToRoute(companyId, actor.uid, route.id, [...chosen], last);
      toast.show(t('routes.add.done'), { tone: 'success' });
      onDone();
    } catch (caught) {
      toast.show(teamErrorMessage(caught, t('team.error.save')), { tone: 'error' });
      setSaving(false);
    }
  };

  return (
    <div className="rounded-lg border border-neutral-200 p-3">
      <Input
        type="search"
        aria-label={t('routes.add.search')}
        placeholder={t('routes.add.search')}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      <div className="mt-3 flex max-h-56 flex-col gap-2 overflow-y-auto">
        {live.status === 'loading' ? (
          <Spinner />
        ) : live.status === 'error' ? (
          <p role="alert" className="text-sm text-red-600">
            {live.message}
          </p>
        ) : matches.length === 0 ? (
          <p className="text-sm text-neutral-500">{t('routes.add.none')}</p>
        ) : (
          matches
            .slice(0, SHOWN)
            .map((shop) => (
              <Checkbox
                key={shop.id}
                label={shop.name}
                description={
                  shop.routeId
                    ? t('routes.add.onRoute', { route: routeNames.get(shop.routeId) ?? '—' })
                    : shop.address || undefined
                }
                checked={chosen.has(shop.id)}
                onChange={(event) => toggle(shop.id, event.target.checked)}
              />
            ))
        )}
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={onDone}>
          {t('common.cancel')}
        </Button>
        <Button size="sm" loading={saving} disabled={chosen.size === 0} onClick={() => void add()}>
          {t('routes.add.confirm', { count: chosen.size })}
        </Button>
      </div>
    </div>
  );
}
