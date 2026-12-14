import { createContext, use, useState } from "react";

interface SettingsNavState {
  readonly open: boolean;
  readonly toggle: () => void;
}

const SettingsNavContext = createContext<SettingsNavState>({ open: true, toggle: () => {} });

export const SettingsNavProvider = SettingsNavContext;

export function useSettingsNav(): SettingsNavState {
  return use(SettingsNavContext);
}

/** The settings nav's own open state, apart from the thread sidebar's, open on each entry. */
export function useSettingsNavState(onSettings: boolean): SettingsNavState {
  const [state, setState] = useState({ onSettings, open: true });
  if (state.onSettings !== onSettings) setState({ onSettings, open: true });
  return {
    open: state.open,
    toggle: () => setState((current) => ({ ...current, open: !current.open })),
  };
}
