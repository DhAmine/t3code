import { msg, useMessages } from "gt-react";

import { SETTINGS_SECTION_LABELS } from "./settingsSearch";

const SETTINGS_LABEL = msg("Settings");

const SETTINGS_PAGE_LABELS: Readonly<Record<string, string>> = {
  ...SETTINGS_SECTION_LABELS,
  "/settings/diagnostics": msg("Diagnostics"),
  "/settings/open-source-licenses": msg("Open source licenses"),
};

function settingsPageLabel(pathname: string): string | null {
  const normalizedPathname = pathname.replace(/\/+$/, "") || "/";
  return SETTINGS_PAGE_LABELS[normalizedPathname] ?? null;
}

/** The open settings page's name, as the page heading (Figma 44:578). */
export function SettingsPageTitle({ pathname }: { pathname: string }) {
  const m = useMessages();
  return (
    <h1 className="min-w-0 truncate text-lg leading-2xl font-semibold text-foreground md:text-2xl md:leading-3xl md:tracking-tight">
      {m(settingsPageLabel(pathname) ?? SETTINGS_LABEL)}
    </h1>
  );
}
