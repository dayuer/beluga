# Beluga

The engine (`src/`, the daemon) and its two screens: the Mac app (`packages/mac`) and the phone
companion (`packages/companion`). Both screens drive the same core through `src/ipc/api.ts`.
How it fits together: `docs/how-it-works.md`.

## Keep the phone in step with the Mac

The Mac app moves fast; the phone must never fall behind silently. Whenever you change the
daemon or the Mac app, check the phone too, in the same change:

- **A new or changed API method** (`src/ipc/*-api.ts`): classify it in `src/companion/coverage.ts`
  as `phone` or `mac` (the typecheck fails until you do). `phone` only for what fits the phone:
  reading, answering, asking, chatting, and (BLG-42) a worktree's Files and Terminal. Never
  editing, diffs, git beyond Merge, or settings.
- **A change to what a screen shows** (conversations, sub-agents, outputs, plans, approvals,
  questions, friends' requests, chats, usage): update its view in `src/companion/views.ts`, and the
  phone screen that draws it in `packages/companion/app/`. Run `npx vitest run tests/companion-*`.
- **Something new that waits for the user** (a new kind of approval, question or decision): it
  must reach the phone as a `NeedsYou` item with its actions, and notify. A phone that doesn't know
  the kind shows a plain card, so add it to the phone's cards too.
- **The link's frames or the views' shape** (`src/companion/protocol.ts`): additive changes only
  within `COMPANION_PROTO.major`. A breaking change bumps the major, keeps the old one answered for a
  release, and is written up in `docs/companion.md`.
- What goes to the phone, and how (BLG-42):
  - **Source is read-only, and only in Files.** A worktree's own files go only through the
    companion's file gate (`src/companion/worktree-files.ts`): inside that worktree (links followed
    and checked again), never `isSecretPath`, read in 512 KB pages with secrets redacted. Nothing
    on the phone can save, format or otherwise change a file.
  - **Everywhere else, no code.** Outputs still go only through `isArtifact` and never
    `isSecretPath` (`src/companion/files.ts`); Claude's answers still go through `stripCode`.
  - **The terminal is interactive and shared with the Mac.** A worktree's terminals are the
    daemon's own PTY sessions, the ones the Mac's dock shows (`src/companion/terminals.ts`): the
    phone streams them and types into them, the session keeps the Mac's size, and who attached and
    how much they typed is logged (never what). Only terminals of your worktrees; gated by
    `SINCE.terminal`.
  - **Still never:** editing, diffs, git writes beyond Merge, settings, or secrets.
- The phone's look (`packages/companion/lib/theme.ts`, and for both screens `docs/design.md`):
  the Mac's neutral greys, with color only where it means something (amber needs you, red is a
  problem, blue is a link or the accent, green is done or online). Icons are one ink, in a quiet
  neutral circle; never glows or neon. Headers and toolbars are solid with a hairline once scrolled, never a gradient fade. One main action on the surface; advanced options go behind the ••• / long-press sheet or
  Settings › Advanced, never as extra buttons.

## Also kept in step

- `docs/parity.md` lists every command, UI action, menu and API method with where the Mac shows it
  (`tests/parity.test.ts`).
- How the screens look and read: `docs/design.md` (colors only from tokens, one main action,
  plurals inline), with words from `docs/glossary.md`; `tests/design-guards.test.ts` checks what it can.
- The core stays free of UI code (`tests/boundaries.test.ts`); what the screens import stays
  browser-safe (`tests/browser-safe.test.ts`), and `src/companion/protocol.ts` too: zod only.

## Releasing the phone app

