import type { ReactNode } from "react";

import { BrandMark } from "~/fork/shell/BrandMark";

export function StandalonePage({ children }: { readonly children: ReactNode }) {
  return (
    // The page owns scrolling because root cannot scroll; safe centering keeps oversized cards top-aligned.
    <div className="flex h-full items-center-safe justify-center overflow-y-auto scrollbar-gutter-both bg-background px-4 py-10 text-foreground sm:px-6">
      <section className="w-full max-w-xl rounded-2xl border border-input bg-popover px-6 py-5 shadow-[0_12px_32px_rgb(0_0_0/25%)]">
        {children}
      </section>
    </div>
  );
}

export function StandalonePageHeader({
  context,
  title,
  description,
}: {
  readonly context?: ReactNode;
  readonly title: ReactNode;
  readonly description: ReactNode;
}) {
  return (
    <>
      <div className="flex items-center justify-between gap-3 text-muted-foreground">
        <span className="flex items-center gap-2 text-foreground">
          <BrandMark className="size-5 shrink-0" />
          <span className="text-ui-lg font-medium">T3 Code</span>
        </span>
        {context ? <span className="text-xs">{context}</span> : null}
      </div>
      <h1 className="mt-6 text-xl leading-6.5 font-semibold">{title}</h1>
      <p className="mt-2 text-ui text-muted-foreground">{description}</p>
    </>
  );
}
