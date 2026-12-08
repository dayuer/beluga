# 这个 fork 怎么和上游一起走

`dayuer/beluga` 是 `beluga-labs/beluga`（上游）的 fork。目标：随时能合进上游的更新，同时保留自己的功能，合并时只在少数几个已知的地方冲突。

## 分支（2026-11-17 起）

`main` 只跟上游：永远等于 `upstream/main`，只快进（`git fetch upstream && git push origin upstream/main:main`），不在上面提交任何 fork 的东西。上游已经合并的改动不单独建分支。

2026-11-19 起分两类：**提上游的准备分支**和 **fork 的完整版本**。2026-11-24 起准备分支只剩 `topic/fixes` 一个：原来的 `topic/chinese`（中文、回复语言）并进了 `topic/fixes`，`topic/native`（和上游已经没有差别）也并进去了，两个分支删掉，留下 `archive/topic/chinese`、`archive/topic/native` 两个 tag。

| 分支 | 内容 | 基于 |
|---|---|---|
| `topic/fixes` | 准备提上游：小修复、fork 的中文（直接写在上游的 `zh-CN.json` 里）、Mac 原生的改动，都按上游能直接收的写法 | `upstream/main` |
| `topic/plans` | fork 的完整版本：合入 `topic/fixes`，再加上所有和上游 `main` 不同、还不提上游的东西（fork 结构与登记表、构建号、同步脚本、`fork/` 覆盖层、原生 sheet 与提示框、计划设置等 fork 功能、fork 的文档）。构建只从这里出 | 三个准备分支 |
| `fork/base` | 停用：内容已经都在 `topic/plans` 里，不再往里加东西 | — |

Synon Studio（客户邀请与模板、联邦制自动接单、我的共享）原来是链上最后的 `topic/studio`，2026-11-18 起迁成独立的仓库 `~/sproot/synon-studio`（带着完整历史，建在 `topic/plans` 上，远端 `beluga` 指回这个 fork，用来合进链上的更新）。下面讲 Studio 的几节是迁出前的记录。

**作废：手机的自定义地址通道**（`plan/custom-route`，BLG-259–261、BLG-264，Beluga 计划 `pl_06cbeaec655c`）。让手机经 GNB、ZeroTier、WireGuard、Nebula、Tailscale 等组网连 Mac：中继另外监听一个用户给的 `host:port`，手机把它当第三条路竞速。2026-11-18 放弃，代码已从 `topic/native`、`topic/plans` 撤出（`revert:` 提交），分支归档为 `archive/abandoned-custom-route-2026-11-18`，不再合进链上任何分支。没有发出去的版本带过它用的协议号（native 上 1.59、plans 上 1.64）。

- **放哪个分支**：要提回上游、而且已经写成上游能收的样子的，放 `topic/fixes`（中文、Mac 原生、小修复都在这里），合并后再合进 `topic/plans`。其余所有和上游 `main` 不同的代码，直接放 `topic/plans`：fork 专用的结构、覆盖层、功能，以及还没整理成上游写法的原生改动。
- **准备分支只放上游写法**：`topic/fixes` 基于 `upstream/main`，相对上游的差异就是要提的 PR 内容；提的时候按事情拆成几个 PR（从 `archive/<分支>` tag 或从 `topic/fixes` 里挑提交）。fork 里同一件事如果有自己的写法（比如 `fork/native` 覆盖层版的 Liquid Glass），留在 `topic/plans`；把准备分支合进 `topic/plans` 时保留 plans 的版本（`git merge -s ours` 或手动解决），不让 plans 出现两份。
- **上游合并之后**（比如 beluga-labs/beluga#584）：同步上游进准备分支，它们回到和 `upstream/main` 一致；再把 `upstream/main` 合进 `topic/plans`，fork 自己那份重复的写法拿掉，以上游的为准。
- **新改动**从它所属的分支开 worktree 和 PR，合进去之后，准备分支再合进 `topic/plans`（merge，不 rebase，分支都已推送）。
- **目录只在仓库里面**（2026-11-19 起）：Beluga 的所有文件都在 `~/sproot/beluga` 之下。不管为了什么开 worktree，都在主检出里用 `git worktree add .worktrees/<名字> <分支>`，不在旁边开 `../beluga-<名字>`，也不开在临时目录。`/.worktrees/` 写在 `.git/info/exclude` 里忽略（不写 `.gitignore`，`main` 是上游的）；新克隆的仓库要自己补上这一行。临时文件、笔记、构建产物同样放在仓库内已忽略的路径，不放在仓库旁边。用完的 worktree 合并后用 `git worktree remove` 删掉。
- **两个分支只留和 `main` 的差异，不把 `main` 合进去**（2026-12-01 起）：`topic/fixes` = `upstream/main` + 它的差异，`topic/plans` = `topic/fixes` + fork 自己的，两个分支的任何提交都不是对 `main` 的合并。同步上游时，先在临时 worktree 里把 `upstream/main` 合进分支的一份拷贝、解决冲突、测试，再把得到的文件树提交到 `upstream/main` 之上（`git commit-tree <tree> -p upstream/main`，`topic/plans` 接在新的 `topic/fixes` 上），旧的分支顶端先打 `archive/<分支>-<日期>` tag。这会改写已推送的历史，只在主人说了之后才 `--force-with-lease` 推送。
- **同步上游（脚本）**：下面「同步上游」一节的脚本（`scripts/sync-upstream.mjs`，现在在 `topic/plans` 上）照旧用在 `topic/plans`。
- **构建**只从 `topic/plans` 出（它已经合入 `topic/fixes`）：在干净的 worktree 里 `npm run app:build`。`packages/mac/build-number.json` 记的是上一次用过的号，构建脚本自动加 1；编完把新的号提交到 `topic/plans`。同一份代码只出一个构建号。
- 拆分前的历史在 `archive/main-2026-11-17` 和 `archive/native-upstream-3.6-2026-11-17`：每个分支现在是一个快照提交，逐条的来历去那里找（`git log archive/main-2026-11-17 -- <文件>`）。

## 收编的分支与归档 tag（2026-11-24 起）

除了 `main` 和四个 `topic/*`，其他分支用完就收编进对应的 topic 分支，然后删掉；删之前在分支的最后一个提交上打一个带说明的 tag，推到 `origin`。上游 PR 还开着的分支（它是 PR 的源分支，删了 PR 就关了）先留着，等 PR 合并或关闭再删。

- **tag 名**：`archive/<原分支名>`（如 `archive/fix/agy-background-commands`）。原来就叫 `archive/...` 的分支，tag 同名。`pr-assets/*`（PR 描述里截图的存放处）打同名 tag，PR 里的图片链接照样能打开。tag 的说明写了它合进了哪里、上游的状态。`git tag -n9 -l 'archive/*'` 全部列出来。
- **合并提交的标记**：收编时的合并提交带两行尾注，`Absorbed-Branch: <分支名> (<tag>)` 和 `Upstream: <PR 号 | not yet proposed | not proposed>`。`git log --grep '^Absorbed-Branch:' topic/plans` 能查到每一次收编。
- **要提回上游时**：`git switch -c <分支名> archive/<分支名>` 把它原样取回来（还是原来的基点和提交）；先合进最新的 `upstream/main`，再开 PR。已经在准备分支（`topic/fixes` 等）上的，直接从准备分支开 PR。

2026-11-24 收编的分支：

| 分支 / tag | 合进 | 上游 |
|---|---|---|
| `fix/agy-background-commands` | `topic/fixes`（dayuer/beluga#102）→ `topic/plans` | 未提，已是上游写法 |
| `fix/external-trusted-confined` | `topic/fixes`（dayuer/beluga#100）→ `topic/plans` | 未提，已是上游写法 |
| `feat/acp-agents-all` | `topic/plans` | beluga-labs/beluga#626 已合并（2026-11-24），fork 只留自己的几处写法：共用的 `errorWords`、打开用量时刷新、手机协议 minor 64 |
| `feat/acp-usage` | `topic/plans`（提交都在 `feat/acp-agents-all` 里） | 随 #626 合并 |
| `feat/acp-agents` | `topic/plans`（没有新内容，已被 `feat/acp-agents-all` 取代） | 随 #626 合并 |
| `feat/sidebar-dock` | `topic/plans`：2026-11-24 同步时 fork 自己的侧栏卡片换成上游的（只留 fork 的图标 `sidebarHide`、`usage`） | beluga-labs/beluga#613 已合并（2026-11-24） |
| `claude/laughing-shamir-84159b` | `topic/plans`（Mac 的复数改成内联写法） | 未提 |
| `feat/acp-generic`、`feat/acp-registry`、`feat/acp-runtime`、`feat/design-system`、`feat/openai-format`、`fix/model-pick-no-rescan`、`fix/plan-ships-again`、`merge/fixes-model-pick`、`merge/fixes-plan-ships-again` | 早已在 `topic/plans` 里 | `feat/acp-runtime` 是 #612、`feat/openai-format` 是 #605（已合并）；`feat/design-system` 未提 |
| `feat/acp-hardening`、`fix/agy-project-rules` | 已提交的部分早在 `topic/plans` 里；tag 指向的最后一个提交是收编时没提交的改动（WIP，没做完也没测） | 未提 |
| `fork/limit-next-model`、`docs/model-team`、`plan/synon-studio-ui-p1-p12`、`topic/studio`、`archive/main-2026-11-17`、`archive/native-upstream-3.6-2026-11-17`、`archive/abandoned-custom-route-2026-11-18` | 不合，只留 tag | — |
| `pr-assets/*`（10 个） | 不合，只留同名 tag | — |

