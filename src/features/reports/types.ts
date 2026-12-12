import type { CompanyMode, Role } from '../../lib/access';
import type { NameMap, ProductName, RepInfo } from '../../data/names';
import type { Scope } from '../../lib/scope';

/** What every report may ask about who is looking and where names come from. */
export type ReportContext = {
  companyId: string;
  companyName: string;
  role: Role;
  mode: CompanyMode;
  /** Company staff see everything; a distributor only its own. */
  scope: Scope;
  isStaff: boolean;
  names: {
    distributors: () => Promise<NameMap>;
    reps: () => Promise<readonly RepInfo[]>;
    routes: () => Promise<NameMap>;
    products: (ids: readonly string[]) => Promise<ReadonlyMap<string, ProductName>>;
  };
};

export type ReportFilters = Record<string, string>;

export type ReportQuery<F extends ReportFilters> = {
  ctx: ReportContext;
  /** Inclusive YYYY-MM-DD; both '' for a report that is as of today. */
  from: string;
  to: string;
  filters: F;
};

export type ReportResult<Row> = {
  rows: Row[];
  /** A note shown above the table, such as "only the first 2,000 are shown". */
  notice?: string;
};
