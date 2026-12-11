import type { RuntimeMode } from "@t3tools/contracts";
import type { RuntimeModeOption } from "~/components/chat/ComposerFooterControls";
import { PermissionsMenu, UltracodeControl } from "~/components/chat/ComposerModelEffort";
import type { TraitsSelectionInput } from "~/components/chat/TraitsPicker";
import { ForkEffortBar, ForkExtraOptions } from "./ForkEffortBar";
import { ForkFastToggle } from "./ForkFastToggle";

/** Under the model list: the effort row, then every other option as one line of toggles. */
export function ForkPickerSettings(props: {
  traits: TraitsSelectionInput | null;
  runtimeMode: RuntimeMode;
  runtimeModeOptions: ReadonlyArray<RuntimeModeOption>;
  onRuntimeModeChange: (mode: RuntimeMode) => void;
}) {
  return (
    <div data-fork-mp="settings">
      <ForkEffortBar traits={props.traits} />
      <div data-fork-mp="toggle-line">
        {props.traits ? (
          <>
            <ForkExtraOptions traits={props.traits} />
            <ForkFastToggle traits={props.traits} />
            <UltracodeControl traits={props.traits} />
          </>
        ) : null}
        <PermissionsMenu
          runtimeMode={props.runtimeMode}
          options={props.runtimeModeOptions}
          onChange={props.onRuntimeModeChange}
        />
      </div>
    </div>
  );
}