2026-11-29 收编的分支：

| 分支 / tag | 合进 | 上游 |
|---|---|---|
| `feat/agy-own-agent` | `topic/plans`：Antigravity 不再在 ACP 列表和「你的智能体」里，API key 版删除，运行时代码保留 | 未提 |
| `fix/agy-back-in-acp` | `topic/fixes`（dayuer/beluga#125）→ `topic/plans`：2026-12-01 Antigravity 回到 ACP 列表（在 fork 里撤回上游 #657），并带上 `feat/agy-mcp`（dayuer/beluga#114）的首轮 MCP。**其中"回到 ACP 列表"已被上游 #685（2026-12-01）取代，以上游为准，fork 不再留这部分**；MCP 仍是 fork 的 | 不提（回到 ACP 列表上游已做） |
| `topic/chinese` | `topic/fixes` → `topic/plans`（中文和回复语言，`src/shared/reply-language.ts`） | 未提，已是上游写法 |
| `topic/native` | `topic/fixes`（`-s ours`：和上游已没有差别） | beluga-labs/beluga#584 已合并 |
| `fix/plan-carried-task-state` / `fix/plan-carried-task` | `topic/fixes`（dayuer/beluga#115）→ `topic/plans` | beluga-labs/beluga#628 已合并（上游写法的分支是 `fix/plan-carried-task`，截图在 `pr-assets/plan-carried-task`） |

## 签名与公证（2026-11-20 起）

fork 的构建用于 App Store 以外分发：用 Developer ID 签名，再交给苹果公证，任何 Mac 打开都不会弹「无法验证开发者」。代码在 fork 自己的 `packages/mac/scripts/developer-id.mjs`；**用哪张证书、谁的账号公证，只记在本机，不进仓库，也不上 GitHub**。

- **本机配置**：`~/.beluga-release/mac-signing.json`（和手机的发布密钥在同一个文件夹），写三项：`identity`（钥匙串里 Developer ID Application 证书的全名）、`teamId`、`notaryProfile`（notarytool 凭据的名字）。没有这个文件、或证书不在钥匙串里时，照旧临时签名（ad hoc）。`$APPLE_SIGNING_IDENTITY` 可以临时换别的证书。不用 App Store 的 App 记录，也不用描述文件。
- **里外都签**：Tauri 只签 App、主程序和 node；编完后 `developer-id.mjs sign` 由里到外再签一遍：`Resources` 里的原生模块（node-pty、sodium、udx、resvg、whisper、esbuild）→ 小组件（它自己的 entitlements）→ `MacOS/node` → 整个 App，都带 hardened runtime 和苹果时间戳。公证会逐个检查这些文件。
- **公证**：`npm run app:build` 最后一步 `developer-id.mjs notarize` 签好 .dmg，用 `notaryProfile` 那份凭据提交公证、等结果，再把票据钉在 .dmg 上。凭据先在终端里存一次：`xcrun notarytool store-credentials <notaryProfile> --team-id <teamId> --apple-id <开发者账号的邮箱>`，会问 App 专用密码（在 appleid.apple.com 生成）。`--apple-id` 是账号邮箱，不是 App 的编号。没有凭据时，只签名不公证，并提示这条命令。
- **更新包**：没有 `TAURI_SIGNING_PRIVATE_KEY` 时不再生成更新包（`.app.tar.gz`），编译不会在最后一步失败；有密钥时（`scripts/release-mac.mjs` 会设），签完名重新打包并重新签更新包。

## 原则：加自己的文件，不改上游的文件

合并时只有一种地方会冲突：**上游和这个 fork 改了同一个文件的相邻几行**。fork 自己新建的文件，上游不会去碰，所以永远不冲突。因此：

1. **新功能放进新文件。** 上游文件里只留一行接入点（一次调用、一次展开、一个 import）。上游以后改这个文件，基本碰不到这一行。
2. **登记表不在原表里加条目。** fork 的条目写在 fork 自己的文件里，原表用一行展开进去：
   - API 方法归类（`src/companion/coverage.ts`、`src/external/coverage.ts`、`src/machines/coverage.ts`）→ `src/fork/coverage.ts`
   - 设置搜索索引（`packages/mac/src/dialogs/settings-index.ts`）→ `packages/mac/src/fork/settings-index.ts`，每块写明“排在上游哪个分组后面”
   - 中文翻译：直接写进上游的 `packages/mac/src/i18n/zh-CN.json`（2026-11-18 起，原来的 `zh-CN.fork.json` 覆盖层已并入并删除）
   - parity 表（`docs/parity.md`）→ `docs/parity.fork.md`，`tests/parity.test.ts` 读完上游的表接着读这个
3. **首页说明：** 根目录的 `README.md` 保持上游原样。fork 的中文首页在 `.github/README.md`，GitHub 会优先显示它；英文版是 `README.en.md`。
4. **通用的修复提回上游。** 对所有人都有用的改动（测试修复、界面小问题）给上游提 PR。上游合并之后，这个差异就消失了。
5. **改上游文件之前先问自己**：能不能放进新文件？不能的话，就在下面的清单里写一行原因。

### min-conflict 的四条规矩（里程碑 6，见 `docs/reports/plan-roles-min-conflict.md`）

1. **每个上游文件最多 3 行。** 只放接入点：一个 import、一次调用、一个展开或一个导出。改动行 = 增加行与删除行里较多的一边，`--report` 会列出每个文件的行数和超过 3 行的个数。
2. **一处集中，不处处改。** 同一种判断要加进很多文件时，在一个公共入口拦下（例：输入法组字时的 Enter 在 window 捕获阶段统一拦，各输入框不动；这套做法后来被上游采纳为 `packages/mac/src/lib/ime-guard.ts`）。
3. **不删上游代码行。** 要换掉上游的一个组件，就在 `fork/` 里放自己的版本，用钩子打开它，上游的版本原样留着。上游以后改了被替换的组件，同步时要把改动带进 fork 的版本。
4. **不往上游测试文件里加用例。** fork 的用例放 fork 自己的文件：`tests/fork-*.test.ts`、`packages/mac/e2e/fork-*.spec.ts`。上游测试只在上游自己也坏了的时候改（并提回上游）。

## 同步上游

```bash
node scripts/sync-upstream.mjs
```

脚本按四步走：

1. **合并前先看风险。** 打开 `git rerere`（同一处冲突解决过一次，以后自动按同样方式解决），拉取上游，先打印「合并时检查 (check while merging)」：这个 fork 改过、这次上游也改了的文件。它们最可能冲突，也最可能在自动合并后悄悄失效。然后从当前分支切出 `sync/upstream-<版本>-<日期>`，用 merge 合进 `upstream/main`。不用 rebase，因为 main 已经公开。
2. **版本号自动处理。** `packages/mac/package.json` 和 `packages/mac/src-tauri/tauri.conf.json` 如果冲突，并且 fork 在这两个文件里只改了版本号，就取两边中较高的版本。
3. **其余冲突手动解决。** 解完 `git add`、`git commit --no-edit`；rerere 会记住这次怎么解。
4. **开 PR 前跑检查。** `npm run typecheck`、`npx vitest run`，以及 `packages/companion` 里的 `npm run typecheck`，然后按上面「分支」一节合进去。

只想看不想合并：

```bash
node scripts/sync-upstream.mjs --report
```

打印合并时检查，再加下面这份「改了上游的文件」清单。没写原因的文件标 `!`（退出码 1）。

演练时用 `--remote` / `--ref` 指向一个本地镜像，真实的上游 remote 全程不动：

```bash
node scripts/sync-upstream.mjs --remote rehearsal --ref main
```

## 改了上游的文件（touch points）

> 这个分支上写成普通字、不加反引号的上游文件，现在没有改它们（上游已合并，或这个分支撤回了 fork 原来的改动，如 2026-11-18 起计划角色以上游为准）：`sync-upstream --report` 只数加反引号的路径。以后又改它们时，把反引号加回来。

下面每个文件都可能在同步时冲突。目标是让这份清单越来越短：第二阶段会把大块改动抽成 fork 文件，再只留一行接入点。

### 只有一行接入点（已隔离，几乎不会冲突）

- `src/companion/coverage.ts`、`src/external/coverage.ts`、`src/machines/coverage.ts`：展开 `src/fork/coverage.ts`
- `packages/mac/src/dialogs/settings-index.ts`：外面包一层 `withForkSettings`
- `tests/parity.test.ts`：同时读 `docs/parity.fork.md`
- `docs/tasks-and-plans.md`：一行，指向 `docs/tasks-and-plans.fork.md`（fork 的计划说明都在那里）

### 侧边栏

