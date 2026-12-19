import { pullRequestFilterProjects } from "@t3tools/client-runtime/pull-request-project-filter";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import {
  ISSUE_LIST_MAX_EXCLUDED_PROJECTS,
  type EnvironmentId,
  type IssueListInput,
  type IssueListProjectError,
  type IssueListResult,
  type IssueTrackerSummary,
  type ProjectId,
} from "@t3tools/contracts";
import type { IssueListTarget } from "@t3tools/client-runtime/state/issues";

import { trackerInIssueSource } from "~/fork/issues/IssueSourceSwitch";
import { boundIssueFilterText } from "./issueListPreferences";
import type { IssuesSearch } from "./IssuesPage";

export type IssuesPageSource = "github" | "linear";

const LINEAR_ISSUE_HOST = "linear.app";

// The router reads a bare `key=42` as a number.
const bounded = (value: unknown): string | undefined => {
  const text = typeof value === "number" ? String(value) : value;
  const trimmed = typeof text === "string" ? text.trim() : "";
  return trimmed ? boundIssueFilterText(trimmed) || undefined : undefined;
};

const labels = (raw: unknown): ReadonlyArray<string> | undefined => {
  const names = (Array.isArray(raw) ? raw : [raw]).flatMap((name) => bounded(name) ?? []);
  return names.length === 0 ? undefined : names.slice(0, 20);
};

const projectPairs = (raw: unknown): IssuesSearch["hideProjects"] => {
  const pairs = (Array.isArray(raw) ? raw : []).flatMap((pair) => {
    const environmentId = Array.isArray(pair) ? bounded(pair[0]) : undefined;
    const projectId = Array.isArray(pair) ? bounded(pair[1]) : undefined;
    return environmentId && projectId
      ? [[environmentId as EnvironmentId, projectId as ProjectId] as const]
      : [];
  });
  return pairs.length === 0 ? undefined : pairs.slice(0, ISSUE_LIST_MAX_EXCLUDED_PROJECTS);
};

// Every optional key is an own key, even when undefined: the router lays these over the parent
// route's unvalidated search, where a key left out would keep its raw value.
export const issuesSearchFromUrl = (raw: Record<string, unknown>): IssuesSearch => ({
  source: raw.source === "linear" ? "linear" : raw.source === "github" ? "github" : undefined,
  team: bounded(raw.team),
  who:
    raw.who === "assigned" || raw.who === "authored" || raw.who === "mentioned" ? raw.who : "all",
  status: raw.status === "closed" || raw.status === "all" ? raw.status : "open",
  hideProjects: projectPairs(raw.hideProjects),
  host: bounded(raw.host),
  q: bounded(raw.q),
  label: labels(raw.label),
  assignee: bounded(raw.assignee),
  order: raw.order === "created" ? "created" : undefined,
  view: raw.view === "list" ? "list" : raw.view === "board" ? "board" : undefined,
  selectedEnvironmentId: bounded(raw.selectedEnvironmentId) as EnvironmentId | undefined,
  selectedProjectId: bounded(raw.selectedProjectId) as ProjectId | undefined,
  selectedHost: bounded(raw.selectedHost),
  tracker: bounded(raw.tracker),
  scope: bounded(raw.scope),
  key: bounded(raw.key),
});

/**
 * One choice per project: projects on one repository can read different Linear teams. Scratch
 * projects stay, since Settings can bind one to a Linear team.
 */
export const issueFilterProjects = (
  projects: ReadonlyArray<EnvironmentProject>,
  environmentLabels: ReadonlyMap<EnvironmentId, string>,
) =>
  pullRequestFilterProjects(
    projects.map((project) => ({ ...project, repositoryIdentity: null })),
    environmentLabels,
  );

/** The same key as `pullRequestProjectKey`. */
const projectKey = (project: { readonly id: ProjectId; readonly environmentId: EnvironmentId }) =>
  JSON.stringify([project.environmentId, project.id]);

export const issueProjectKeys = (pairs: IssuesSearch["hideProjects"]): ReadonlySet<string> =>
  new Set((pairs ?? []).map((pair) => JSON.stringify(pair)));

function gitHostsForProjects(
  visible: ReadonlyArray<Pick<EnvironmentProject, "repositoryIdentity">>,
): { readonly resolved: boolean; readonly hosts: ReadonlySet<string> } {
  const hosts = new Set<string>();
  if (visible.length === 0) return { resolved: false, hosts };
  let resolved = true;
  for (const project of visible) {
    if (project.repositoryIdentity == null) {
      resolved = false;
      continue;
    }
    for (const binding of sourceControlClients.issueBindings(project.repositoryIdentity)) {
      if (trackerInIssueSource(binding.tracker, "github")) {
        hosts.add(binding.host.toLowerCase());
      }
    }
  }
  return { resolved, hosts };
}

/** The tab the URL names, directly or through a deep-linked issue's tracker. */
export function requestedIssueSource(
  search: Pick<IssuesSearch, "source" | "tracker">,
): IssuesPageSource | undefined {
  if (search.source !== undefined) return search.source;
  if (search.tracker === undefined || search.tracker === "jira") return undefined;
  return trackerInIssueSource(search.tracker, "linear") ? "linear" : "github";
}

