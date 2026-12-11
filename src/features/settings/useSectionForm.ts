import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  useForm,
  type FieldError,
  type FieldErrors,
  type Resolver,
  type UseFormReturn,
} from 'react-hook-form';
import { useReadySession } from '../../app/session-context';
import { saveSettingsSection } from '../../data/saveSettings';
import { t } from '../../lib/i18n';
import {
  SECTION_SCHEMAS,
  sectionValues,
  type CompanyDoc,
  type SectionValues,
  type SettingsSection,
} from '../../lib/settings';
import { useToast } from '../../ui';

/** Validates a tab's values with its Zod schema; the first issue per field is shown. */
function createResolver<S extends SettingsSection>(section: S): Resolver<SectionValues[S]> {
  return (values) => {
    const result = SECTION_SCHEMAS[section].safeParse(values);
    if (result.success) return { values: result.data, errors: {} };
    const errors: Record<string, FieldError> = {};
    for (const issue of result.error.issues) {
      const field = String(issue.path[0] ?? '');
      if (field && !errors[field]) errors[field] = { type: issue.code, message: issue.message };
    }
    return { values: {}, errors: errors as unknown as FieldErrors<SectionValues[S]> };
  };
}

type Options<S extends SettingsSection> = {
  section: S;
  doc: CompanyDoc;
  canEdit: boolean;
  onDirtyChange: (dirty: boolean) => void;
  /** Changes outside the form fields (e.g. a picked logo) that still need saving. */
  extraDirty?: boolean;
  /** Runs after validation and before the write, e.g. to upload a file. */
  prepare?: (values: SectionValues[S]) => Promise<SectionValues[S]>;
  /** Runs when the write failed after `prepare` succeeded, to undo what it did. */
  onSaveFailed?: (prepared: SectionValues[S]) => Promise<void> | void;
  /** Runs after a successful write. */
  onSaved?: (saved: SectionValues[S], previous: SectionValues[S]) => Promise<void> | void;
};

export type SectionForm<S extends SettingsSection> = {
  form: UseFormReturn<SectionValues[S]>;
  onSubmit: (event?: React.BaseSyntheticEvent) => Promise<void>;
  discard: () => void;
  saving: boolean;
  dirty: boolean;
  savedAt: Date | null;
  error: string | null;
  readOnly: boolean;
};

/**
 * One settings tab: a React Hook Form validated by the tab's Zod schema, saved
 * with a single update plus an audit entry. Tracks "Saved" time and dirtiness.
 */
export function useSectionForm<S extends SettingsSection>(options: Options<S>): SectionForm<S> {
  const { section, doc, canEdit, onDirtyChange, extraDirty = false } = options;
  const { prepare, onSaveFailed, onSaved } = options;
  const session = useReadySession();
  const toast = useToast();
  const stored = useMemo(() => sectionValues(section, doc), [section, doc]);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);

  const resolver = useMemo(() => createResolver(section), [section]);
  const form = useForm<SectionValues[S]>({
    resolver,
    values: stored,
    resetOptions: { keepDirtyValues: true },
    mode: 'onTouched',
  });

  const dirty = form.formState.isDirty || extraDirty;

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  const submit = form.handleSubmit(async (values) => {
    setSaving(true);
    setError(null);
    let prepared: SectionValues[S] = values;
    try {
      prepared = prepare ? await prepare(values) : values;
      const result = await saveSettingsSection({
        companyId: session.companyId,
        actor: {
          uid: session.user.uid,
          email: session.user.email,
          displayName: session.user.displayName,
          role: session.role,
        },
        section,
        previous: stored,
        values: prepared,
      });
      form.reset(result.saved);
      setSavedAt(new Date());
      toast.show(t('settings.saved'), { tone: 'success' });
      await onSaved?.(result.saved, stored);
    } catch (caught) {
      await onSaveFailed?.(prepared);
      setError(caught instanceof Error && caught.message ? caught.message : t('error.generic'));
    } finally {
      setSaving(false);
    }
  });

  const discard = useCallback(() => {
    form.reset(stored);
    setError(null);
  }, [form, stored]);

  return {
    form,
    onSubmit: submit,
    discard,
    saving,
    dirty,
    savedAt,
    error,
    readOnly: !canEdit,
  };
}