- `packages/mac/src/layout/Sidebar.tsx`：一个 import（`packages/mac/src/fork/sidebar/index.ts`）、`useOneSelected(drop.ref)` 和 `useSidebarKeys(drop.ref)` 两个钩子；标题栏只留隐藏侧栏一个按钮（`.titleTools`，图标 `sidebarHide`，收起后工具栏里的显示按钮用 `sidebarShow`，两个都是侧栏框加一个指明方向的箭头，`components/Icon.tsx`）。底部合成一张卡片（`.dock`，2026-11-23）：上一行左边是房间状态（「只有你」）和邀请，右边是用量（`usage` 饼图图标，用掉大半周时变琥珀、快用完变红）和设置（打开设置窗口，⌘,），两个都是带细边框的方形按钮（`.dockButton`）；下一行是账号（`network/StatusMenu.tsx` 的 `SelfBar`：32px 头像带在线点、完整名字和状态，不放套餐徽标，各智能体的套餐在用量页看；去掉了上箭头）。手机标记（`PhoneMark`）不再出现在侧栏，配对和设备在设置 › 手机。原来标题栏的新建任务铅笔（`fork/sidebar/new-task.tsx`）同时删掉，新建任务在 Tasks 页和 ⌘K。Mac 原生调性（Claude Design「Mac原生侧边栏设计稿」2a）：选中行是中性灰（`--sb-selected`，侧栏有焦点时 10%，点到别处后 5.5%），图标仍是强调色；没有图标的项目用同一种中性灰的字母块（`components/ProjectIcon.module.css`，自己给项目设了颜色才上色）；分组标题的 + 和折叠箭头只在悬停时出现；`fork/sidebar/keys.ts` 的 `useSidebarKeys`：焦点在某一行上时 ↑ ↓ 在行间移动，Home、End 到首尾，→ 展开 ← 收起带折叠按钮的行（项目），回车和空格仍是上游的打开；输入框里的方向键不受影响，用例 `tests/fork-sidebar-keys.test.ts`。上游每一行自己判断是否选中，同一个计划会在「工作」、Unread 和项目下同时亮，「工作」也会压在打开的计划上一起亮；这里每次渲染后把自认选中的行放在一起看，只留一行（你点的那行，否则缩进最深的第一行），其余标 `data-fork-dup` 画成普通行，留下的那行加 `aria-current="page"`。同一个钩子给 nav 打上 `data-fork-sidebar`，打开 `fork/sidebar/sidebar-look.css`：搜索框改成柔和的凹槽；图标与文字间距 9px，列表行比上游高 2px，顶层入口再高 4px、图标 16px，子行从父行名字下方起；选中行名字加粗；分组标题用 `--text-2`、右侧 + 常显；「需要你」去掉琥珀底、描边、发光左边和扫光，只留行尾的标记。颜色只用现有 token，主题、强调色、密度照旧。Shift 多选的聊天本来就是多行选中，不参与这条规则；「出问题」的行和「需要你」一样只留行尾标记。依赖的上游类名和属性由 `tests/fork-sidebar-anchors.test.ts` 检查，同步后它失败就按报出的名字重接。用例：`tests/fork-sidebar-one-selected.test.ts`、`packages/mac/e2e/fork-sidebar-one-selected.spec.ts`。原来 fork 自己的侧栏可拖右边（`<SidebarEdge />`，`fork/sidebar/resize.tsx`）在 2026-11-21 同步上游 3.7.0 时删掉：上游把窗口换成 Dockview 的框架（beluga-labs/beluga#596，`layout/Workbench.tsx`），侧栏右边本来就能拖、双击复原、键盘步进，宽度存在同一个 `sidebarWidth` 偏好里。

### 计划设置（已由上游合并）

计划页 ••• › 计划设置… 由上游 beluga-labs/beluga#587、#588 收下（`packages/mac/src/plans/PlanSettingsSheet.tsx`、`plan-settings-model.ts`）。2026-11-19 同步时删掉了 fork 自己的那份（`fork/plans/PlanSettingsSheet.tsx`、`fork/plans/plan-settings-model.ts`、`tests/fork-plan-settings.test.ts`、`e2e/fork-plan-settings.spec.ts`）。还没合并的后续 PR（#589 计划回读的时间、#590 智能体菜单写出模型、#591 永不等我、#592 sheet 按钮）以上游写法合在 `topic/plans` 里，上游合并后同步时自然消失。

### 原生控件（主体已由上游合并，余下是 fork 之后的改动）

控件规范（`docs/mac-controls.md`）直接改在上游自己的文件里。主体由上游 beluga-labs/beluga#584 在 2026-11-19 合并，#592（sheet 的按钮）也已合并；fork 里那份早一些的写法在 2026-11-21 换成了上游收下的（比如 sheet 按钮按下的颜色用 `--control-press`）。和上游还不一样的，是 fork 在 #584 之后定的、上游还没有的部分：Regular 按 macOS 26 的 AppKit 量出来是 24px（上游 22px），页面自己的头部和工具行用 Regular（上游多用 Small），空状态的 `EmptyChoices`，失败/已合并按钮按下和聚焦时整块带色，窗口不在前台时主按钮画成普通按钮，“增强对比度”，按下指针。这些要提回上游时再开新的 PR；同步上游时这些文件可能冲突，按上游的新写法重新套用即可。之前的 fork 覆盖层 `fork/native/` 已删掉（`native-look.css` 是另一回事，见下面“Mac 原生走查”）。

- `packages/mac/src/styles/tokens.css`：控件 token（三档尺寸、按 AppKit 语义色命名的颜色、焦点环、窗口不在前台时去掉强调色）、`zh-CN` 的苹方字体。
- `packages/mac/src/components/`：`ui.tsx`（`ControlSize`，`Button`/`IconButton`/`Segmented` 的 `size`）、`Select.tsx`、`SelectMenu.tsx`，以及 `ui`、`alert`、`form`、`select` 四个 CSS module。
- 标题栏与面板（大号 / 小号）：`layout/Toolbar.tsx`、`Toolbar.module.css`、`BranchControl.tsx`、`BranchControl.module.css`、`Sidebar.tsx`、`SidebarSearch.module.css`、`AppMenu.tsx`、`NotificationCenter.tsx`、`RightPanel.tsx`、`panel/*Tab.tsx`、`panel/TerminalPane.tsx`、`panel/panel.module.css`、`agent-term/ConvoSwitch.tsx`。
- sheet（常规）：`dialogs/settings.module.css`、`dialogs/sheet.module.css`、`dialogs/env-settings.module.css`、`dialogs/add-project.module.css`、`dialogs/native/sharing.module.css`、`dialogs/native/menus.module.css`、`tasks/NewTaskSheet.module.css`，以及 `EnvironmentSettings.tsx`、`AddProjectSheet.tsx`、`native/MergeReview.tsx`、`native/WorkConfirm.tsx`、`native/ShareFolderSheet.tsx` 里按钮的 `size`。
- 列表、卡片、对话（小号，规范第 4 步）：约 105 个上游文件里的 `Button`、`IconButton`、`Select`、`Segmented` 加了 `size="small"`（空的 Work 页主按钮是 `size="large"`），目录是 `views/`、`sentinel/`、`tasks/`、`components/`（graph、views、preview、code、markdown）、`plans/`、`network/`、`layout/`（行内操作、面板外的列表）、`issues/`、`chat/`、`claude-code/`、`ci/`、`work/`、`team/`、`pr/`、`gateway/`、`agent-term/`。每处只是给已有的标签加一个属性；同步时冲突就按上游的新标签重新加 `size`，取哪一档看 `docs/mac-controls.md` 的“Which size where”。另有自带样式的几处：`views/overview/filter-bar.module.css`、`views/overview.module.css`（行尾 ▾）、`sentinel/home.module.css`、`sentinel/numbers.module.css`、`sentinel/sentinel.module.css`。
- 修正（审查 PR #39）：`layout/BranchControl.module.css`、`layout/Toolbar.module.css` 的出错/已合并按钮整个边框、按下、焦点都用自己的颜色；按下的样子一律是渐变，不再从透明淡入；窗口不在前台时 ui 的主按钮和 sheet 的默认按钮一样画成普通按钮。上游 3.8.0 用另一种写法修了同一件事（beluga-labs/beluga#610：把 `--control-accent` 换成按钮自己的颜色，按下的 ▾ 不再变回蓝色）；fork 的写法本来就覆盖按下和焦点，同步时保留 fork 的。
- fork 自己的侧栏样式 `fork/sidebar/sidebar-look.css` 的搜索框也跟着用大号 `--control-h-large`（原来写死 30px），由 `tests/fork-sidebar-anchors.test.ts` 检查。
- 用例：`tests/mac-controls.test.ts`（上游的新测试文件，随 PR 一起提回）。

### 原生菜单与按下指针（原生菜单已由上游合并）

同样直接改在上游文件里。原生菜单随 beluga-labs/beluga#584 在 2026-11-19 合并；按下指针（应用里的控件是箭头，只有链接是手形，`tests/mac-native-menu.test.ts` 末尾那条）上游还没有，仍是 fork 的。

