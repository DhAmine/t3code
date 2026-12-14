// Fork: Jira's issue type and priority icons, loaded from the Jira site; until they load, or for
// sample data, marks drawn after the icons Jira itself shows (a coloured
// square per type, coloured chevrons per priority). Unknown names fall back to a neutral mark.
import type { IssueState } from "@t3tools/contracts";

import { useState } from "react";

import { Badge } from "~/components/ui/badge";
import { cn } from "~/lib/utils";

import { figmaIcon } from "../icons/figmaIcon";
import typeBug from "../icons/figma/type-bug.svg?raw";
import typeIncident from "../icons/figma/type-incident.svg?raw";
import typeStory from "../icons/figma/type-story.svg?raw";
import priorityHighest from "../icons/figma/priority-highest.svg?raw";
import priorityMedium from "../icons/figma/priority-medium.svg?raw";

import { stageOf, type JiraStage } from "./jiraBoard.logic";

type Glyph = { readonly fill: string; readonly path: string };

const CHECK = "M4.5 8.2 6.9 10.6 11.5 5.6";
const TYPES: ReadonlyArray<readonly [RegExp, Glyph]> = [
  [/sub-?task/i, { fill: "#4BADE8", path: "M5 5h4.5v4.5H5zM6.5 6.5H11V11H6.5z" }],
  [
    /bug|defect|incident/i,
    { fill: "#E5493A", path: "M8 5.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6z" },
  ],
  [/story/i, { fill: "#63BA3C", path: "M5.5 4.5h5v7L8 9.6l-2.5 1.9z" }],
  [/epic/i, { fill: "#904EE2", path: "M9 3.8 5.2 8.6h2.6L7 12.2l3.8-4.8H8.2z" }],
  [/feature|improvement|enhancement/i, { fill: "#63BA3C", path: "M8 4.8v6.4M4.8 8h6.4" }],
  [/task|chore/i, { fill: "#4BADE8", path: CHECK }],
];
const FALLBACK_TYPE: Glyph = {
  fill: "#8590A2",
  path: "M8 6.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z",
};

/** The design's own type glyphs, tinted by status token; they win over Jira's site icons. */
const DESIGN_TYPES: ReadonlyArray<readonly [RegExp, ReturnType<typeof figmaIcon>, string]> = [
  [/bug|defect/i, figmaIcon("JiraTypeBug", typeBug), "text-status-danger"],
  [/incident/i, figmaIcon("JiraTypeIncident", typeIncident), "text-status-danger"],
  [/story/i, figmaIcon("JiraTypeStory", typeStory), "text-status-success"],
];

/** The design draws only these priorities; the rest keep Jira's marks. */
const DESIGN_PRIORITIES: ReadonlyArray<readonly [RegExp, ReturnType<typeof figmaIcon>]> = [
  [/highest|blocker|critical|urgent/i, figmaIcon("JiraPriorityHighest", priorityHighest)],
  [/^(medium|normal)$/i, figmaIcon("JiraPriorityMedium", priorityMedium)],
];

function typeGlyph(name: string): Glyph {
  return TYPES.find(([pattern]) => pattern.test(name))?.[1] ?? FALLBACK_TYPE;
}

/** Stroked glyphs (check, plus) are drawn as lines; the rest are filled shapes. */
const STROKED = new Set([CHECK, "M8 4.8v6.4M4.8 8h6.4"]);

/**
 * Jira's own icon from its site when there is one; the drawn mark while it is missing or when the
 * image fails, so a row never shows a broken image.
 */
