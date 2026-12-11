/** Shared Tailwind classes for text-like form controls. */
export function controlClass(invalid: boolean, extra = ''): string {
  return `h-10 w-full rounded-lg border bg-white px-3 text-sm text-neutral-900 placeholder:text-neutral-400 disabled:cursor-not-allowed disabled:bg-neutral-50 disabled:text-neutral-500 ${
    invalid ? 'border-red-500' : 'border-neutral-300 hover:border-neutral-400'
  } ${extra}`;
}
