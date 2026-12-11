import {
  isReasoningControl,
  selectableProviderOptionChoices,
} from "@t3tools/client-runtime/model-traits";
import type { ProviderOptionDescriptor } from "@t3tools/contracts";
import {
  ULTRATHINK_IN_BODY_NOTE,
  useTraitsSelection,
  type TraitsSelectionInput,
} from "~/components/chat/TraitsPicker";
import { useMessages } from "gt-react";
import { EffortSlider, type EffortStop } from "./EffortSlider";

type SelectDescriptor = Extract<ProviderOptionDescriptor, { type: "select" }>;
type BooleanDescriptor = Extract<ProviderOptionDescriptor, { type: "boolean" }>;

const FOOTER_OPTION_IDS = new Set(["serviceTier", "fastMode", "ultracode"]);

function splitControls(
  selects: ReadonlyArray<SelectDescriptor>,
  toggles: ReadonlyArray<BooleanDescriptor>,
) {
  const columnSelects = selects.filter((d) => !FOOTER_OPTION_IDS.has(d.id));
  const columnToggles = toggles.filter((d) => !FOOTER_OPTION_IDS.has(d.id));
  const all = [
    ...columnSelects.map((descriptor) => ({ kind: "select" as const, descriptor })),
    ...columnToggles.map((descriptor) => ({ kind: "boolean" as const, descriptor })),
  ];
  const effort = all.find((c) => isReasoningControl(c.descriptor)) ?? null;
  const others = all.filter((c) => c !== effort);
  return { effort, others };
}

export function ForkEffortBar(props: { traits: TraitsSelectionInput | null }) {
  if (!props.traits) return null;
  return <ForkEffortBarInner traits={props.traits} />;
}

function ForkEffortBarInner(props: { traits: TraitsSelectionInput }) {
  const messages = useMessages();
  const traits = useTraitsSelection(props.traits);
  const { effort } = splitControls(traits.selectDescriptors, traits.booleanDescriptors);

  if (traits.modelIsUnavailable || !effort) {
    return null;
  }

  const locked =
    effort?.kind === "select" &&
    traits.ultrathinkPromptControlled &&
    effort.descriptor === traits.primarySelectDescriptor;

  let effortStops: EffortStop[] = [];
  let selectedIndex = 0;
  let onSelectIndex = (_index: number) => {};

  if (effort?.kind === "select") {
    const choices = selectableProviderOptionChoices(effort.descriptor);
    const currentVal = traits.selectValue(effort.descriptor);
    effortStops = choices.map((c) => ({
      id: c.id,
      label: c.label,
      description: c.description,
      isDefault: c.isDefault,
    }));
    const idx = choices.findIndex((c) => c.id === currentVal);
    selectedIndex = idx >= 0 ? idx : 0;
    onSelectIndex = (nextIdx) => {
      const choice = choices[nextIdx];
      if (choice) traits.changeSelect(effort.descriptor, choice.id);
    };
  } else if (effort?.kind === "boolean") {
    effortStops = [
      { id: "off", label: "Off", isDefault: effort.descriptor.currentValue !== true },
      { id: "on", label: "On", isDefault: effort.descriptor.currentValue === true },
    ];
    selectedIndex = effort.descriptor.currentValue === true ? 1 : 0;
    onSelectIndex = (nextIdx) => {
      traits.changeBoolean(effort.descriptor.id, nextIdx === 1);
    };
  }

  return (
    <>
      {effort && effortStops.length > 0 ? (
        <div data-fork-mp="effort-bar" data-fork-effort-bar="true">
          <EffortSlider
            key={`${props.traits.instanceId ?? ""}:${props.traits.model ?? ""}:${effortStops.length}`}
            label="Effort"
            stops={effortStops}
            selectedIndex={selectedIndex}
            disabled={locked}
            lockedNote={locked ? messages(ULTRATHINK_IN_BODY_NOTE) : undefined}
            onSelectIndex={onSelectIndex}
          />
        </div>
      ) : null}
    </>
  );
}

/** The model's other options as bare toggles for the shared toggle line: no name or icon. */
export function ForkExtraOptions(props: { traits: TraitsSelectionInput }) {
  const traits = useTraitsSelection(props.traits);
  const { others } = splitControls(traits.selectDescriptors, traits.booleanDescriptors);
  if (traits.modelIsUnavailable) return null;
  return others.map((control) => {
    if (control.kind === "boolean") {
      const on = control.descriptor.currentValue === true;
      return (
        <div key={control.descriptor.id} data-fork-mp="segmented">
          <button
            type="button"
            aria-pressed={on}
            data-checked={on || undefined}
            data-fork-mp="segment"
            onClick={() => traits.changeBoolean(control.descriptor.id, !on)}
          >
            {control.descriptor.label}
          </button>
        </div>
      );
    }
    const descriptor = control.descriptor;
    return (
      <div
        key={descriptor.id}
        role="radiogroup"
        aria-label={descriptor.label}
        data-fork-mp="segmented"
      >
        {selectableProviderOptionChoices(descriptor).map((option) => {
          const selected = option.id === traits.selectValue(descriptor);
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={selected}
              data-checked={selected || undefined}
              data-fork-mp="segment"
              onClick={() => traits.changeSelect(descriptor, option.id)}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    );
  });
}