function JiraSiteIcon({
  iconUrl,
  label,
  className,
  fallback,
}: {
  iconUrl: string | undefined;
  label: string;
  className: string | undefined;
  fallback: React.ReactNode;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (!iconUrl || failedUrl === iconUrl) return fallback;
  return (
    <img
      src={iconUrl}
      alt={label}
      width={16}
      height={16}
      loading="lazy"
      referrerPolicy="no-referrer"
      className={cn("size-4 shrink-0", className)}
      onError={() => setFailedUrl(iconUrl)}
    />
  );
}

export function JiraIssueTypeIcon({
  name,
  iconUrl,
  className,
}: {
  name: string;
  iconUrl?: string | undefined;
  className?: string;
}) {
  const design = DESIGN_TYPES.find(([pattern]) => pattern.test(name));
  if (design) {
    const [, Glyph, tone] = design;
    return (
      <Glyph role="img" aria-label={name} className={cn("size-4 shrink-0", tone, className)} />
    );
  }
  return (
    <JiraSiteIcon
      iconUrl={iconUrl}
      label={name}
      className={className}
      fallback={<DrawnTypeIcon name={name} className={className} />}
    />
  );
}

function DrawnTypeIcon({ name, className }: { name: string; className?: string | undefined }) {
  const glyph = typeGlyph(name);
  const stroked = STROKED.has(glyph.path);
  return (
    <svg
      viewBox="0 0 16 16"
      role="img"
      aria-label={name}
      className={cn("size-4 shrink-0", className)}
    >
      <rect width="16" height="16" rx="3" fill={glyph.fill} />
      <path
        d={glyph.path}
        fill={stroked ? "none" : "#fff"}
        stroke={stroked ? "#fff" : "none"}
        strokeWidth={stroked ? 1.8 : 0}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

type PriorityMark = { readonly color: string; readonly paths: ReadonlyArray<string> };

const UP = "M4 9.5 8 5.5l4 4";
const DOWN = "M4 6.5 8 10.5l4-4";
const PRIORITIES: ReadonlyArray<readonly [RegExp, PriorityMark]> = [
  [
    /highest|blocker|critical|urgent/i,
    { color: "#CD1317", paths: ["M4 7.5 8 3.5l4 4", "M4 12 8 8l4 4"] },
  ],
  [/high|major/i, { color: "#E9494A", paths: [UP] }],
  [/medium|normal/i, { color: "#E97F33", paths: ["M4 6.5h8", "M4 9.5h8"] }],
  [/lowest|trivial/i, { color: "#0065FF", paths: ["M4 4 8 8l4-4", "M4 8.5 8 12.5l4-4"] }],
  [/low|minor/i, { color: "#2684FF", paths: [DOWN] }],
];

/** Jira's priority mark, or nothing for a priority it does not ship. */
export function JiraPriorityIcon({
  name,
  iconUrl,
  className,
}: {
  name: string;
  iconUrl?: string | undefined;
  className?: string;
}) {
  const Design = DESIGN_PRIORITIES.find(([pattern]) => pattern.test(name))?.[1];
  if (Design) {
    return (
      <Design
        role="img"
        aria-label={`${name} priority`}
        className={cn("size-4 shrink-0", className)}
      />
    );
  }
  return (
    <JiraSiteIcon
      iconUrl={iconUrl}
      label={`${name} priority`}
      className={className}
      fallback={<DrawnPriorityIcon name={name} className={className} />}
    />
  );
}

function DrawnPriorityIcon({ name, className }: { name: string; className?: string | undefined }) {
  const mark = PRIORITIES.find(([pattern]) => pattern.test(name))?.[1];
  if (!mark) return null;
  return (
    <svg
      viewBox="0 0 16 16"
      role="img"
      aria-label={`${name} priority`}
      className={cn("size-4 shrink-0", className)}
      fill="none"
      stroke={mark.color}
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {mark.paths.map((path) => (
        <path key={path} d={path} />
      ))}
    </svg>
  );
}

const STAGE_TONE = {
  todo: "neutral",
  "in-progress": "progress",
  done: "success",
} as const satisfies Record<JiraStage, string>;

/** The status in the design's tones: neutral to do, violet in progress, green done. */
export function JiraStatusPill({
  state,
  className,
}: {
  state: Pick<IssueState, "name" | "category" | "stage">;
  className?: string;
}) {
  return (
    <Badge
      variant={STAGE_TONE[stageOf(state as IssueState)]}
      className={cn("max-w-44", className)}
      title={state.name}
    >
      <span className="min-w-0 truncate">{state.name}</span>
    </Badge>
  );
}
