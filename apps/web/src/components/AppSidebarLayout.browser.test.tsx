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

import { act, render, stubGlobal } from "../../test/render";
import {
  SidebarFooter,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "./ui/sidebar";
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

describe("app frame", () => {
  function FramedPage() {
    return (
      <SidebarInset className="h-dvh min-h-0 overflow-hidden" data-testid="inset">
        <header data-chat-header="" className="h-[var(--workspace-topbar-height)] shrink-0" />
        <div className="flex-1" />
      </SidebarInset>
    );
  }

  it("insets the content by a gutter on the right and bottom from md up", async () => {
    await page.viewport(1280, 800);
    localStorage.removeItem("chat_thread_sidebar_open");
    await using screen = await render(
      <AppSidebarLayout>
        <FramedPage />
      </AppSidebarLayout>,
    );
    const wrapper = screen.container.querySelector<HTMLElement>('[data-slot="sidebar-wrapper"]')!;
    const inset = screen.container.querySelector<HTMLElement>('[data-slot="sidebar-inset"]')!;
    const sidebar = screen.container.querySelector<HTMLElement>(
      '[data-slot="sidebar"][data-side="left"] [data-slot="sidebar-container"]',
    )!;
    const expectFramed = () => {
      const rect = inset.getBoundingClientRect();
      expect(rect.right).toBe(1280 - 8);
      expect(rect.bottom).toBe(800 - 8);
      expect(getComputedStyle(inset).borderBottomRightRadius).toBe("14px");
    };

    await vi.waitFor(expectFramed);
    expect(sidebar.getBoundingClientRect().bottom).toBe(800 - 8);
    expect(getComputedStyle(wrapper).backgroundColor).toBe(
      getComputedStyle(screen.container.querySelector("[data-shortcut-rail]")!).backgroundColor,
    );

    await userEvent.click(screen.getByRole("button", { name: "Toggle main sidebar" }));
    await vi.waitFor(() => expect(wrapper.getAttribute("data-sidebar-state")).toBe("collapsed"));
    expectFramed();
    expect(inset.getBoundingClientRect().left).toBe(56);

    await page.viewport(375, 800);
    await vi.waitFor(() => {
      const rect = inset.getBoundingClientRect();
      expect(rect.right).toBe(375);
      expect(rect.bottom).toBe(800);
    });
  });

  it("leaves pages without the shell chrome unframed", async () => {
    await page.viewport(1280, 800);
    await using screen = await render(
      <AppSidebarLayout showSidebar={false}>
        <FramedPage />
      </AppSidebarLayout>,
    );
    const inset = screen.container.querySelector<HTMLElement>('[data-slot="sidebar-inset"]')!;
    const rect = inset.getBoundingClientRect();
    expect(rect.right).toBe(1280);
    expect(rect.bottom).toBe(800);
  });
});

// regression: #19079
it("disables macOS window dragging in native fullscreen and restores it on exit", async () => {
  using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  let setFullscreen: (fullscreen: boolean) => void;
  using _bridge = stubGlobal("desktopBridge", {
    getWindowFullscreenState: () => true,
    onWindowFullscreenStateChange: (listener: (fullscreen: boolean) => void) => {
      setFullscreen = listener;
      return () => {};
    },
    onMenuAction: () => () => {},
  });
  await using screen = await render(
    <AppSidebarLayout>
      <header className="drag-region" />
    </AppSidebarLayout>,
  );
  const titlebar = screen.getByRole("banner").element();
  const region = () => getComputedStyle(titlebar).getPropertyValue("-webkit-app-region");
  expect(region()).not.toBe("drag");
  await act(() => setFullscreen(false));
  expect(region()).toBe("drag");
});
