import { Link } from 'react-router-dom';
import { t } from '../lib/i18n';
import { ChevronRightIcon } from '../ui/icons';
import { MODULE_LINKS } from './navigation';

type ModuleLinksProps = { onNavigate?: () => void };

export function ModuleLinks({ onNavigate }: ModuleLinksProps) {
  return (
    <ul className="divide-y divide-neutral-100">
      {MODULE_LINKS.map((link) => (
        <li key={link.to}>
          <Link
            to={link.to}
            onClick={onNavigate}
            className="flex min-h-12 items-center justify-between px-1 text-base text-neutral-900 active:bg-neutral-50"
          >
            {t(link.labelKey)}
            <ChevronRightIcon className="size-5 text-neutral-400" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
