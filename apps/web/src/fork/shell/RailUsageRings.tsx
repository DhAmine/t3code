import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import type { ProviderDriverKind } from "@t3tools/contracts";
import {
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
  providersWithLimits,
  type LimitPace,
  type LimitPool,
  type LimitPoolWindow,
} from "@t3tools/shared/usageLimits";
import { formatCurrency } from "@t3tools/shared/usageFormat";
import { formatResetsIn } from "@t3tools/shared/usageLimitsCopy";
import { ChevronDownIcon } from "lucide-react";
import { msg, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";
import { CreditBalanceRows } from "~/components/usage/UsageLimits";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { providerClients } from "~/components/settings/providerDriverMeta";
import { PreviewCard, PreviewCardPopup, PreviewCardTrigger } from "~/components/ui/preview-card";
import { cn } from "~/lib/utils";
import { environmentPresentations } from "~/state/presentation";
import {
  DOUBLE_RING,
  MAX_RAIL_USAGE_PROVIDERS,
  RING_BOX,
  RING_SPACING,
  SINGLE_RING,
  selectRingWindows,
  usageRingTone,
  type UsageRingTone,
} from "./usageRing.logic";

const TONE_COLOR: Record<UsageRingTone, string> = {
  success: "var(--status-success-fg)",
  warning: "var(--status-warning-fg)",
  danger: "var(--status-danger-fg)",
};

const PACE_LABEL: Record<LimitPace, string> = {
  ahead: msg("Ahead of pace"),
  on: msg("On pace"),
  under: msg("Under pace"),
};

function providerLabel(driver: ProviderDriverKind) {
  return providerClients.get(driver)?.label ?? String(driver);
}

/**
 * Providers that report subscription limits get a ring; one that is set up for limits but has
 * none to show yet keeps its glyph without a ring rather than a made-up value.
 */
export function RailUsageRings() {
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  // Read once and again when a card opens: the rail never ticks.
  const [now, setNow] = useState(() => Date.now());
  const pools = collectLimitPools(collectLimitAccounts(presentations), now);
  const drivers = new Set<ProviderDriverKind>(pools.map((pool) => pool.driver));
  for (const presentation of presentations.values()) {
    for (const provider of providersWithLimits(presentation.serverConfig?.providers ?? [])) {
      drivers.add(provider.driver);
    }
  }
  const entries = [...drivers].slice(0, MAX_RAIL_USAGE_PROVIDERS).map((driver) => ({
    driver,
    pool: pools.find((pool) => pool.driver === driver) ?? null,
  }));
  if (entries.length === 0) return null;
  return (
    // The first provider sits nearest the divider below.
    <div className="flex flex-col-reverse items-center gap-1.5" data-rail-usage="">
      {entries.map(({ driver, pool }) => (
        <UsageRing
          key={driver}
          driver={driver}
          pool={pool}
          now={now}
          onOpen={() => setNow(Date.now())}
        />
      ))}
    </div>
  );
}

function UsageRing({
  driver,
  pool,
  now,
  onOpen,
}: {
  readonly driver: ProviderDriverKind;
  readonly pool: LimitPool | null;
  readonly now: number;
  readonly onOpen: () => void;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const label = providerLabel(driver);
  const locale = useFormattingLocale();
  const windows = pool ? selectRingWindows(pool) : [];
  const creditBalances =
    pool?.accounts.flatMap((account) => account.limits.creditBalances ?? []) ?? [];
  const ring = windows.length > 1 ? DOUBLE_RING : SINGLE_RING;
  const outerRadius = (ring.size - ring.stroke) / 2;
  const center = RING_BOX / 2;
  const creditSummary = creditBalances
    .map((balance) => formatCurrency(balance.amount, balance.currency, locale))
    .join(" · ");
  const summary = windows
    .map(
      (window) => gt`${{ window: window.label }}: ${{ remaining: window.remainingPercent }}% left`,
    )
    .concat(creditBalances.length > 0 ? [gt`Remaining credit: ${{ credit: creditSummary }}`] : [])
    .join(", ");
  const creditPositive = creditBalances.some((balance) => balance.amount > 0);
  const button = (
    <button
      type="button"
      aria-label={
        summary
          ? gt`${{ provider: label }} usage: ${{ summary }}`
          : gt`${{ provider: label }} usage`
      }
      className="relative flex size-10 shrink-0 items-center justify-center rounded-(--rail-button-radius) outline-none hover:bg-(--toolbar-control-hover) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [-webkit-app-region:no-drag]"
      data-rail-usage-ring={driver}
      onClick={() => void navigate({ to: "/usage" })}
    >
      {windows.length > 0 || creditBalances.length > 0 ? (
        <svg
          viewBox={`0 0 ${RING_BOX} ${RING_BOX}`}
          className="absolute inset-0 size-10 -rotate-90"
          fill="none"
          aria-hidden
        >
          {windows.length > 0 ? (
            windows.map((window, index) => {
              const radius = outerRadius - index * RING_SPACING;
              return (
                <g key={window.id}>
                  <circle
                    cx={center}
                    cy={center}
                    r={radius}
                    strokeWidth={ring.stroke}
                    className="stroke-current opacity-15"
                  />
                  {window.remainingPercent > 0 ? (
                    <circle
                      cx={center}
                      cy={center}
                      r={radius}
                      strokeWidth={ring.stroke}
                      strokeLinecap="round"
                      pathLength={100}
                      strokeDasharray={`${window.remainingPercent} 100`}
                      stroke={TONE_COLOR[usageRingTone(window.remainingPercent)]}
                    />
                  ) : null}
                </g>
              );
            })
          ) : (
            <>
              <circle
                cx={center}
                cy={center}
                r={outerRadius}
                strokeWidth={ring.stroke}
                className="stroke-current opacity-15"
              />
              <circle
                cx={center}
                cy={center}
                r={outerRadius}
                strokeWidth={ring.stroke}
                strokeLinecap="round"
                pathLength={100}
                strokeDasharray={creditPositive ? "100 100" : "0 100"}
                stroke={TONE_COLOR[creditPositive ? "success" : "danger"]}
              />
            </>
          )}
        </svg>
      ) : null}
      <ProviderInstanceIcon
        driverKind={driver}
        displayName={label}
        className="relative size-4"
        iconClassName="size-4"
      />
    </button>
  );
  if (!pool) return button;
  return (
    <PreviewCard
      onOpenChange={(open) => {
        if (open) onOpen();
      }}
    >
      <PreviewCardTrigger render={button} delay={250} closeDelay={120} />
      <PreviewCardPopup side="right" align="end" sideOffset={6} className="w-64">
        <UsageCard label={label} pool={pool} ringWindows={windows} now={now} />
      </PreviewCardPopup>
    </PreviewCard>
  );
}

function UsageCard({
  label,
  pool,
  ringWindows,
  now,
}: {
  readonly label: string;
  readonly pool: LimitPool;
  readonly ringWindows: readonly LimitPoolWindow[];
  readonly now: number;
}) {
  const gt = useGT();
  const [showDetails, setShowDetails] = useState(false);
  const plan = pool.accounts.find((account) => account.plan)?.plan;
  const creditBalances = pool.accounts.flatMap((account) => account.limits.creditBalances ?? []);
  const otherWindows = displayLimitWindows(pool).filter(
    (window) => !ringWindows.some((ringWindow) => ringWindow.id === window.id),
  );
  // The ring draws outermost first; the card lists the session window before the weekly one.
  const cardWindows = [...ringWindows].reverse();
  return (
    <div className="flex flex-col gap-1.5 p-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate text-xs font-medium text-foreground">{label}</span>
        {plan ? <span className="shrink-0 text-2xs text-muted-foreground">{plan}</span> : null}
      </div>
      {cardWindows.length > 1 ? (
        <div className="flex items-center gap-3 text-2xs text-muted-foreground">
          {cardWindows.map((window) => {
            const ringIndex = ringWindows.findIndex((ringWindow) => ringWindow.id === window.id);
            return (
              <span key={window.id} className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden
                  className="size-1.5 rounded-full"
                  style={{ backgroundColor: TONE_COLOR[usageRingTone(window.remainingPercent)] }}
                />
                {ringIndex === 0
                  ? gt`${{ window: window.label }} · outer`
                  : gt`${{ window: window.label }} · inner`}
              </span>
            );
          })}
        </div>
      ) : null}
      <div className="flex flex-col gap-2.5 pt-1">
        {cardWindows.map((window) => (
          <LimitRow key={window.id} window={window} now={now} />
        ))}
        {showDetails
          ? otherWindows.map((window) => <LimitRow key={window.id} window={window} now={now} />)
          : null}
        <CreditBalanceRows balances={creditBalances} />
      </div>
      {otherWindows.length > 0 ? (
        <button
          type="button"
          aria-expanded={showDetails}
          className="inline-flex w-fit items-center gap-1 rounded-sm text-2xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          onClick={() => setShowDetails((value) => !value)}
        >
          {gt`Details`}
          <ChevronDownIcon aria-hidden className={cn("size-3.5", showDetails && "rotate-180")} />
        </button>
      ) : null}
    </div>
  );
}

function LimitRow({ window, now }: { readonly window: LimitPoolWindow; readonly now: number }) {
  const gt = useGT();
  const m = useMessages();
  const tone = usageRingTone(window.remainingPercent);
  const resetsIn = window.resets[0] ? formatResetsIn(window.resets[0].member.window, now, m) : null;
  return (
    <div className="flex flex-col gap-1 text-2xs">
      <div className="flex items-baseline gap-1.5">
        <span className="font-medium text-foreground">{window.label}</span>
        <span className="text-foreground tabular-nums">
          {gt`${{ remaining: window.remainingPercent }}% left`}
        </span>
        {resetsIn ? (
          <span className="ms-auto truncate text-muted-foreground first-letter:uppercase">
            {resetsIn}
          </span>
        ) : null}
      </div>
      <div className="relative h-1.5 rounded-full bg-foreground/10">
        {window.remainingPercent > 0 ? (
          <div
            className="absolute inset-y-0 left-0 rounded-full"
            style={{
              width: `${window.remainingPercent}%`,
              backgroundColor: TONE_COLOR[tone],
            }}
          />
        ) : null}
        {window.paceRemainingPercent !== null ? (
          <span
            aria-hidden
            className="absolute -top-0.5 h-2.5 w-0.5 -translate-x-1/2 rounded-full bg-foreground ring-1 ring-popover"
            style={{ left: `clamp(1px, ${window.paceRemainingPercent}%, calc(100% - 1px))` }}
          />
        ) : null}
      </div>
      <div className="flex items-baseline justify-between gap-2 text-muted-foreground tabular-nums">
        <span>{gt`${{ used: window.usedPercent }}% used`}</span>
        {window.pace ? <span>{m(PACE_LABEL[window.pace])}</span> : null}
      </div>
    </div>
  );
}