- `packages/mac/src/components/SpecMenu.tsx`：右键菜单和 ⋯ 下拉（`ActionsContext`、`ActionsDropdown`、`SpecContext`、`SpecDropdown`）在 Mac 的 app 里先交给 `lib/native-menu.ts` 弹 NSMenu；选项下有说明文字或自带标记的菜单仍用网页菜单（和 fork 的 `FitContent` 摆放一起用）。
- `packages/mac/src/lib/native-menu.ts`、`native-menu-model.ts`（新文件）：一次调用建好整个菜单，文字过 `t()`，快捷键、勾选、子菜单、分组，图标和色点按菜单文字颜色画成图片。
- `packages/mac/src/components/Icon.tsx`：导出 `iconShape`，给原生菜单画图标用。
- 按下指针：`styles/base.css` 的 `--press-cursor`（app 里是箭头，浏览器里是手形）；约 45 个 CSS 文件里控件上的 `cursor: pointer` 换成 `var(--press-cursor)`，链接保留手形。fork 自己的 `fork/sharing/sharing.module.css` 的 `.nameButton` 也一样。
- 用例：`tests/mac-native-menu.test.ts`（快捷键转换、原生菜单的行怎么建、控件上不再有手形）。
- 第二轮（`fork/native-2`）：
  - 菜单改由 `src-tauri/src/native_menu.rs` 自己建 NSMenu（不再走 Tauri 的菜单 API）：说明行（subtitle）、分组标题、模板图标、弹出按钮把选中项盖在按钮上。不再有退回网页菜单的情况。
  - 新接入原生菜单的上游文件：`components/Select.tsx`（短列表；带搜索的长列表仍是网页）、`tasks/PickMenu.tsx`（单选、无搜索）、`chat/RunsOn.tsx`、`views/overview/FilterBar.tsx`、`views/TerminalTab.tsx`、`dialogs/native/PersonMenu.tsx`（菜单项抽成 `usePersonMenu`，网页和原生共用）、`dialogs/native/PersonCards.tsx`。
  - 警告框：`components/Alert.tsx`、`dialogs/native/parts.tsx` 的 `Alert` 在 Mac app 里是 NSAlert（`src-tauri/src/native_alert.rs`、`lib/native-alert.ts`）；带表格或复选框的仍是网页。
  - 跟随系统辅助显示：`src-tauri/src/native_menu.rs` 的 `display_options`，`lib/prefs.ts`（`data-glass`、`data-contrast`），`styles/base.css`（关掉窗口内模糊），`styles/tokens.css`（增强对比度）。
  - 文件：`src-tauri/src/native_files.rs`（Quick Look、系统分享菜单），`lib/files.ts`（`quickLook`、`shareFiles`），`layout/panel/FilesTab.tsx`（右键菜单 + 空格键）、`chat/PathLink.tsx`（右键菜单）。
  - 拖出文件：`src-tauri/src/native_files.rs` 的 `drag_files`（NSDraggingSession），`layout/panel/FilesTab.tsx` 的行 `draggable` + `onDragStart`。
  - 打字跳转：`lib/list-typeahead.ts`（新文件），接在 `layout/panel/FilesTab.tsx`、`ChangesTab.tsx`、`ScratchTab.tsx` 的 `onKey`。
  - 原生表单 sheet：`src-tauri/src/native_sheet.rs`（通用的 NSPanel 表单：多行文本带 @ 补全与高亮、文本框、弹出按钮、分段控件、展开三角、底部复选框），`lib/native-sheet.ts`（`useNativeSheet`，React 仍是状态来源）。第一个用它的是 `tasks/NewTaskSheet.tsx`（提交逻辑抽成 `create`，网页版不变）。
  - 也用原生 sheet 的：`fork/plans/NewPlanSheet.tsx`（新建计划，提交逻辑抽成 `create`）、`dialogs/native/WorkSheets.tsx` 的 Fork 与在朋友电脑上运行命令。弹出按钮的选项支持说明行、分组和禁用（`choicesOf` 把 `Select` 的选项原样转过去），另有行内复选框。新建标签（带删除按钮的标签列表）仍是网页。
  - 第三批原生 sheet：`tasks/boards.tsx`（看板）、`tasks/ProjectContextSheet.tsx`、`dialogs/native/ForkToMacSheet.tsx`、`dialogs/native/ImportConversationSheet.tsx`、`dialogs/native/ContinueSheet.tsx`、`plans/PlanSheets.tsx` 的 `PlanModeSheet`（如何运行：三张卡片，下面是改变了什么的提示框）、`dialogs/native/TemplatesSheet.tsx` 的新建模板、`sentinel/NewSentinelSheet.tsx`。原生 sheet 另加按钮行和按钮行左侧的次要按钮。仍是网页的：添加到仪表盘（双栏预览）、拉取请求、项目设置（环境变量编辑器）、收入、Studio 连接、同步的连接表单、模板列表、新建标签，以及没有输入控件的说明类 sheet。
  - 拖出文件也接在 `layout/panel/ScratchTab.tsx`（自己的草稿）和 `claude-code/AgentOutputs.tsx`（这台 Mac 上的输出）。
  - 审计（2026-11-15，PR 39 / 41 / 44）后的修正：原生 sheet 的回调在更新中被系统回调时不再 panic（`peek`/`try_borrow`），正在输入的文本框不被页面回传覆盖，每个 sheet 有编号（更新、关闭只作用于自己），输入规则（`maxLength`/`upper`/`keep`）在原生框里即时生效，复选框可禁用，单选行去掉（已由卡片取代）；原生菜单的标题、分隔线 tag 为 -1；窗口指针改在主线程里取；空路径不拖；警告框随页面卸载收起、内容变了重新弹出；`useNativeSheet` 卸载后不再打开或更新，每次改动后重发让控件显示页面认可的值。修复智能体只在仍在它身上、且最近一次交还之后又有交接时才交还。对比度规则压过自定义配色；几处图标按钮补成常规尺寸。留着的：Quick Look 没按面板控制者协议接入（能用，会打警告）。
  - `src-tauri/Cargo.toml`：直接依赖 `objc2-app-kit`、`objc2-foundation`（版本与依赖树里已有的一致）；`src-tauri/src/lib.rs` 注册这些命令。
  - 原生 sheet 用页面的配色（2026-11-18，`6484483ed`）：`lib/native-sheet.ts` 打开时从 `:root` 读 `--accent`、`--bg`、`--bg-raised` 和深浅色，作为 `palette` 发给 sheet（主题缺某个变量时不发，sheet 用系统自己的颜色）；`<html>` 的主题、强调色变化时重发。颜色解析在 `fork/native/hex-colour.ts`（不带依赖，根目录测试 `tests/fork-native-sheet-palette.test.ts` 直接引它）。`src-tauri/src/native_sheet.rs` 的 `SheetPalette`、`apply_chrome` 按它设外观、卡片和主按钮的颜色；`src-tauri/Cargo.toml` 为此给 `objc2-app-kit` 加了 `NSAppearance`、`NSColorList` 两个 feature。

### 原生 Mac 控件与外壳的逐文件登记（BLG-257 补登记）

BLG-257 查清了 `sync-upstream --report` 的 208 个未登记文件：**没有一个是 M8 改的**（M8 的上游改动只有 `packages/mac/vite.config.ts` 两行，已登记）。其中 206 个来自 `topic/native` 的那一个快照提交 `da1993452`（「Native Mac: controls, menus, sheets, alerts, the sidebar and the calm UI」，从 `archive/main-2026-11-17` 拆出来的），1 个来自 `fork/base`（`CLAUDE.md`），1 个来自 `topic/chinese`/`fork/base`（`zh-CN.json`）。上面「原生控件」「原生菜单与按下指针」两节只用简写路径描述了这些改动（比如 `layout/Toolbar.tsx`），脚本按完整路径找，所以一直显示未登记。下面按改动的性质逐个列出完整路径；原因同上面两节：控件规范 `docs/mac-controls.md` 直接改在上游自己的文件里，因为它本来就要提回上游，所以不能搬进 fork 文件。

