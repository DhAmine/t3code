import { selectableProviderOptionChoices } from "@t3tools/client-runtime/model-traits";
import { ZapIcon } from "lucide-react";
import { useTraitsSelection, type TraitsSelectionInput } from "~/components/chat/TraitsPicker";

/** Speed as one lightning toggle: outlined when standard, filled when fast. */
export function ForkFastToggle(props: { traits: TraitsSelectionInput }) {
  const traits = useTraitsSelection(props.traits);
  if (traits.modelIsUnavailable) return null;

  const speedSelect = traits.selectDescriptors.find((d) => d.id === "serviceTier");
  const fastToggle = traits.booleanDescriptors.find((d) => d.id === "fastMode");

  let on = false;
  let label = "Fast";
  let toggle: (() => void) | null = null;

  if (speedSelect) {
    const choices = selectableProviderOptionChoices(speedSelect);
    const standard = choices.find((c) => c.isDefault) ?? choices[0];
    const current = traits.selectValue(speedSelect);
    // Tiers past Fast (such as Ultrafast) are cycled through before returning to standard.
    const index = choices.findIndex((c) => c.id === current);
    const next = choices[(index + 1) % choices.length];
    on = current !== standard?.id;
    label = (on ? choices[index]?.label : choices.find((c) => c !== standard)?.label) ?? label;
    toggle = () => {
      if (next) traits.changeSelect(speedSelect, next.id);
    };
  } else if (fastToggle) {
    on = fastToggle.currentValue === true;
    label = fastToggle.label;
    toggle = () => traits.changeBoolean(fastToggle.id, !on);
  }

  if (!toggle) return null;
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      data-checked={on || undefined}
      data-fork-mp="fast-toggle"
      onClick={toggle}
    >
      <ZapIcon aria-hidden="true" />
    </button>
  );
}
