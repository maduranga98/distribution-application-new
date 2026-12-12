import { useState } from 'react';
import { t } from '../../lib/i18n';
import { Button, type ButtonProps } from '../../ui';

type CopyButtonProps = Omit<ButtonProps, 'onClick' | 'children'> & {
  /** The text put on the clipboard. */
  text: string;
  label?: string;
  copiedLabel?: string;
};

/** Copies text to the clipboard and says so. Failure (no clipboard access) leaves the label as it was. */
export function CopyButton({
  text,
  label = t('platform.copy'),
  copiedLabel = t('platform.copied'),
  variant = 'secondary',
  ...rest
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Button variant={variant} onClick={() => void copy()} {...rest}>
      {copied ? copiedLabel : label}
    </Button>
  );
}
