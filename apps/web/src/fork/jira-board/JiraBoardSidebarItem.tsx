// Fork: the sidebar footer button that opens the Jira board. Shown wherever the Issues button is.
import { useNavigate } from "@tanstack/react-router";

import { JiraIcon } from "~/components/Icons";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { SidebarMenuButton, SidebarMenuItem, useSidebarMobile } from "~/components/ui/sidebar";

export function JiraBoardSidebarItem() {
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const label = "Jira board";
  return (
    <SidebarMenuItem className="shrink-0">
      <SharedTooltipTrigger
        render={
          <SidebarMenuButton
            aria-label={label}
            size="icon"
            onClick={() => {
              if (isMobile) setOpenMobile(false);
              void navigate({ to: "/jira" });
            }}
          >
            <JiraIcon className="size-3.5" />
          </SidebarMenuButton>
        }
        label={label}
      />
    </SidebarMenuItem>
  );
}
