import type { OrchestrationV2TurnItem } from "@t3tools/contracts";
import { T } from "gt-react";

import "./imageGeneration.css";

type DynamicToolItem = Extract<OrchestrationV2TurnItem, { type: "dynamic_tool" }>;

// Codex projects its native imageGeneration item as `image_gen.imagegen`; OpenCode keeps its tool name.
const IMAGE_GENERATION_TOOLS = new Set(["image_gen.imagegen", "experimental_image_generate"]);

function stringInput(input: unknown, key: string): string | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const value = (input as Record<string, unknown>)[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function generatingImage(item: OrchestrationV2TurnItem | undefined) {
  if (item?.type !== "dynamic_tool" || item.toolName === null) return undefined;
  if (!IMAGE_GENERATION_TOOLS.has(item.toolName)) return undefined;
  if (item.status !== "pending" && item.status !== "running") return undefined;
  return item;
}

/** Placeholder shown while a model generates an image; the result lands in the reply. */
export function ImageGenerationCard({ item }: { item: DynamicToolItem }) {
  const prompt = stringInput(item.input, "prompt");
  const size = stringInput(item.input, "size")?.replace(/x/i, " × ");
  return (
    <div className="flex w-52 flex-col gap-2.5 px-0.5 py-1" data-image-generation>
      <div
        className="relative aspect-square w-full overflow-hidden rounded-xl bg-muted"
        aria-hidden
      >
        <span className="absolute inset-0.5" data-ig="dots" />
        <span className="absolute inset-0.5" data-ig="glow" />
        {size ? (
          <span className="absolute top-2 right-2 rounded-full bg-background/70 px-1.5 py-0.5 font-mono text-2xs text-muted-foreground backdrop-blur-sm">
            {size}
          </span>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="w-fit text-ui font-medium" data-ig="label">
          <T>Generating image</T>
        </span>
        {prompt ? (
          <span className="line-clamp-2 text-xs text-muted-foreground">“{prompt}”</span>
        ) : null}
      </div>
    </div>
  );
}
