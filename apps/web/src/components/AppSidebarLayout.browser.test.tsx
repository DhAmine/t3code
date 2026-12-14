import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { page, userEvent } from "vite-plus/test/browser";
import { describe, expect, it, vi } from "vite-plus/test";

import "~/index.css";

import { render } from "../../test/render";
import { SidebarFooter, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "./ui/sidebar";
import { __setClientSettingsForTests } from "../hooks/useSettings";

vi.mock(import("../state/server"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  const { compileResolvedKeybindingsConfig } = await import("@t3tools/shared/keybindings");
  const keybindings = compileResolvedKeybindingsConfig([
    { key: "mod+b", command: "sidebar.toggle", when: "!terminalFocus" },
  ]);
  return { ...actual, primaryServerKeybindingsAtom: Atom.make(keybindings) };
});
// The thread list needs live environments; the shortcut lives in the shell around it.
vi.mock(import("./Sidebar"), () => ({ default: (() => null) as never }));

import { AppSidebarLayout } from "./AppSidebarLayout";
import { useSettingsNav } from "../fork/shell/settingsNav";

function SettingsNavProbe() {
  return <p data-testid="settings-nav">{useSettingsNav().open ? "open" : "closed"}</p>;
}

function createShellRouter() {
  const rootRoute = createRootRoute({
    component: () => (
      <AppSidebarLayout>
        <Outlet />
      </AppSidebarLayout>
    ),
  });
  return createRouter({
    routeTree: rootRoute.addChildren([
      createRoute({ getParentRoute: () => rootRoute, path: "/", component: () => <p>Threads</p> }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/settings",
        component: SettingsNavProbe,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
}

describe("settings nav", () => {
  it("opens on each entry and toggles apart from the thread sidebar", async () => {
    await page.viewport(1280, 800);
    localStorage.removeItem("chat_thread_sidebar_open");
    const router = createShellRouter();
    await using screen = await render(<RouterProvider router={router} />, { router: false });
    const wrapper = screen.container.querySelector('[data-slot="sidebar-wrapper"]')!;
    const trigger = screen.getByRole("button", { name: "Toggle main sidebar" });

    await userEvent.click(trigger);
    await vi.waitFor(() => expect(wrapper.getAttribute("data-sidebar-state")).toBe("collapsed"));

    await router.navigate({ to: "/settings" });
    await expect.element(screen.getByTestId("settings-nav")).toHaveTextContent("open");
    await expect.element(trigger).toHaveAttribute("aria-pressed", "true");

    await userEvent.click(trigger);
    await expect.element(screen.getByTestId("settings-nav")).toHaveTextContent("closed");
    expect(wrapper.getAttribute("data-sidebar-state")).toBe("collapsed");

    await router.navigate({ to: "/" });
    await expect.element(trigger).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(trigger);
    await vi.waitFor(() => expect(wrapper.getAttribute("data-sidebar-state")).toBe("expanded"));

    await router.navigate({ to: "/settings" });
    await expect.element(screen.getByTestId("settings-nav")).toHaveTextContent("open");
    await userEvent.click(trigger);
    await expect.element(screen.getByTestId("settings-nav")).toHaveTextContent("closed");
    await router.navigate({ to: "/" });
    expect(wrapper.getAttribute("data-sidebar-state")).toBe("expanded");
  });
});

describe("sidebar toggle shortcut", () => {
  it("leaves the key to a focused terminal when its rule excludes terminalFocus", async () => {
    await page.viewport(1280, 800);
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
    await using screen = await render(
      <AppSidebarLayout>
        <div data-terminal-owner="drawer">
          <textarea aria-label="Terminal input" />
        </div>
        <button type="button">Outside</button>
      </AppSidebarLayout>,
    );
    const wrapper = screen.container.querySelector('[data-slot="sidebar-wrapper"]')!;

    await userEvent.click(screen.getByRole("textbox", { name: "Terminal input" }));
    await userEvent.keyboard("{Control>}b{/Control}");
    expect(wrapper.getAttribute("data-sidebar-state")).toBe("expanded");

    await userEvent.click(screen.getByRole("button", { name: "Outside" }));
    await userEvent.keyboard("{Control>}b{/Control}");
    await vi.waitFor(() => expect(wrapper.getAttribute("data-sidebar-state")).toBe("collapsed"));
  });

  it("centres the sidebar toggle over the shortcut rail on Linux, and on the sidebar icon column on phones", async () => {
    await page.viewport(1280, 800);
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("Linux x86_64");
    document.documentElement.classList.add("wco");
    const previousFontSize = document.documentElement.style.fontSize;
    try {
      await using screen = await render(
        <AppSidebarLayout>
          <div className="fixed bottom-0 left-0 w-64">
            <SidebarFooter>
              <SidebarMenu className="flex-row items-center">
                <SidebarMenuItem>
                  <SidebarMenuButton aria-label="Settings" size="icon">
                    <svg className="size-4" data-testid="footer-icon" />
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarFooter>
          </div>
        </AppSidebarLayout>,
      );

      const triggerIcon = screen.container.querySelector<SVGElement>(
        '[data-sidebar="trigger"] svg',
      )!;
      const footerIcon = screen.container.querySelector<SVGElement>('[data-testid="footer-icon"]')!;
      const rail = screen.container.querySelector<HTMLElement>("[data-shortcut-rail]")!;

      for (const fontSize of [16, 18]) {
        document.documentElement.style.fontSize = `${fontSize}px`;
        await vi.waitFor(() => {
          const triggerRect = triggerIcon.getBoundingClientRect();
          const railRect = rail.getBoundingClientRect();
          expect(railRect.width).toBe(56);
          expect(triggerRect.left + triggerRect.width / 2).toBeCloseTo(
            railRect.left + railRect.width / 2,
            1,
          );
        });
      }

      document.documentElement.style.fontSize = "16px";
      await page.viewport(375, 800);
      await vi.waitFor(() => {
        const mobileTriggerRect = triggerIcon.getBoundingClientRect();
        const mobileFooterRect = footerIcon.getBoundingClientRect();
        expect(mobileTriggerRect.left + mobileTriggerRect.width / 2).toBeCloseTo(
          mobileFooterRect.left + mobileFooterRect.width / 2,
          1,
        );
      });
    } finally {
      document.documentElement.classList.remove("wco");
      document.documentElement.style.fontSize = previousFontSize;
    }
  });
});
