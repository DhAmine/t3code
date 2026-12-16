import { describe, expect, it } from "vite-plus/test";
import {
  EnvironmentId,
  IssueTrackerKind,
  ProjectId,
  SourceControlProviderKind,
} from "@t3tools/contracts";

import {
  errorMatchesIssueSource,
  issueListTargets,
  issuesSearchFromUrl,
  requestedIssueSource,
  resolveIssuesPageSource,
} from "./issuesSearch.logic";

const githubRepo = (host: string, slug: string) => ({
  provider: SourceControlProviderKind.make("github"),
  canonicalKey: `${host}/${slug}`,
  displayName: slug,
  webUrl: `https://${host}/${slug}`,
  locator: {
    source: "git-remote" as const,
    remoteName: "origin",
    remoteUrl: `https://${host}/${slug}.git`,
  },
});

describe("issueListTargets", () => {
  it("leaves hidden projects out and skips an environment with every project hidden", () => {
    const laptop = EnvironmentId.make("laptop");
    const vps = EnvironmentId.make("vps");
    const projects = [
      { environmentId: laptop, id: ProjectId.make("web") },
      { environmentId: laptop, id: ProjectId.make("api") },
      { environmentId: vps, id: ProjectId.make("docs") },
    ];
    const input = { state: "open" } as const;
    const hidden = [
      [laptop, ProjectId.make("api")],
      [laptop, ProjectId.make("removed")],
      [vps, ProjectId.make("docs")],
    ] as const;
    expect(issueListTargets([laptop, vps], projects, hidden, input)).toEqual([
      { environmentId: laptop, input: { state: "open", excludeProjectIds: ["api"] } },
    ]);
    // Before the project list loads, the saved choice still leaves its projects out.
    expect(issueListTargets([laptop, vps], [], hidden, input)).toEqual([
      { environmentId: laptop, input: { state: "open", excludeProjectIds: ["api", "removed"] } },
      { environmentId: vps, input: { state: "open", excludeProjectIds: ["docs"] } },
    ]);
    expect(issueListTargets([laptop, vps], projects, undefined, input)).toEqual([
      { environmentId: laptop, input },
      { environmentId: vps, input },
    ]);
  });

  it("narrows host per tab only when a single host covers everything the tab shows", () => {
    const env = EnvironmentId.make("env-1");
    const input = { state: "open" } as const;
    const singleGithub = [
      {
        environmentId: env,
        id: ProjectId.make("web"),
        repositoryIdentity: githubRepo("github.com", "acme/web"),
      },
    ];
    const multiHost = [
      ...singleGithub,
      {
        environmentId: env,
        id: ProjectId.make("corp"),
        repositoryIdentity: githubRepo("ghe.corp.com", "acme/corp"),
      },
    ];
    const withUnresolved = [
      ...singleGithub,
      { environmentId: env, id: ProjectId.make("scratch"), repositoryIdentity: null },
    ];

    expect(issueListTargets([env], multiHost, undefined, input, "linear")).toEqual([
      { environmentId: env, input: { state: "open", host: "linear.app" } },
    ]);
    expect(issueListTargets([env], singleGithub, undefined, input, "github")).toEqual([
      { environmentId: env, input: { state: "open", host: "github.com" } },
    ]);
    expect(issueListTargets([env], multiHost, undefined, input, "github")).toEqual([
      { environmentId: env, input },
    ]);
    expect(issueListTargets([env], withUnresolved, undefined, input, "github")).toEqual([
      { environmentId: env, input },
    ]);
  });
});

