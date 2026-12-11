# Own-brand fork of T3 Code: plan

Goal: ship my own app, under my own name and look, built on T3 Code, while still taking every upstream release.

Date: 2026-12-09. Upstream: `pingdotgg/t3code` (about 7,800 commits a month). Fork: `DhAmine/t3code`.

## The rule that makes it work

Upstream owns its files and I own mine. Almost every change of mine goes into files upstream never touches. Edits to upstream files are few, small and listed in this document.

```
fork/                  ← everything that's mine lives here
  PLAN.md              ← this file
  brand/               ← logo source, generated icons, brand.json (name, app ID, URLs)
  theme/               ← my theme and override CSS
  scripts/             ← rebrand.ts, sync.sh, make-icons.ts
  patches.md           ← every edit to an upstream file, with the reason for it
```

## Layers

| Layer       | What it covers                                   | How                                                                      | Conflict risk |
| ----------- | ------------------------------------------------ | ------------------------------------------------------------------------ | ------------- |
| 1. Identity | App name, app ID, data folder, URL scheme        | `fork/brand/brand.json` + `fork/scripts/rebrand.ts`, run at build time   | None          |
| 2. Logo     | Icons, favicon, wordmark                         | Deferred: T3's logo is kept for now (Synara's was removed on 2026-12-09) | None          |
| 3. Look     | Colors, fonts, spacing                           | A custom theme (T3 Code's theme system) + one override CSS file          | None          |
| 4. Features | Jira board, sprint filter, anything else of mine | New folders; one hook-in line per feature                                | Low           |
| 5. Services | Updates, sign-in, cloud, telemetry               | Point to my own, or turn off (see below)                                 | Low           |

## Layer 1: identity (rebrand script)

"T3 Code" appears in 474 source files and 33 translation files. Don't edit them by hand. `rebrand.ts` reads `brand.json` and rewrites them at build time:

- `productName` in `apps/desktop/package.json`
- App IDs `com.t3tools.t3code*` → `com.<me>.<app>*`, so my app installs alongside T3 Code and uses its own data folder
- User-facing strings "T3 Code" → my app name (in translations and UI text only, never in package names like `@t3tools/*`)
- Links to `t3.codes` → my links, or removed

The script runs in CI and on local builds, never as a commit. The repo stays identical to upstream there, so syncs never conflict on branding.

## Layer 5: services (make the app independent)

Several features depend on T3's own servers. Under my name I can't use their servers, and I shouldn't send my users there.

| Service                                                                          | In upstream       | My fork                                                                                           |
| -------------------------------------------------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------- |
| Auto-update feed                                                                 | T3's releases     | **My GitHub releases** (`DhAmine/<app>`). Required: otherwise my app would "update" into T3 Code. |
| Code signing / notarization                                                      | T3's certificates | My Apple Developer ID and Windows certificate (unsigned works for personal use)                   |
| Sign-in / T3 Connect / cloud (`clerk.t3.codes`, `app.t3.codes/connect`, pairing) | T3 accounts       | **Turn off.** Hide the entry points and refuse them on the server                                 |
| Observability / telemetry (`DesktopObservability.ts`)                            | Sent to T3        | **Turn off**, or send to my own endpoint                                                          |
| Install scripts, docs, terms, privacy links                                      | t3.codes          | My own pages, or remove                                                                           |
| GitHub app sign-in                                                               | T3's GitHub app   | Register my own, or use the `gh` CLI auth path                                                    |

Each switch-off is a small, listed patch, recorded in `fork/patches.md`.

## Syncing with upstream

```bash
git remote add upstream https://github.com/pingdotgg/t3code.git   # once
fork/scripts/sync.sh   # fetch upstream, merge into main, typecheck, test
```

- **Merge, don't rebase.** That keeps history safe and makes `merge=ours` behave as expected.
- `.gitattributes` gives "mine wins" only for files I own: `assets/**`, `T3Wordmark.tsx`, `T3AppIcon.tsx`, and the few patched files where I choose that.
- Sync at least weekly. At about 260 commits a day, a month's gap makes merges painful.
- **Automate it:** a scheduled GitHub Action runs `sync.sh` and opens a PR. I review and merge it, and the release build runs `rebrand.ts`.
- Releases: build from my `main` after merging an upstream release tag, so I track their stable releases rather than every commit.

## Features to add (from Synara)

| Feature                                                | Upstream has it?                         | Work                                                                                          |
| ------------------------------------------------------ | ---------------------------------------- | --------------------------------------------------------------------------------------------- |
| Jira issues, comments, transitions, linking to threads | ✅                                       | —                                                                                             |
| Jira board (drag and drop) + current sprint filter     | ❌                                       | New `issue/board/` folder + toggle in `IssuesPage.tsx` (1–2 days). Offer it upstream as a PR. |
| GitLab merge requests                                  | ✅ (approve, merge, rebase, discussions) | —                                                                                             |
| Custom ACP provider                                    | ✅ `packages/provider-acp`               | Check that it covers my use                                                                   |
| Background mode, permission modes, PR auto-merge       | Check                                    | Compare after a day of real use                                                               |

## Remote access (away from home)

Done after the frontend looks and feels the way I want. No T3 Connect / cloud dependency needed:

1. **Tailscale HTTPS (primary):** Enable MagicDNS + HTTPS certificates in Tailscale, run the forked server as a background service (`t3 up --lan`), and enable **Settings → Sharing & access → Tailscale HTTPS** (or `t3 pair --tailscale`).
2. **Phone & remote devices:** Open `https://<host>.<tailnet>.ts.net` on mobile Safari/Chrome (Add to Home Screen for the exact forked web UI) or pair `apps/mobile` via QR code (auto-switches between LAN at home and Tailscale away).
3. **Host uptime:** Keep the host awake (plugged in + `caffeinate -s` / Energy settings, or move the server to an always-on Mac mini / VPS).
4. **Optional (no Tailscale on phone):** Put a free `cloudflared` tunnel on a personal domain (e.g. `code.yourdomain.com`) with direct pairing; or self-host `infra/relay` later if shipping to other users.

## Legal

The code is MIT, so forking, changing and redistributing it is allowed. `TRADEMARK.md` requires a distributed fork to use its own name, logo and icons, and to say clearly that it's unofficial ("An unofficial fork based on the T3 Code source code"). Layers 1, 2 and 5 cover this. Keep the MIT LICENSE file and copyright notice.

## Order of work

1. Add the `upstream` remote, `sync.sh` and `.gitattributes`. Do the first sync.
2. `brand.json` + `rebrand.ts` + new app ID. Build and check that it installs alongside T3 Code.
3. Logo: generate every size from one source (`make-icons.ts`), drop them into `assets/`.
4. Services: my update feed, then switch off sign-in, cloud and telemetry.
5. Theme and override CSS.
6. Jira board and sprint filter.
7. Remote access setup (Tailscale HTTPS + background service, after the frontend is built out).
8. Scheduled sync Action, then the first own release.