- Build the APKs only with `npm run apk` in `packages/companion`. It signs both with Beluga's own key (`~/.beluga-release/`, password in the Keychain), checks them against `signing.json`, and writes `dist/Beluga-<version>.apk` and `dist/Beluga-Link.apk`. Attach both to the release under exactly those names: phones update themselves from `releases/latest` by looking for `Beluga-<version>.apk`.
- Never attach an APK from a plain `./gradlew assembleRelease`. It carries the debug key, so phones refuse it as an update and Beluga Link stops trusting the app.
- Raise `android.versionCode` in `packages/companion/app.json` every release.
- The first release with the new key (the one after 1.7.0) must tell phone users, once: uninstall Beluga and Beluga Link, install this version, pair again. More in `docs/updates.md` ("The phone app's signing key").

## Which tests to write

The suite is big and every test is paid on every run. Write the test that would catch a real
break, not one for every change:

- **Test the rule, not the story.** A fix gets a test where the logic lives (a function, on fixed
  inputs), not a new end-to-end run of the feature. A test that builds a demo Mac
  (`createDemoWorkspaces`, about 3 s each) or a testnet is for a feature's main path, once: add
  your case to that test, or test the piece underneath.
- **No test of wording or layout.** Don't assert a label's text, a source file's contents or the
  order lines land in. Those change on purpose and fail for nothing.
- **No test of what Node, git or the OS already do** (a child inherits its niceness, a file is
  written).
- **Under a second each,** unless it's a feature's main path. A slow test you'd write anyway:
  make it cheaper (smaller fixture, fewer rounds) before adding it.
- **Not sure it's worth it? Don't add it.** Say in the PR what you checked by hand instead.

## Tests that pass everywhere

Your run is on a fast, quiet Mac. CI runs every test on Linux (and on main, macOS and Windows), on
shared runners that stall for seconds, and a PR then fails for a test it never touched. Most failed
runs were that, not a real break; CI now retries a failed test twice, which hides a flake but
doesn't fix it. So a test you write or change:

- **Waits for a condition, never for a time.** `waitFor(() => …)` (`tests/helpers.ts`), not
  `setTimeout(r, 150)` then an `expect`. A step that needs two things at once holds until both
  are there, not for a set time.
- **Never asserts how long something took** or how idle the machine is (an event loop under
  15 ms, a run within 5 s). Test the rule on fixed numbers, or with a clock passed in (`now`).
- **Never races two changes through a sleep.** Two changes "before either sends" are made back to
  back with no `await` between them, so no timer can run in between. A 5 ms sleep there can last
  200 ms on a busy runner.
- **Uses ports the system gives** (`listen(0)`). A port found free and used later can be taken by
  then: when the code needs a set port, try another one on `EADDRINUSE`.
- **Builds and compares paths with `path.join` and `realpathSync`**, never `/` in a regex or a
  string. Windows paths use `\`, and its temp folder has a short and a long name.
- **Stands in for a program with node, not `#!/bin/sh`** (Windows can't run a shell script by
  name), or skips Windows with `it.skipIf(process.platform === 'win32')` and says why.
- **Stops what it started before deleting its folder:** shells, git, servers, writes still in
  flight. Windows won't delete a folder a process is still in.
- **Gives slow setup room:** a `beforeAll` that builds a demo Mac (`createDemoWorkspaces`) or a
  testnet takes its own timeout (`120_000`), as Windows can take 30 s for it.

A test that fails on CI and not here is almost always one of these: find which, and fix that. A
longer timeout alone only makes it fail less often.

## Checks

`npm run typecheck`, `npx vitest run`, and in `packages/companion`: `npm run typecheck`.

Run the whole `npx vitest run` after your last change, before you commit. When every test passes on
a Mac it ends with a `Tested-on: macOS <tree>` line. Put that line, as it is, at the end of the
commit message, and commit every file it tested (nothing changed since the run). When CI runs macOS
on a PR (one that changes how the tests run), it skips it for that commit (`scripts/local-pass.mjs`). No line
(a failure, part of the suite, a file changed during the run) means don't add one.

## Working in this fork (dayuer/beluga)

This section is the fork's own; keep it last so upstream syncs merge cleanly.