describe("errorMatchesIssueSource", () => {
  const webId = ProjectId.make("web");
  const notesId = ProjectId.make("notes");
  const github = IssueTrackerKind.make("github");
  const linear = IssueTrackerKind.make("linear");
  const jira = IssueTrackerKind.make("jira");

  it("drops errors attributed to another tab and keeps tab and unattributable errors", () => {
    const answer = {
      trackers: [
        {
          tracker: github,
          host: "github.com",
          projectCount: 1,
          configured: true,
          capabilities: null,
          detail: null,
        },
        {
          tracker: linear,
          host: "linear.app",
          projectCount: 2,
          configured: true,
          capabilities: null,
          detail: null,
        },
        {
          tracker: jira,
          host: "acme.atlassian.net",
          projectCount: 1,
          configured: true,
          capabilities: null,
          detail: null,
        },
      ],
      scopes: [
        { projectId: webId, tracker: github, host: "github.com", scope: "acme/web" },
        { projectId: webId, tracker: linear, host: "linear.app", scope: "ENG" },
        { projectId: webId, tracker: jira, host: "acme.atlassian.net", scope: "PLAT" },
        { projectId: notesId, tracker: linear, host: "linear.app", scope: "OPS" },
      ],
    };
    const webProject = {
      title: "web",
      repositoryIdentity: githubRepo("github.com", "acme/web"),
    };
    const notesProject = { title: "notes", repositoryIdentity: null };

    expect(
      errorMatchesIssueSource(
        { projectId: webId, projectTitle: "web (ENG)", message: "Linear failed" },
        answer,
        webProject,
        "github",
      ),
    ).toBe(false);
    expect(
      errorMatchesIssueSource(
        { projectId: webId, projectTitle: "web (PLAT)", message: "Jira failed" },
        answer,
        webProject,
        "github",
      ),
    ).toBe(false);
    expect(
      errorMatchesIssueSource(
        { projectId: webId, projectTitle: "web (acme/web)", message: "GitHub failed" },
        answer,
        webProject,
        "github",
      ),
    ).toBe(true);
    expect(
      errorMatchesIssueSource(
        { projectId: notesId, projectTitle: "notes", message: "Linear failed" },
        answer,
        notesProject,
        "github",
      ),
    ).toBe(false);
    expect(
      errorMatchesIssueSource(
        { projectId: notesId, projectTitle: "notes", message: "Linear failed" },
        answer,
        notesProject,
        "linear",
      ),
    ).toBe(true);
    // Without scopes, an error whose tracker cannot be determined stays visible.
    expect(
      errorMatchesIssueSource(
        { projectId: notesId, projectTitle: "notes", message: "Unknown failure" },
        { trackers: answer.trackers },
        notesProject,
        "github",
      ),
    ).toBe(true);
  });
});

describe("issue source resolution", () => {
  const github = IssueTrackerKind.make("github");
  const linear = IssueTrackerKind.make("linear");
  const jira = IssueTrackerKind.make("jira");

  it("defaults to an available non-Jira source while honoring explicit URLs and deep links", () => {
    expect(issuesSearchFromUrl({ source: "github" }).source).toBe("github");
    expect(issuesSearchFromUrl({ source: "linear" }).source).toBe("linear");
    expect(issuesSearchFromUrl({}).source).toBeUndefined();
    expect(issuesSearchFromUrl({ view: "list" }).view).toBe("list");
    expect(issuesSearchFromUrl({ view: "board" }).view).toBe("board");
    expect(issuesSearchFromUrl({}).view).toBeUndefined();

    expect(requestedIssueSource({ source: undefined, tracker: "linear" })).toBe("linear");
    expect(requestedIssueSource({ source: undefined, tracker: "github" })).toBe("github");
    expect(requestedIssueSource({ source: undefined, tracker: "jira" })).toBeUndefined();

    expect(resolveIssuesPageSource(undefined, [{ tracker: linear }])).toBe("linear");
    expect(resolveIssuesPageSource(undefined, [{ tracker: linear }, { tracker: jira }])).toBe(
      "linear",
    );
    expect(resolveIssuesPageSource(undefined, [{ tracker: github }, { tracker: linear }])).toBe(
      "github",
    );
    expect(resolveIssuesPageSource(undefined, [{ tracker: jira }])).toBe("github");
    expect(resolveIssuesPageSource("github", [{ tracker: linear }])).toBe("github");
  });
});
