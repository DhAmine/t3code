import type { IssueState } from "@t3tools/contracts";

import { stageOf } from "../jira-board/jiraBoard.logic";

export type IssueStatusTone = "neutral" | "info" | "progress" | "warning" | "danger" | "success";

// Workflow words read the same across trackers, so the pill keeps its colour when a board moves
// between Jira, Linear and GitHub statuses.
const BACKLOG = /backlog|icebox|parked|someday/i;
const BLOCKED = /block|hold|wait|stuck|impediment/i;
const REVIEW = /review|approv|feedback/i;
const PROGRESS = /progress|doing|develop|started|working|implementation/i;
const TESTING = /dev.*test|qa|functional|test|verif/i;
const TODO = /^(to ?do|open|new|selected|ready|planned|triage)/i;

export function issueStatusTone(
  state: Pick<IssueState, "category" | "name" | "stage" | "closeReason">,
): IssueStatusTone {
  const name = state.name.trim();
  if (state.category === "closed") {
    return state.closeReason !== undefined && state.closeReason !== "completed"
      ? "neutral"
      : "success";
  }
  if (BACKLOG.test(name)) return "neutral";
  if (BLOCKED.test(name)) return "danger";
  if (REVIEW.test(name)) return "warning";
  if (PROGRESS.test(name)) return "progress";
  if (TESTING.test(name)) return "info";
  if (TODO.test(name)) return "info";
  const stage = stageOf(state as IssueState);
  if (stage === "done") return "success";
  if (stage === "in-progress") return "progress";
  return "info";
}

const TEXT_TONE: Record<IssueStatusTone, string> = {
  neutral: "text-muted-foreground",
  info: "text-info-foreground",
  progress: "text-status-progress",
  warning: "text-status-warning",
  danger: "text-status-danger",
  success: "text-status-success",
};

export function issueStatusTextTone(
  state: Pick<IssueState, "category" | "name" | "stage" | "closeReason">,
): string {
  return TEXT_TONE[issueStatusTone(state)];
}
