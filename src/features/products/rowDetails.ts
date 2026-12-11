import { t } from '../../lib/i18n';
import { IMPORT_HEADERS, type ImportPlanRow } from '../../lib/productImport';

/** The text in the Details column: problems for an error row, changed columns for an update. */
export function rowDetails(row: ImportPlanRow): string {
  if (row.action === 'error') {
    return row.issues
      .map((issue) => {
        const message = t(issue.key, issue.params);
        return issue.field === 'row'
          ? message
          : t('products.import.field', { field: IMPORT_HEADERS[issue.field], message });
      })
      .join(' ');
  }
  if (row.action === 'update') {
    return t('products.import.changes', {
      fields: row.changedFields.map((field) => IMPORT_HEADERS[field]).join(', '),
    });
  }
  return '';
}
