import '@tanstack/react-table';

declare module '@tanstack/react-table' {
  // The generics must match the library's declaration even though they are unused here.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData extends RowData, TValue> {
    /** Right-align the column (numbers, money). */
    align?: 'right';
    /** Value written to the CSV export when it differs from the cell value. */
    exportValue?: (row: TData) => string | number | boolean | null;
  }
}
