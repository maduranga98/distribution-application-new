/** Props every settings tab receives from the page. */
export type SectionTabProps<D> = {
  doc: D;
  /** Owners and managers only. */
  canEdit: boolean;
  /** Reports unsaved edits so the page can warn before leaving the tab. */
  onDirtyChange: (dirty: boolean) => void;
};