- 样式：控件、菜单、侧栏、对话的 CSS（尺寸、边框、按下态、颜色，`docs/mac-controls.md`）（57 个）：`packages/mac/src/agent-term/agent-term.module.css`、`packages/mac/src/call/call.module.css`、`packages/mac/src/call/notes.module.css`、`packages/mac/src/chat/chat.module.css`、`packages/mac/src/chat/mcp-app/mcp-app.module.css`、`packages/mac/src/chat/pr-strip.module.css`、`packages/mac/src/components/ProjectIcon.module.css`、`packages/mac/src/components/alert.module.css`、`packages/mac/src/components/code/code.module.css`、`packages/mac/src/components/form.module.css`、`packages/mac/src/components/graph/graph.module.css`、`packages/mac/src/components/preview/preview.module.css`、`packages/mac/src/components/select.module.css`、`packages/mac/src/components/telemetry-levels.module.css`、`packages/mac/src/components/ui.module.css`、`packages/mac/src/components/views/views.module.css`、`packages/mac/src/dialogs/add-project.module.css`、`packages/mac/src/dialogs/env-settings.module.css`、`packages/mac/src/dialogs/fire-settings.module.css`、`packages/mac/src/dialogs/native/fork-carry.module.css`、`packages/mac/src/dialogs/native/menus.module.css`、`packages/mac/src/dialogs/native/person.module.css`、`packages/mac/src/dialogs/native/sharing.module.css`、`packages/mac/src/dialogs/terminal-settings.module.css`、`packages/mac/src/dialogs/themes.module.css`、`packages/mac/src/gateway/access.module.css`、`packages/mac/src/gateway/gateway.module.css`、`packages/mac/src/issues/issues.module.css`、`packages/mac/src/layout/BranchControl.module.css`、`packages/mac/src/layout/Sidebar.module.css`、`packages/mac/src/layout/SidebarSearch.module.css`、`packages/mac/src/layout/Toolbar.module.css`、`packages/mac/src/layout/panel/panel.module.css`、`packages/mac/src/network/network.module.css`、`packages/mac/src/onboarding/scenes/scenes.module.css`、`packages/mac/src/onboarding/scenes/tour-scenes.module.css`、`packages/mac/src/phone/phone-view.module.css`、`packages/mac/src/plans/PlanCanvas.module.css`、`packages/mac/src/popup/popup.module.css`、`packages/mac/src/pr/pr-conversation.module.css`、`packages/mac/src/sentinel/data.module.css`、`packages/mac/src/sentinel/home.module.css`、`packages/mac/src/sentinel/numbers.module.css`、`packages/mac/src/sentinel/sentinel.module.css`、`packages/mac/src/styles/base.css`、`packages/mac/src/tasks/NewTaskSheet.module.css`、`packages/mac/src/tasks/board-people.module.css`、`packages/mac/src/tasks/tasks.module.css`、`packages/mac/src/team/team.module.css`、`packages/mac/src/threads/threads.module.css`、`packages/mac/src/views/lists.module.css`、`packages/mac/src/views/overview.module.css`、`packages/mac/src/views/overview/filter-bar.module.css`、`packages/mac/src/views/project/main-sync.module.css`、`packages/mac/src/views/usage/recap.module.css`、`packages/mac/src/views/usage/usage.module.css`、`packages/mac/src/views/usage/your-card.module.css`
- TSX/TS：`Button`/`IconButton`/`Select`/`Segmented` 的 `size`、原生菜单与 sheet 的接入、侧栏与对话的结构（`docs/mac-controls.md`，「原生控件」「原生菜单与按下指针」两节）（144 个）：`packages/mac/src/agent-term/ConvoSwitch.tsx`、`packages/mac/src/agent-term/TermPane.tsx`、`packages/mac/src/agent-term/VisualsPanel.tsx`、`packages/mac/src/chat/AskBanner.tsx`、`packages/mac/src/chat/AssistantTabs.tsx`、`packages/mac/src/chat/Attention.tsx`、`packages/mac/src/chat/EditPrompt.tsx`、`packages/mac/src/chat/FindBar.tsx`、`packages/mac/src/chat/PathLink.tsx`、`packages/mac/src/ci/ActionsView.tsx`、`packages/mac/src/ci/RunPage.tsx`、`packages/mac/src/ci/parts.tsx`、`packages/mac/src/claude-code/ActivityView.tsx`、`packages/mac/src/claude-code/AgentMonitor.tsx`、`packages/mac/src/claude-code/AgentOutputs.tsx`、`packages/mac/src/claude-code/BackgroundTasks.tsx`、`packages/mac/src/components/Alert.tsx`、`packages/mac/src/components/ProjectIcon.tsx`、`packages/mac/src/components/Select.tsx`、`packages/mac/src/components/SelectMenu.tsx`、`packages/mac/src/components/code/CodeRefBlock.tsx`、`packages/mac/src/components/graph/FlowGraph.tsx`、`packages/mac/src/components/graph/GraphBlock.tsx`、`packages/mac/src/components/graph/Inspector.tsx`、`packages/mac/src/components/graph/Walkthrough.tsx`、`packages/mac/src/components/markdown/DocFind.tsx`、`packages/mac/src/components/preview/PreviewBlock.tsx`、`packages/mac/src/components/preview/PreviewParts.tsx`、`packages/mac/src/components/ui.tsx`、`packages/mac/src/components/views/Chart.tsx`、`packages/mac/src/components/views/ViewBlock.tsx`、`packages/mac/src/dialogs/AddProjectSheet.tsx`、`packages/mac/src/dialogs/EnvEditor.tsx`、`packages/mac/src/dialogs/EnvRows.tsx`、`packages/mac/src/dialogs/EnvironmentSettings.tsx`、`packages/mac/src/dialogs/FireSettings.tsx`、`packages/mac/src/dialogs/KeyboardSettings.tsx`、`packages/mac/src/dialogs/LocalModelsSettings.tsx`、`packages/mac/src/dialogs/MachinesSettings.tsx`、`packages/mac/src/dialogs/ReportProblemRow.tsx`、`packages/mac/src/dialogs/TerminalThemes.tsx`、`packages/mac/src/dialogs/UpdateSettings.tsx`、`packages/mac/src/dialogs/UsageLimitSettings.tsx`、`packages/mac/src/dialogs/native/ContinueSheet.tsx`、`packages/mac/src/dialogs/native/ForkToMacSheet.tsx`、`packages/mac/src/dialogs/native/ImportConversationSheet.tsx`、`packages/mac/src/dialogs/native/MergeReview.tsx`、`packages/mac/src/dialogs/native/ShareFolderSheet.tsx`、`packages/mac/src/dialogs/native/TemplatesSheet.tsx`、`packages/mac/src/dialogs/native/WorkConfirm.tsx`、`packages/mac/src/dialogs/native/parts.tsx`、`packages/mac/src/gateway/RequestsView.tsx`、`packages/mac/src/gateway/TaskCard.tsx`、`packages/mac/src/issues/IssueComposer.tsx`、`packages/mac/src/issues/IssuePage.tsx`、`packages/mac/src/issues/IssuesView.tsx`、`packages/mac/src/issues/PullsView.tsx`、`packages/mac/src/issues/parts.tsx`、`packages/mac/src/layout/AppMenu.tsx`、`packages/mac/src/layout/BranchControl.tsx`、`packages/mac/src/layout/CategorySections.tsx`、`packages/mac/src/layout/ChatsMenu.tsx`、`packages/mac/src/layout/RightPanel.tsx`、`packages/mac/src/layout/SharedProjects.tsx`、`packages/mac/src/layout/Toolbar.tsx`、`packages/mac/src/layout/panel/ChangesTab.tsx`、`packages/mac/src/layout/panel/FilesTab.tsx`、`packages/mac/src/layout/panel/ScratchSkeleton.tsx`、`packages/mac/src/layout/panel/ScratchTab.tsx`、`packages/mac/src/layout/panel/TerminalPane.tsx`、`packages/mac/src/layout/row-triage-actions.tsx`、`packages/mac/src/lib/files.ts`、`packages/mac/src/lib/prefs.ts`、`packages/mac/src/machines/GettingReady.tsx`、`packages/mac/src/machines/MachinePane.tsx`、`packages/mac/src/machines/StartingThere.tsx`、`packages/mac/src/network/ConversationHeader.tsx`、`packages/mac/src/network/ConversationView.tsx`、`packages/mac/src/network/GroupInfo.tsx`、`packages/mac/src/network/NetComposer.tsx`、`packages/mac/src/network/NetworkSidebar.tsx`、`packages/mac/src/phone/PhoneView.tsx`、`packages/mac/src/plans/PlansView.tsx`、`packages/mac/src/plans/marks.tsx`、`packages/mac/src/popup/RequestPopup.tsx`、`packages/mac/src/pr/PrConversation.tsx`、`packages/mac/src/pr/PrPage.tsx`、`packages/mac/src/sentinel/DataCard.tsx`、`packages/mac/src/sentinel/DataSheet.tsx`、`packages/mac/src/sentinel/DocumentSheet.tsx`、`packages/mac/src/sentinel/MeasureFields.tsx`、`packages/mac/src/sentinel/NewSentinelSheet.tsx`、`packages/mac/src/sentinel/NumberParts.tsx`、`packages/mac/src/sentinel/NumbersCard.tsx`、`packages/mac/src/sentinel/RunPage.tsx`、`packages/mac/src/sentinel/SentinelCards.tsx`、`packages/mac/src/sentinel/SentinelChat.tsx`、`packages/mac/src/sentinel/SentinelHome.tsx`、`packages/mac/src/sentinel/SentinelPage.tsx`、`packages/mac/src/tasks/Brief.tsx`、`packages/mac/src/tasks/NewTaskSheet.tsx`、`packages/mac/src/tasks/ProjectContextSheet.tsx`、`packages/mac/src/tasks/ProofPreview.tsx`、`packages/mac/src/tasks/TaskList.tsx`、`packages/mac/src/tasks/TaskPage.tsx`、`packages/mac/src/tasks/TaskSections.tsx`、`packages/mac/src/tasks/TasksView.tsx`、`packages/mac/src/tasks/boards.tsx`、`packages/mac/src/team/SharedPlans.tsx`、`packages/mac/src/team/Team.tsx`、`packages/mac/src/views/ChatView.tsx`、`packages/mac/src/views/DiffView.tsx`、`packages/mac/src/views/EarningsCard.tsx`、`packages/mac/src/views/FilesView.tsx`、`packages/mac/src/views/Overview.tsx`、`packages/mac/src/views/TerminalView.tsx`、`packages/mac/src/views/UsageView.tsx`、`packages/mac/src/views/WorktreeInfo.tsx`、`packages/mac/src/views/history/CommitDetail.tsx`、`packages/mac/src/views/history/HistoryFilters.tsx`、`packages/mac/src/views/overview/OverviewRows.tsx`、`packages/mac/src/views/project/EarningsSection.tsx`、`packages/mac/src/views/project/EnvAsks.tsx`、`packages/mac/src/views/project/GitHubRow.tsx`、`packages/mac/src/views/project/PullRow.tsx`、`packages/mac/src/views/reader/EditTools.tsx`、`packages/mac/src/views/reader/FileFocus.tsx`、`packages/mac/src/views/reader/FileReader.tsx`、`packages/mac/src/views/reader/PdfView.tsx`、`packages/mac/src/views/reader/component-preview.tsx`、`packages/mac/src/views/room/ConnectionStatus.tsx`、`packages/mac/src/views/usage/Breakdown.tsx`、`packages/mac/src/views/usage/CleanupCard.tsx`、`packages/mac/src/views/usage/EarningsSummaryCard.tsx`、`packages/mac/src/views/usage/Leaderboard.tsx`、`packages/mac/src/views/usage/PlanCard.tsx`、`packages/mac/src/views/usage/Recap.tsx`、`packages/mac/src/views/usage/SessionsCard.tsx`、`packages/mac/src/views/usage/StatsSection.tsx`、`packages/mac/src/views/usage/StorageCard.tsx`、`packages/mac/src/views/usage/YourCard.tsx`、`packages/mac/src/views/worktrees/WorktreeItem.tsx`、`packages/mac/src/views/worktrees/WorktreesView.tsx`、`packages/mac/src/work/NoProjects.tsx`
- 只加了 `size` 的 TSX（规范第 4 步）（2 个）：`packages/mac/src/dialogs/MenuBarSettings.tsx`、`packages/mac/src/dialogs/WebAccessSettings.tsx`
- Tauri 外壳：objc2 依赖、`native_menu`、`native_alert`、`native_files`、`native_sheet` 命令的注册和权限（NSMenu、NSAlert、Quick Look、拖拽、NSSheet）（4 个）：`packages/mac/src-tauri/Cargo.lock`、`packages/mac/src-tauri/Cargo.toml`、`packages/mac/src-tauri/capabilities/default.json`、`packages/mac/src-tauri/src/lib.rs`
- `fork/base`：「Working in this fork」一节，写分支链和规矩（1 个）：`CLAUDE.md`
- `topic/chinese`/`fork/base`：Mac 端的简体中文翻译（`docs/chinese.md`）（1 个）：`packages/mac/src/i18n/zh-CN.json`

