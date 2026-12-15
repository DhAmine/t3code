/** The filter field of every searchable menu and combobox popup (Figma "Input", 26px). */
// Sits 4px inside a rounded-lg popup, so its radius is 8px - 4px (outer radius = inner radius + padding).
export const searchFieldClassName =
  "relative flex h-6.5 items-center rounded-sm border border-border bg-foreground/4 transition-colors focus-within:border-ring";
export const searchInputClassName =
  "rounded-none bg-transparent text-ui [&_input]:h-6 [&_input]:ps-7.5 [&_input]:pe-2 [&_input]:font-sans [&_input]:leading-6 [&_input]:placeholder:text-muted-foreground";
