/** Shared Tailwind classes for text-like form controls. */
export function controlClass(invalid: boolean, extra = ''): string {
  // `w-full` would beat a caller's own width in the generated CSS, so add it only without one.
  const width = /(^|\s)w-/.test(extra) ? '' : 'w-full';
  return `h-10 ${width} rounded-lg border bg-white px-3 text-sm text-neutral-900 placeholder:text-neutral-400 disabled:cursor-not-allowed disabled:bg-neutral-50 disabled:text-neutral-500 ${
    invalid ? 'border-red-500' : 'border-neutral-300 hover:border-neutral-400'
  } ${extra}`;
}