### 其余接入点（删掉沉稳模式后补登记，2026-11-23）

沉稳模式（`fork/calm/`）在 2026-11-23 整个删掉：覆盖层、接入点、测试、`calm-check.mjs`、同步脚本里的沉稳检查和它的文档都已去掉，窗口的动效和样子与上游一致。原来登记在沉稳那几节、但不属于沉稳的改动留下来，登记在这里：

- `packages/mac/src/App.tsx`：`useReplyLanguage()`，智能体按窗口的语言回答（设置 › 通用）。
- `packages/mac/src/network/StatusMenu.tsx`：侧栏底部卡片里的账号头像 32px，去掉上箭头（见上面「侧边栏」一节）。
- `packages/mac/src/onboarding/onboarding.module.css`：按钮用原生的按下指针 `--press-cursor`；Reduce Motion 下停掉 `heroSoft` 的光泽和 `beam`（上游缺口）。
- `packages/mac/e2e/selection-bar.spec.ts`：拖选前把那一行滚进视野并立刻拖，没选中字就重来（最多 5 次），回答还在画时日志仍在跟最新一行。
- `packages/mac/e2e/sidebar-calm.spec.ts`：用例名跟着侧栏底部卡片改（Usage 在卡片里）。

### 手机协议的 minor 编号（2026-11-24 起跟上游一致）

fork 原来在 `src/companion/protocol.ts` 里接在上游后面编自己的 minor（角色、架构师、修复智能体、Studio Gate 等，最后停在 1.64）。这些 fork 自己的协议内容 2026-11-18 已经全部撤掉，1.64 只剩一个号；2026-11-24 同步上游 #626（它用了 1.60）后，`protocol.ts` 整份改用上游的，`COMPANION_PROTO.minor` 跟上游走。fork 的手机报 64 也没关系：两边都只按对方的 minor 够不够来开功能，手机比 Mac 新照常能用。以后 fork 自己要加手机协议内容，再接在上游最大值之后编号，并在这里写明。

### 版本号（脚本自动处理）

- `packages/mac/package.json`、`packages/mac/src-tauri/tauri.conf.json`

### 计划的角色：以上游为准（2026-11-18）

计划谁规划、谁建造、谁检查，用上游 BLG-982 的那一套（`planner` / `agent` / `checker`，`plans.setRoleAgent`，新建计划里的一句话和计划页头部的 agents 按钮，手机协议 1.58）。fork 原来的那一套在 2026-11-18 整个删了：按档位分工（架构师每个里程碑先写设计稿、疑难修复智能体、计划设置表）、自动路由（`autoRoute`，没指定 agent 的任务按难度挑模型）、模型失效的升级梯子和失效模型记录、“谁做的”、任务卡片上的模型标签。上游文件里它们的改动都恢复成上游原样；手机协议里它们占过的 1.59–1.61、1.63 不再使用。旧的 plans.json 里留下的 `archAgent`、`fixAgent`、`checkAgent` 读进来不起作用。

留下的、不属于角色的两处修复：

- `src/core/plans/pilot.ts`、`src/core/plans/plan-git.ts`（`hasBranch`）、`tests/plans.test.ts`、`tests/plan-milestone-agent.test.ts`：任务的分支已经随前一个里程碑合并、删掉时，里程碑照样通过，不再去合并它
- `packages/mac/src/plans/PlanPage.tsx`、`PlanChat.tsx`、`PlanOutline.tsx`、`PlanDetails.tsx`、`plan-ask-model.ts`（`tests/mac-plan-decide.test.ts`）：你要做的任务点 Decide…，计划的对话打开并滚到这个任务的卡片
- `packages/mac/src/plans/plans.module.css`：末尾三行，窄屏时操作换到计划名下面（BLG-124）

任务卡片上的 agent 和模型由上游 beluga-labs/beluga#650 收下（`packages/mac/src/plans/TaskAgentChip.tsx`）。2026-12-01 同步时删掉了 fork 自己的那份（`fork/plans/TaskAgentChip.tsx`、`task-agent.module.css`、`src/fork/plans/task-agent.ts`、`tests/fork-task-agent.test.ts`）。

### ACP 智能体（已由上游合并：beluga-labs/beluga#626，2026-11-24）

ACP 核心、内置清单、Registry、你的 ACP 智能体、它们的用量和"按项目规则运行 Antigravity"，由上游 #626 收下（之前的 #612 收下了核心本身），fork 不再有自己的副本，这几处以上游为准。fork 只在上游文件上留几处自己的东西：`packages/mac/src/dialogs/AcpAgentsSettings.tsx` 用设计准则那批的共用 `errorWords`（见下一节），`src/agent/runtime/acp/` 里等后台命令结束（`backgroundCommands`、`waitForBackground`，在 `topic/fixes` 上，还没提上游），以及 agy 的 MCP（`feat/agy-mcp`，已在 `topic/fixes`）。另外 fork 撤回了上游 #657：Antigravity 仍在 ACP 列表里。

### 设计准则与主题补齐（`feat/design-system`，按上游写法，2026-11-24）

`docs/design.md`、`docs/glossary.md`、`src/shared/error-text.ts`、`tests/design-guards.test.ts` 是新文件。改到的上游文件：每套主题重绘合并、通话、删除按钮的颜色和步骤输出的终端色（`lib/themes.ts` 的 `derived`、`themeAnsi`）；31 个文件里本地的 `errorText` 换成共享的；文档里的「柔和粉彩」改成和代码一致。fork 自己的 `packages/mac/src/dialogs/AcpAgentsSettings.tsx` 也改用共享的 `errorWords`。准备提给上游；上游合并后以上游为准。

