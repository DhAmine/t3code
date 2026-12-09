// Fork: the Jira board page (src/fork/jira-board).
import { createFileRoute } from "@tanstack/react-router";

import { JiraBoardPage, jiraBoardSearchFromUrl } from "../fork/jira-board/JiraBoardPage";

export const Route = createFileRoute("/_chat/jira")({
  validateSearch: jiraBoardSearchFromUrl,
  component: JiraBoardPage,
});
