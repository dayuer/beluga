# 智能体排班与协作工场（Workforce）：自动分派、限额轮班与异构协商

- 日期：2026-12-01
- 分支：`feat/workforce`（基于 `topic/plans`）
- 原则：新逻辑集中在 `src/fork/workforce/` 与 `packages/mac/src/fork/workforce/`；每个触碰的上游文件不超过 3 行接入点（遵循 `docs/fork.md`）。

## 1. 目标

把本机接入的每一个智能体与模型（Claude 订阅、Codex、Antigravity、其他 ACP 智能体、Local API / Ollama）当作流水线上的**在编工人（Worker）**：

1. **无需手动指定 Agent**：实施计划（Plan）和执行任务时默认自动运转；手选 Agent 仅作为显式覆盖。
2. **按成本、能力与领域专长派活**：每个模型有自己的能力档位（`frontier` / `workhorse` / `fast`）、成本性质（`free` / `subscription` / `metered`）和擅长领域（`architecture` / `backend` / `ui` / `review` / `testing` / `docs`），按任务的特征自动匹配最佳在岗工人。
3. **工人到限下线休息，替补秒接棒，流水线不停**：
   - 事前读取实时配额窗口（`Profile.usages` 的 5 小时/周窗口及按模型/分组的子窗口），体力耗尽的配额桶直接进入休息席，濒临上限的自动降权；
   - 事中任何岗位（Builder 任务、Planner 主控、Checker 验收、Reviewer 审稿、专家会诊）撞上 `usage_limit`，立即将该配额桶送入休息席直到 `resetsAt` 自动返岗，同时当场把会话切换到下一顺位在岗工人（跨 runtime 自动携带交接上下文）继续推进，0 秒等待；
   - 只有本机全部可用工人都进入休息席时，才退回等待最早恢复的工人自动复工。
4. **受控的多模型互相协商**：
   - **异构规划会审与验收**：Reviewer 与 Checker 优先挑选与 Planner / Builder **不同模型家族（vendor）**的在岗工人，消除同源盲区；新计划初稿完成后可自动触发异构审查并打回收敛；
   - **跨界只读会诊（`consult_specialist`）**：执行任务的工人在遇到跨领域难题时，可调用 `mcp__beluga_board__consult_specialist` 向在岗的对应领域专家发起单轮只读会诊（仅允许 `Read`/`Glob`/`Grep` 查看代码，严禁改动文件）；
   - **疑难自动升档**：同一任务连续停滞或里程碑连续验收未过时，自动升档移交给在岗的 `frontier` 强模型处理。

## 2. 模块划分

```
src/fork/workforce/
  schema.ts        zod 配置结构（WorkforceSettings：总开关、自动交叉会审开关、模型画像覆盖表），浏览器安全
  profiles.ts      内置模型家族画像推断（档位、成本、领域专长、厂商家族）与用户覆盖合并，浏览器安全
  bench.ts         配额桶映射（Claude 分模型周窗口、Antigravity 模型组、Local endpoint 等）与休息席状态机，浏览器安全
  dispatch.ts      任务特征提取（路径/标签/估点/目标）与多维评分选人（专长 + 档位 + 成本 + 配额余量 + 异构加成），浏览器安全
  task-chip.ts     供 src/core/plans/task-agent.ts 调用的任务卡预览选人，浏览器安全
  types.ts         上游最小接入点类型定义（WorkforcePilot、WorkforceOnLimit、ConsultFn）
  consult.ts       跨界专家只读会诊执行器（基于 runtime.complete，撞限自动标记休息并顺延下一位专家）
  director.ts      流水线总调度器：组装钩子、监听 checker/reviewer 撞限换班、新计划异构角色分配与初稿交叉会审、失败升档
packages/mac/src/fork/workforce/
  WorkforceSettings.tsx  设置 › 智能体中的排班工场开关、在岗/休息状态与模型画像微调面板
```

## 3. 配额桶与轮班规则（Shift Roster）

不同运行时的限额粒度不同，不能一刀切封禁整个 runtime：

| 运行时 | 配额桶键（Bucket Key） | 说明 |
|---|---|---|
| `claude` | `claude`（总 5h/周）与 `claude:<family>`（如 `opus`、`sonnet`、`fable` 独立周窗口） | 单个高阶模型周配额满时，仅该子桶休息，Sonnet/Haiku 继续在岗；总 5h 满时整个 `claude` 休息 |
| `antigravity` | `antigravity:gemini` 与 `antigravity:claude-gpt` | 对应 `agy -p /usage` 的 `Gemini Models` 与 `Claude and GPT models` 两个独立配额池 |
| `local` | `local:<endpoint>` | 如 `local:bigmodel` 与 `local:deepseek` 各自独立限流，本地 Ollama 永不限流 |
| `codex` / `copilot` / 其他 ACP | `<runtime>` | 按各自账号配额池独立休息与恢复 |

## 4. 上游文件接入点清单（每处 ≤ 3 行）

- `src/shared/settings-schema.ts`：引入并挂载可选的 `workforce: WorkforceSettings.optional()`（2 行）
- `src/core/plans/task-agent.ts`：未手选 Agent 时调用 `forkTaskAgent` 展示自动分派结果（2 行）
- `src/core/plans/pilot.ts`：`PilotDeps.workforce` 钩子，接管里程碑首任务选人与任务间专长接力切换（3 行）
- `src/core/plans/watchdog.ts`：`WatchdogDeps.onLimit` 钩子，Builder 与 Planner 撞限秒切在岗替补并唤醒（3 行）
- `src/core/plans/work.ts`：`PlansWorkDeps.workforce` 钩子，新计划 Planner、里程碑 Checker 与草稿 Reviewer 自动选异构在岗工人（3 行）
- `src/core/board/work.ts`、`src/agent/types.ts`、`src/agent/board-tools.ts`、`src/agent/policy.ts`：为自有任务运行挂载 `consult_specialist` 只读专家会诊工具（各 1–3 行）
- `src/core/board/launch.ts`：启动与停止 `WorkforceDirector`（2 行）
- `packages/mac/src/dialogs/Settings.tsx`、`packages/mac/src/fork/settings-index.ts`：挂载 `WorkforceSettings` 设置组与搜索索引（2 行）
