import { useCallback, useMemo } from 'react';
import { distributorNames } from '../../data/names';
import { useCachedLoad } from '../../data/useCachedLoad';
import { t } from '../../lib/i18n';
import { FormField, Select } from '../../ui';
import type { ReportContext } from './types';

type DistributorFilterProps = {
  ctx: ReportContext;
  value: string;
  onChange: (value: string) => void;
};

/**
 * "All distributors" or one of them. Shown only to company staff in principal
 * mode: a distributor's reports are always its own, and a direct-mode company
 * has a single distributor.
 */
export function DistributorFilter({ ctx, value, onChange }: DistributorFilterProps) {
  const load = useCallback(() => distributorNames(ctx.companyId, ctx.scope), [ctx.companyId, ctx.scope]);
  const names = useCachedLoad(`reports/${ctx.companyId}/distributorNames`, load, 300_000);
  const options = useMemo(
    () =>
      names.state.status === 'ready'
        ? [...names.state.value].map(([id, name]) => ({ value: id, label: name }))
        : [],
    [names.state],
  );
  if (!ctx.isStaff || ctx.mode !== 'principal') return null;
  return (
    <FormField label={t('reports.filter.distributor')}>
      <Select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        options={options}
        placeholder={t('reports.filter.allDistributors')}
        className="w-52"
      />
    </FormField>
  );
}