- **`main` is upstream's, exactly.** It only ever fast-forwards to `upstream/main`
  (`git fetch upstream && git push origin upstream/main:main`); nothing of the fork is committed
  on it. What upstream has already merged gets no branch of its own here.
- **Two branches besides `main`** (`docs/fork.md`, "分支"). `topic/fixes` prepares work for
  upstream, on `upstream/main` and written the way upstream would take it: fixes, the Chinese in
  upstream's `zh-CN.json`, the Mac's native work (since 2026-11-24 it holds what `topic/chinese` and
  `topic/native` did). `topic/plans` is the whole fork: it merges `topic/fixes` and holds
  everything else that differs from upstream `main` (fork structure and registries, build numbers,
  the sync script, the `fork/` overlays, native sheets and alerts, Plan Settings and the
  fork's other features, the fork's docs). `fork/base` is retired: its content is on `topic/plans`.
  Synon Studio (clients, federation, My Sharing) is its own repository since 2026-11-18,
  `~/sproot/synon-studio`, built on `topic/plans`.
- **Which branch?** Work going upstream, already in upstream's form, goes on `topic/fixes`, then
  that branch is merged into `topic/plans`. Everything else that differs from upstream goes
  straight on `topic/plans`. When `topic/fixes` and `topic/plans` hold the same thing in two
  forms (the fork's overlay and upstream's), `topic/plans` keeps its own until upstream merges
  the PR; then upstream `main` wins and the fork's copy goes.
- **New work** goes in its own worktree and PR into the branch it belongs on; merge, never
  rebase: they're pushed. A branch is deleted once it's merged, after an annotated tag
  `archive/<branch>` at its tip; the merge commit says `Absorbed-Branch:` and `Upstream:`
  (`docs/fork.md`, "收编的分支与归档 tag"). To take one back to upstream:
  `git switch -c <branch> archive/<branch>`.
- **`topic/fixes` and `topic/plans` hold only their differences from `main`, never a merge of
  it** (2026-12-01): `topic/fixes` is `upstream/main` plus its differences, `topic/plans` is
  `topic/fixes` plus the fork's own, and no commit of either merges `main`.
- **Syncing upstream**: fetch it, then in a scratch worktree merge `upstream/main` into a copy of the
  branch, settle the conflicts (what upstream has taken is upstream's, the fork's copy goes) and
  test. Then make the branch again: its tree committed on top of `upstream/main`
  (`git commit-tree <tree> -p upstream/main`; `topic/plans` on the new `topic/fixes`), after an
  annotated tag `archive/<branch>-<date>` at the old tip. That rewrites pushed history: it is
  force-pushed (`--force-with-lease`) only on the owner's word.
- **Builds come from `topic/plans` only** (it has `topic/fixes`): a clean worktree,
  `npm run app:build`. `build-number.json` holds the last number used; the build takes the next
  and the new number is committed to `topic/plans`. One build number per distinct code.
- **One session writes in a checkout at a time.** Parallel work goes in its own worktree, and every
  worktree ends merged or removed. Never leave uncommitted changes behind for another session.
- **Everything of Beluga stays inside the repository's folder** (`~/sproot/beluga`). A worktree,
  whatever it is for, is `git worktree add .worktrees/<name> <branch>` from the main checkout:
  never a sibling folder (`../beluga-<name>`), never a temp or scratch directory. `/.worktrees/`
  is ignored in `.git/info/exclude` (not `.gitignore`: `main` is upstream's). Scratch files, notes
  and build outputs go in the repository's ignored paths too, not beside it.
- **One PR per piece of work.** Fold small fixes into the open PR instead of opening another; the
  build-number change goes in the same PR as the code it ships.
- **Merges and pushes follow the owner's word.** When the request already says to merge or push
  (for example "测好就合并"), do it without stopping; otherwise finish the PR and ask once.
- Nothing goes to upstream (`beluga-labs/beluga`) unless the owner asks for it in this session.
