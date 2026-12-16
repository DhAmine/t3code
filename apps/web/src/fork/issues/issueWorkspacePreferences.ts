// Fork: remembers each issue tab's layout and selected project between visits.
import type { IssueSource } from "./IssueSourceSwitch";

export type IssueWorkspaceView = "board" | "list";

export interface IssueWorkspacePreferences {
  readonly view?: IssueWorkspaceView | undefined;
  readonly project?: string | undefined;
}

const STORAGE_KEY = "t3.issues.workspace";
const PROJECT_MAX = 300;

interface StoredPreferences {
  github?: IssueWorkspacePreferences;
  linear?: IssueWorkspacePreferences;
  jira?: IssueWorkspacePreferences;
}

function normalize(preferences: unknown): IssueWorkspacePreferences {
  if (preferences === null || typeof preferences !== "object") return {};
  const raw = preferences as Record<string, unknown>;
  const view = raw.view === "board" || raw.view === "list" ? raw.view : undefined;
  const project =
    typeof raw.project === "string" && raw.project.trim().length > 0
      ? raw.project.trim().slice(0, PROJECT_MAX)
      : undefined;
  return {
    ...(view ? { view } : {}),
    ...(project ? { project } : {}),
  };
}

function storage(): Pick<Storage, "getItem" | "setItem"> | undefined {
  return typeof window === "undefined" ? undefined : window.localStorage;
}

function readStored(): StoredPreferences {
  try {
    const raw = storage()?.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== "object") return {};
    const record = parsed as Record<string, unknown>;
    return {
      github: normalize(record.github),
      linear: normalize(record.linear),
      jira: normalize(record.jira),
    };
  } catch {
    return {};
  }
}

export function readIssueWorkspacePreferences(source: IssueSource): IssueWorkspacePreferences {
  return normalize(readStored()[source]);
}

/** Merges a patch into the source's saved preferences; undefined clears the field. */
export function writeIssueWorkspacePreferences(
  source: IssueSource,
  patch: Partial<IssueWorkspacePreferences>,
): IssueWorkspacePreferences {
  const current = readIssueWorkspacePreferences(source);
  const next = normalize({
    ...current,
    ...(Object.hasOwn(patch, "view") ? { view: patch.view } : {}),
    ...(Object.hasOwn(patch, "project") ? { project: patch.project } : {}),
  });
  try {
    const stored = readStored();
    stored[source] = next;
    storage()?.setItem(STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // Storage can be full or forbidden; the page still works with defaults.
  }
  return next;
}
