import "./hero.css";

import { ChevronDownIcon } from "lucide-react";
import { useGT } from "gt-react";
import type { ReactNode } from "react";

import { BrandMark } from "~/fork/shell/BrandMark";
import { ProjectFavicon, type ProjectFaviconProject } from "~/components/ProjectFavicon";
import { cn } from "~/lib/utils";

export function HeroLogo({ className }: { className?: string }) {
  return (
    <span
      className={cn("flex size-24 shrink-0 items-center justify-center text-foreground", className)}
    >
      <BrandMark width={72} height={72} className="size-18" />
    </span>
  );
}

/** The faint dot field behind the new-thread welcome; static CSS, see hero.css. */
export function HeroBackdrop() {
  return <div aria-hidden data-hero-backdrop="" />;
}

export const HERO_CHIP_CLASS =
  "inline-flex min-w-0 max-w-full items-center gap-2 rounded-lg border border-input bg-secondary px-2.5 py-1 text-foreground";

/** The project chip's contents in the welcome heading: favicon, name, and a chevron when it opens a picker. */
export function HeroChipContent({
  project,
  children,
  chevron = false,
}: {
  project: ProjectFaviconProject | null;
  children: ReactNode;
  chevron?: boolean;
}) {
  return (
    <>
      {project ? <ProjectFavicon project={project} className="size-5.5 shrink-0" /> : null}
      <span className="min-w-0">{children}</span>
      {chevron ? (
        <ChevronDownIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      ) : null}
    </>
  );
}

const PROJECT_SLOT = "\uE000";

export const HERO_HEADING_CLASS =
  "font-semibold text-2xl text-foreground tracking-tight sm:text-3xl";

/** The welcome for a thread that exists but has no messages yet; its project is fixed. */
export function EmptyThreadWelcome({
  project,
  projectTitle,
}: {
  project: ProjectFaviconProject | null;
  projectTitle: string | null;
}) {
  const gt = useGT();
  // Same sentence as the draft hero's heading, split around the project chip.
  const [before = "", after = ""] = gt`What are we building in ${{ project: PROJECT_SLOT }}`.split(
    PROJECT_SLOT,
  );
  return (
    <div className="relative flex max-w-full flex-col items-center px-4">
      <HeroLogo className="mb-4" />
      <h1
        className={cn(
          "flex max-w-full flex-wrap items-center justify-center gap-3 text-center",
          HERO_HEADING_CLASS,
        )}
      >
        {projectTitle === null ? (
          gt`What are we building?`
        ) : (
          <>
            {before.trim()}
            <span className={HERO_CHIP_CLASS}>
              <HeroChipContent project={project}>
                <span className="block truncate">{projectTitle}</span>
              </HeroChipContent>
            </span>
            {after.trimEnd() || null}
          </>
        )}
      </h1>
    </div>
  );
}