`CLAUDE.md`、`docs/companion.md`、`docs/mac-controls.md`、`packages/mac/src/chat/BtwCard.tsx`、`packages/mac/src/chat/ChatImages.tsx`、`packages/mac/src/chat/ChatKeys.tsx`、`packages/mac/src/chat/Composer.tsx`、`packages/mac/src/chat/DialogueCard.tsx`、`packages/mac/src/chat/KeyPasteCard.tsx`、`packages/mac/src/chat/QueueTray.tsx`、`packages/mac/src/chat/steps/steps.module.css`、`packages/mac/src/chat/use-attachments.tsx`、`packages/mac/src/components/blocks/blocks.module.css`、`packages/mac/src/dialogs/AddProjectSheet.tsx`、`packages/mac/src/dialogs/ExternalAgentsSettings.tsx`、`packages/mac/src/dialogs/LocalModelsSettings.tsx`、`packages/mac/src/dialogs/TracesSettings.tsx`、`packages/mac/src/dialogs/WebAccessSettings.tsx`、`packages/mac/src/dialogs/native/MergeReview.tsx`、`packages/mac/src/lib/chunks-model.ts`、`packages/mac/src/lib/commands.ts`、`packages/mac/src/lib/dictation.ts`、`packages/mac/src/lib/files.ts`、`packages/mac/src/lib/remote-open.ts`、`packages/mac/src/lib/themes.ts`、`packages/mac/src/network/ChatFiles.tsx`、`packages/mac/src/plans/PlanChat.tsx`、`packages/mac/src/plans/WaitingLine.tsx`、`packages/mac/src/plans/plan-send.ts`、`packages/mac/src/views/Overview.tsx`、`packages/mac/src/views/ProjectHome.tsx`、`packages/mac/src/views/history/CommitDetail.tsx`、`packages/mac/src/views/history/use-history.ts`、`packages/mac/src/views/project/MainSyncBar.tsx`、`packages/mac/src/views/reader/EditTools.tsx`、`packages/mac/src/views/worktree-info-state.ts`、`packages/mac/src/views/worktrees/WorktreesView.tsx`、`tests/app-themes.test.ts`

### Over SSH：Beluga 退出时 ssh 配对一并结束（886b0ec13：留在 fork，不提回上游）

上游 3.5.0 起 src/machines/machines.ts、tests/machines-ssh.test.ts 与上游一致（上游有了同样的结束处理），这里的差异已经没有了。

原因：「Over SSH」添加电脑时起的 `ssh … beluga pair --computer` 要随 Beluga 退出一起结束，不能等配对在那边过期；停止中的 `sshPairStart` 也要拒绝新配对。这是 fork 的功能，上游没有。

- src/machines/machines.ts：关闭时停掉 `this.ssh`；停止中不再接受新的 SSH 配对
- tests/machines-ssh.test.ts：对应的用例

### 设置里打开的表单盖在设置窗口之上（BLG-213：留在 fork，不提回上游）

原因：上游的设置窗口是 `z-index` 44/45，`FormSheet`（表单弹窗）是 40/41，所以从设置里打开的表单（Studio 的「连接到 Studio…」、项目的 worktree 环境等）会被设置窗口盖住、无法输入。上游自己的做法是原生 sheet，不受影响；fork 的 Studio 入口在设置里，需要抬高。`FormSheet` 渲染时若页面上有设置窗口（`[data-settings]`），就加 `data-over-settings`，层级 48/49（仍低于 alert 50）。从项目 ⋯ 菜单等处打开时属性不出现，表现不变。

- packages/mac/src/components/FormSheet.tsx：渲染时判断设置是否打开，两处加 `data-over-settings`
- `packages/mac/src/dialogs/sheet.module.css`：`[data-over-settings]` 的 48/49
- `packages/mac/src/dialogs/Settings.tsx`：设置窗口的 `data-settings` 标记（判断用）

已知限制：设置叠在引导页上时（`[data-over-welcome]`，`settings.module.css` 的 86/87），48/49 仍不够，从设置里打开的 FormSheet 会被盖住；BLG-213 没有加更高的 `'welcome'` 档。这条窄路径（引导页上开设置再进 Studio）留着将来一起处理。

### 菜单完整显示、中文不带结尾的“…”

- `packages/mac/src/components/SpecMenu.tsx`、`packages/mac/src/components/SpecMenu.module.css`、`packages/mac/src/chat/RunsOn.tsx`、`packages/mac/src/dialogs/native/PersonCards.tsx`、`packages/mac/src/dialogs/native/PersonMenu.tsx`、`packages/mac/src/tasks/PickMenu.tsx`、`packages/mac/src/views/TerminalTab.tsx`、`packages/mac/src/views/overview/FilterBar.tsx`

### git 输出固定用英文（上游已采纳：beluga-labs/beluga#566）

原因：中文系统下 git 的提示是中文，Beluga 按英文原话判断 git 的结果（冲突、没有改动、分支不存在等）会判断错（见 `docs/reports/plan-roles-git-locale.md`）。上游 #566 收下了 `git.ts`、`pr.ts`、`archive-git.ts` 的部分（`GIT_IN_ENGLISH`），这几处以上游为准。fork 只剩上游没覆盖的一处：

- `src/machines/ready.ts`、`tests/machines-ready.test.ts`：在另一台电脑上 clone 时也加 `LC_MESSAGES=C LANGUAGE=C`
- fork 自己的测试 `tests/git-locale.test.ts`：中文环境下真跑 git，验证上游的 `GIT_IN_ENGLISH`

### 中文输入法组字时 Enter 只选词（上游已采纳：beluga-labs/beluga#573）

上游收下了整套做法（packages/mac/src/lib/ime.ts、`lib/ime-guard.ts`、`lib/install-ime-guard.ts`，`main.tsx` 一行），fork 不再改任何文件：原来的 `packages/mac/src/fork/boot.ts`、`fork/ime-guard.ts`、`e2e/fork-ime.spec.ts` 已删，测试用上游的 tests/ime.test.ts、tests/ime-guard.test.ts、packages/mac/e2e/ime.spec.ts。原因和经过见 `docs/reports/plan-roles-ime.md`。

### 适合提回上游的通用修复

- 设置窗口标题和搜索框固定、只有列表滚动：`packages/mac/src/dialogs/Settings.tsx`、`packages/mac/src/dialogs/settings.module.css`
- 路径上不存在的图片显示为“缺失”：`packages/mac/src/chat/images.ts`、`src/agent/prompt.ts`、`src/agent/run-instructions.ts`、`tests/mac-chat-images-cache.test.ts`
- 本地模型在自己的文件夹里运行 Claude Code：src/agent/runtime/local.ts、tests/local-endpoints.test.ts（上游 3.4.0 合并了 #500 的最终版：设置文件改为清理过的副本；同步时 `endpoint-home.ts` 以上游为准）
- `/` 列表跟随链接的技能和命令：`src/core/claude-code/skills.ts`、`tests/skills.test.ts`
- 用量时间轴的「Now」线不挡悬停（`pointer-events: none`，标记不是点击目标）：`packages/mac/src/views/usage/stats.module.css`
- e2e 夹具：预热太久的 demo daemon 不复用（它的时钟已经走过 demo 的定时事件），超过 45 秒就另起一个：packages/mac/e2e/fixtures.ts
- Linux 机器测试先探测 UDP/TCP/子进程，被沙箱挡住就跳过并说明原因，而不是等配对超时：tests/machines/linux-computer.test.ts
- 任务需要你出手时用卡片提问，停下时显示它最后说的话：src/core/plans/prompt.ts、src/core/plans/watchdog.ts、src/core/plans/model.ts、src/core/notify.ts、src/companion/needs-you.ts、packages/mac/src/plans/plans-model.ts、tests/plans-watchdog.test.ts、tests/notify.test.ts、`tests/plan-milestone-agent.test.ts`（上游 3.4.0 合并了 #511 的最终版：按钮仍叫 Resume，原话放在说明里；同步时这几处文案以上游为准，`passable` 也加上了合并失败后可再次通过）

### 从其他 fork 移植的修复（2026-11-12）

都是对所有人有用的修复，原样（或按本 fork 调整后）cherry-pick 进来，提交说明里有 `cherry picked from` 原提交。上游合并同样的改动后，这里的差异就消失；上游合并的是改过的版本时，同步时以上游为准。