/** Defaults to a non-Jira source the workspace actually has when the URL did not name one. */
export function resolveIssuesPageSource(
  requested: IssuesPageSource | undefined,
  trackers: ReadonlyArray<Pick<IssueTrackerSummary, "tracker">>,
): IssuesPageSource {
  if (requested !== undefined) return requested;
  const hasGithub = trackers.some((tracker) => trackerInIssueSource(tracker.tracker, "github"));
  const hasLinear = trackers.some((tracker) => trackerInIssueSource(tracker.tracker, "linear"));
  return !hasGithub && hasLinear ? "linear" : "github";
}

/**
 * Whether a project-level list error belongs on `source`: drops errors attributable to another
 * tab and keeps errors belonging to `source` or whose tracker cannot be determined.
 */
export function errorMatchesIssueSource(
  error: IssueListProjectError,
  answer: Pick<IssueListResult, "scopes" | "trackers">,
  project: Pick<EnvironmentProject, "title" | "repositoryIdentity"> | undefined,
  source: IssuesPageSource,
): boolean {
  const inSource = (tracker: string) => trackerInIssueSource(tracker, source);
  const projectScopes = (answer.scopes ?? []).filter(
    (scope) => scope.projectId === error.projectId,
  );
  if (projectScopes.length > 0) {
    const exactMatch =
      project !== undefined && error.projectTitle !== project.title
        ? projectScopes.filter(
            (scope) => error.projectTitle === `${project.title} (${scope.scope})`,
          )
        : [];
    const matched =
      exactMatch.length > 0
        ? exactMatch
        : project !== undefined && error.projectTitle === project.title
          ? []
          : projectScopes.filter((scope) => error.projectTitle.endsWith(` (${scope.scope})`));
    const candidates = matched.length > 0 ? matched : projectScopes;
    return candidates.some((scope) => inSource(scope.tracker));
  }
  if (
    answer.trackers.length > 0 &&
    answer.trackers.every((tracker) => !inSource(tracker.tracker))
  ) {
    return false;
  }
  if (project?.repositoryIdentity != null && error.projectTitle !== project.title) {
    const matched = sourceControlClients
      .issueBindings(project.repositoryIdentity)
      .filter((binding) => error.projectTitle === `${project.title} (${binding.scope})`);
    if (matched.length > 0) return matched.some((binding) => inSource(binding.tracker));
  }
  return true;
}

/**
 * Each environment leaves out its hidden projects, named from the saved pairs so a listing sent
 * before the project list loads still leaves them out. One with every project hidden is not read.
 * Narrows `host` when the tab maps to a single known host without risking dropped issues.
 */
export function issueListTargets(
  environmentIds: ReadonlyArray<EnvironmentId>,
  projects: ReadonlyArray<{
    readonly id: ProjectId;
    readonly environmentId: EnvironmentId;
    readonly repositoryIdentity?: EnvironmentProject["repositoryIdentity"];
  }>,
  hidden: IssuesSearch["hideProjects"],
  input: IssueListInput,
  source?: IssuesPageSource,
): ReadonlyArray<IssueListTarget> {
  if (!hidden?.length) return environmentIds.map((environmentId) => ({ environmentId, input }));
  const keys = issueProjectKeys(hidden);
  const entries = environmentIds.flatMap((environmentId) => {
    const own = projects.filter((project) => project.environmentId === environmentId);
    if (own.length > 0 && own.every((project) => keys.has(projectKey(project)))) return [];
    const visible = own.filter((project) => !keys.has(projectKey(project)));
    const excludeProjectIds = (
      own.length > 0
        ? own.filter((project) => keys.has(projectKey(project))).map((project) => project.id)
        : hidden
            .filter(([environment]) => environment === environmentId)
            .map(([, projectId]) => projectId)
    ).slice(0, ISSUE_LIST_MAX_EXCLUDED_PROJECTS);
    return [{ environmentId, excludeProjectIds, git: gitHostsForProjects(visible) }];
  });

  const anyKnownGitHost = entries.some((entry) => entry.git.hosts.size > 0);
  const allResolvedWithoutGitHosts =
    entries.length > 0 &&
    entries.every((entry) => entry.git.resolved && entry.git.hosts.size === 0);

  return entries.map(({ environmentId, excludeProjectIds, git }) => {
    let host = input.host;
    if (host === undefined) {
      if (source === "linear") {
        host = LINEAR_ISSUE_HOST;
      } else if (source === "github" || (source === undefined && anyKnownGitHost)) {
        if (git.resolved && git.hosts.size === 1) host = [...git.hosts][0];
      } else if (source === undefined && allResolvedWithoutGitHosts) {
        host = LINEAR_ISSUE_HOST;
      }
    }
    const targetInput: IssueListInput = {
      ...input,
      ...(excludeProjectIds.length ? { excludeProjectIds } : {}),
      ...(host === undefined ? {} : { host }),
    };
    return { environmentId, input: targetInput };
  });
}
