import { useState } from 'react';
import { loadPdfLogo } from '../../lib/billPdf';
import { downloadCsv } from '../../lib/csv';
import { t } from '../../lib/i18n';
import { downloadStatementPdf, printStatementPdf, type StatementPrintInput } from '../../lib/statementPdf';
import { statementCsv } from '../../lib/statement';
import { Button, useToast } from '../../ui';

type Props = {
  input: StatementPrintInput;
  logoUrl: string;
};

/** Print the statement, save it as a PDF or export it as CSV. */
export function StatementActions({ input, logoUrl }: Props) {
  const toast = useToast();
  const [busy, setBusy] = useState<'print' | 'pdf' | null>(null);

  const output = async (kind: 'print' | 'pdf') => {
    setBusy(kind);
    try {
      const logo = await loadPdfLogo(logoUrl);
      if (kind === 'print') printStatementPdf(input, logo);
      else downloadStatementPdf(input, logo);
    } catch {
      toast.show(t('payments.error.pdf'), { tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const { statement } = input;
  const exportCsv = () =>
    downloadCsv(
      `statement-${input.partyCode || input.partyName}-${statement.from}-${statement.to}.csv`,
      statementCsv(statement, t),
    );

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button loading={busy === 'print'} disabled={busy !== null} onClick={() => void output('print')}>
        {t('statement.print')}
      </Button>
      <Button variant="secondary" loading={busy === 'pdf'} disabled={busy !== null} onClick={() => void output('pdf')}>
        {t('statement.pdf')}
      </Button>
      <Button variant="secondary" onClick={exportCsv}>
        {t('statement.csv')}
      </Button>
    </div>
  );
}