- 目录搜索打不开凭据文件、朋友的 Claude 不继承 daemon 的环境变量、损坏的 identity.json 不被覆盖（faufderhar/beluga `fcc78b30`，未提上游）：src/agent/policy.ts、src/agent/runtime/claude/runner.ts、src/net/crypto.ts、tests/policy.test.ts、tests/identity.test.ts。上游 3.4.0 合并了最终版（#490），同步时 `policy.ts` 的目录搜索、`identity-load.ts` 以上游为准，只留 fork 的 `decideCustomerTurn`
- macOS 上 `ps` 卡住会让归档一直挂着；测试用独立的系统 HOME（gardinermichael/beluga `f97b40a9`，未提上游）：src/workspaces/test-procs.ts、tests/setup.ts、tests/background-tasks.test.ts、tests/delete-unpushed.test.ts、tests/friend-share/fork.test.ts、tests/friend-share/projects.test.ts、tests/other-worktrees.test.ts、tests/smart-archive.test.ts。上游 3.4.0 合并了最终版（#491），同步时以上游为准
- Codex 把 Beluga 自己工具的调用交给 Beluga 的权限检查（`default_tools_approval_mode: 'approve'`；JoeHosman/beluga `1816d986`，未提上游）：src/agent/runtime/codex/runner.ts、tests/codex-parity.test.ts
- ~~MCP 服务需要登录时，会话里直接点 Sign in~~：上游 3.3.0 合并了 #427 的最终版（agent 调 `mcp__beluga_mcp__mcp_sign_in` 登录，没有会话里的提示条），同步时撤掉了这里移植的早期版本，以上游为准。
- Autopilot 不再放过合并失败的里程碑（voshond/beluga `5accb683`）：`src/core/plans/pilot.ts`、`tests/plans.test.ts`。上游 3.4.0 合并了最终版（#493），同步时以上游为准
- 回答 agent 提问时附的图片（voshond/beluga `a577f13f`）：src/core/attachments.ts、src/agent/runtime/claude/runner.ts、packages/mac/src/chat/use-attachments.tsx、packages/mac/src/plans/PlanAsk.tsx、`packages/mac/src/plans/plan-ask.module.css`、tests/attachments.test.ts
- zsh 接受 agent 写的 bash（voshond/beluga `2563a35f`；上游没有 `INSTRUCTION_PIECES`，改成接进 `runInstructions` 的字符串）：`src/agent/prompt.ts`、`src/agent/run-instructions.ts`、src/agent/runtime/claude/runner.ts、src/agent/runtime/claude/terminal.ts
- 审计 PR 24 后的修正（2026-11-13，提交 `554152d3f`）：目录搜索带自己的 glob 时不再被换掉；`~/.beluga/attachments` 可读（回答里的图片才读得到）；`identity.json` 损坏时 daemon 照常启动（一次性身份，文件不动）；朋友的运行保留 Claude Code 自己的设置变量；zsh-compat 在 Windows 上不设、文件整写。src/agent/policy.ts、src/core/shares.ts、src/machines/identity-load.ts、src/net/crypto.ts、src/agent/runtime/claude/runner.ts、src/agent/runtime/claude/zsh-compat.ts，以及对应测试。
- Studio 客户回合的目录搜索也查打开的凭据文件（`a663330e3`，fork 自己的，留在 fork）：src/agent/policy.ts 的 `decideCustomerTurn`、tests/policy.test.ts。
- 以上通用修复提回上游的 6 个 PR（beluga-labs/beluga #490–#495）已于 2026-11-13 全部合并，3.4.0 / 3.5.0 起这些文件与上游一致（src/agent/policy.ts 里 Studio 客户回合那部分是 fork 自己的，仍留着），同步 3.5.0 时从「改了上游的文件」清单里消失。

### topic/plans 的逐文件登记（M9 补登记，2026-11-18）

M9 合并后 `sync-upstream --report` 在这个分支上查出的未登记文件。全部是这个分支自己的改动（快照提交 `1556b0730` 以及之后改用上游计划角色的几个提交），按用途登记：

- Antigravity：2026-11-20 由上游 beluga-labs/beluga#593 合并（运行时 `src/agent/runtime/antigravity/` 及其接入点现在都是上游的），fork 的那份已在同步时换成上游的。fork 在这里只剩 `src/workspaces/manager.ts` 的 `hasBranch`。
- 计划里“Decide…”直接打开那张卡片（并滚到它）：`packages/mac/src/plans/plan-ask-model.ts`、`packages/mac/src/plans/PlanChat.tsx`、`packages/mac/src/plans/PlanDetails.tsx`、`packages/mac/src/plans/PlanOutline.tsx`
- 计划与 worktree 的原生 sheet（`lib/native-sheet.ts`）：`packages/mac/src/plans/PlanSheets.tsx`（如何运行，`AUTONOMY_ICON` 导出给新建计划用）、`packages/mac/src/dialogs/native/WorkSheets.tsx`（Fork）
- 原生控件的 `size`（`docs/mac-controls.md`，与「原生控件」一节同一规范，这几个文件只有这个分支还在改）：`packages/mac/src/tasks/parts.tsx`、`packages/mac/src/views/ProjectHome.tsx`

### Mac 原生走查（2026-11-18）

对照 macOS 自带应用做的走查，改稿在 Claude Design 的「Beluga topic/native · Mac 原生走查」（1a 总览、1b 工作树、1c 设置）。外观规则都在 `packages/mac/src/fork/native/native-look.css`，由 `fork/sidebar/index.ts` 一并引入（侧栏在每个窗口里都有），每条都只在 `:root[data-os='mac']` 下生效（Windows、Linux 保持上游的样子）；总览的列头是 fork 自己的组件 `fork/native/OverviewHeader.tsx`。锚点在 `tests/fork-native-look.test.ts` 里检查。

- 工具栏的分支步骤（Create PR 和 ▾）画成普通的有边框按钮，不用强调色，和 macOS 工具栏的惯例一致；失败、已合并和 Merge 保留各自的颜色。
- 总览：在分组上方加一行列头（名称、分支、状态、详情、更新于/大小，`fork/native/OverviewHeader.tsx`），名称和最后一列可以点击排序，和 Recent ▾ 菜单改的是同一个偏好；行高 28pt，和 Finder、Mail 的列表一样。
- 项目的标签（Active、Can merge、GitHub、PR 等）改用真正的 0.5px 边框：原来的 0.5px 内阴影在 WebKit 里两端会画糊。

走查里的其他几条（空聊天的建议按钮只留文字、分支状态改成一行文字、Changes / History 改成文字切换、设置画成独立窗口的样子）在 2026-11-23 删掉；底部终端和检查器的标签在同步上游 3.7.0 时已换成上游的 Dockview 标签（beluga-labs/beluga#596）。

改上游文件只有一处：

| 文件 | 改了几行 | 原因 |
| --- | ---: | --- |
| `packages/mac/src/views/Overview.tsx` | 2 | 引入并放置 `OverviewHeader`（列头），排序仍用总览自己的偏好 |

#### Liquid Glass（macOS 26 的外观）

由上游 beluga-labs/beluga#584 收下：规则写在各组件自己的样式里，开关是 `:root[data-os='mac'][data-transparency='full']`（`docs/mac-controls.md`「Liquid Glass」）。fork 原来的覆盖层 `fork/native/liquid-glass.css` 已在 2026-11-19 同步时删掉。`lib/prefs.ts` 的 `data-glass` 仍保留，它只管跟随系统「减少透明度」时关掉窗口内的模糊（`styles/base.css`）。

检查器的视图标签（改动 · 文件 · 草稿 · 信息）原来由 fork 在 `native-look.css` 里画成居中、等宽的分段；2026-11-21 同步上游 3.7.0 时删掉，现在是上游 Dockview 的标签（beluga-labs/beluga#596）。

### 智能体排班与限额轮班工场（2026-12-01，`src/fork/workforce/`）

本机接入的每个智能体与模型都有自己的能力档位、成本性质与擅长领域，按任务性质自动分派；达到用量上限时对应配额桶自动下线休息，由在岗模型立即接替推进，并支持初稿异构交叉会审与任务中 `consult_specialist` 跨界只读会诊（见 `docs/superpowers/specs/2026-12-01-workforce-design.md`）。核心与界面实现均在 `src/fork/workforce/` 与 `packages/mac/src/fork/workforce/`，上游文件只留接入点：

- 设置与状态同步：`src/shared/settings-schema.ts`、`src/machines/sync.ts`、`src/core/store.ts`、`src/ipc/api.ts`、`packages/mac/src/dialogs/Settings.tsx`、`tests/mac-settings-search.test.ts`（及 `packages/mac/src/fork/settings-index.ts`、`packages/mac/src/i18n/zh-CN.json`）
- 计划自动分派、任务卡预览与全岗位限额换班：`src/core/plans/task-agent.ts`、`src/core/plans/pilot.ts`、`src/core/plans/watchdog.ts`、`src/core/plans/work.ts`、`src/core/board/launch.ts`
- 任务启动选人与跨界只读会诊工具：`src/core/board/work.ts`、`src/agent/types.ts`、`src/agent/board-tools.ts`、`src/agent/policy.ts`

### Studio 手机与 Pad 双端融合工作台（2026-12-06，`packages/companion/*/fork/studio/`）

Studio 前端只做手机与 Pad 版（不做 Mac 桌面端），合入 `packages/companion/`：手机端采用 Bento 总览 + 筛选胶囊 + 行内拍板 + 底部 52pt 新需求主按钮；Pad 横屏（`width >= 900`）切换为左侧 72pt 导航窄轨 + 上半 `5:7` 多态白模/交付预览舞台 + 下半 `8:4` 双列项目联动与工人排班/交付物双页签。实现均在 `packages/companion/lib/fork/studio/` 与 `packages/companion/components/fork/studio/`，上游文件只留极薄接入点：

- 平板支持与旋转解锁：`packages/companion/app.json`、`packages/companion/lib/fullscreen.ts`、`packages/companion/app/_layout.tsx`
- 双端页签导航轨与 B+C 融合首页挂载：`packages/companion/app/(tabs)/_layout.tsx`、`packages/companion/app/(tabs)/index.tsx`

