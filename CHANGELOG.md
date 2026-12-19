## 0.66.1 · 2026-12-19

- 机读动作清单：只读复核者与总 Bot 的每轮提示开头带一段 `[TURN ACTION POLICY]` 结构化块，列出本轮可用工具、可查询动作与禁用项——边界在开始时声明，不再靠撞拒绝试错（采纳审阅 bot 反馈）。该块与宿主工具守卫、teamkit 动作白名单共用同一常量来源，提示口径与强制口径不会漂移；拒绝消息同步列出全部可查询动作。独立任务（isolated job）声明共享档案不可用。

## 0.66.0 · 2026-12-19

- 投递链修复：ACP/CLI 发送失败与失效绑定都产生可见的 send-failed 事件并携带 threadId；停止房间会取消所有链、结清在途工作单、落盘失败原因而不是丢弃队列。
- 请求体上限：所有路由统一 16 MB 请求体上限，超限返回 413 JSON，不再因巨大正文崩溃路由。
- 模型路由缓存失效自检：模型配置变化后 routeCache 逐项自检，未配置的提供方立即清除，不再沿用陈旧路由。
- 共享事实防伪造：bot 的 fact-update 走审批卡（现值/改为），房间外直连拒绝；基础事实注入改为围栏包裹的系统通知，不可再伪造第二个指令块。
- 主机事实快照（host-facts）：成员与总 Bot 可读取带缓存的主机平台、CPU/AVX2、内存、时区与工具版本快照，替代逐条试错探查。
- 工作单与便签上限：SuperNotes 200 条、BotNotes 每轮 12 条、重复工作单 2 分钟幂等去重；审批台账满员时拒绝新请求而非无限增长。
- 界面：周切换按本地日期计算（修 UTC+8 跳周）；编辑重发不再吞草稿；`/命令 参数` 直达执行；总 Bot 派工显示为派工而非用户消息；atlas 统一显示「总 Bot」；模型目录加载失败显示原因；markdown 引用/表格/裸相对链接修复；引用跳转只发生一次；未读只计真实对话行；产物列表截断提示；总 Bot 房间不再提供注定被拒的例程表单；换房清空成员筛选；手机端弹层钳制在视口内；用量零数据显示占位；时间标签不折行；移除全部教程性提示文案。
- 上限加固：人设 8000 字、例程/剧本各维度上限、YAML 块标量拒绝并提示写法；discover 目录扫描按 id 去重；studio 脏数据隔离加载。

## 0.65.0 · 2026-12-19

- 用量缓存字段改为如实展示：只有上游实际提供缓存读/写统计时才计算命中率；上游未报告时显示 `—`，不再误显示为 `0%`。累计时只为已报告缓存的调用计算分母，历史非零缓存记录仍可读取。
- 手机输入栏发送按钮修复：移除占用宽度的星星快捷按钮及其「总结进展／建议分工／建任务」弹窗，窄屏工具栏固定单行并按可用宽度收缩，发送按钮不再挤到输入卡外。
- 门禁兼容 Android PWA 从主屏恢复时的请求标记：仅规范化同源 Origin 或无 Origin 的顶层文档启动，外站与 `null` Origin 继续拒绝。

## 0.64.0 · 2026-12-18

- 派工自动同步任务板：成员间派工、总 Bot 工作单与多人派工自动创建带 `dispatchKey` 的任务，实际执行时自动认领，回复后自动完成；重复派工按身份去重，暂停/恢复沿用同一任务，失败或停止回到待认领并保留原因，不再与手工任务板脱节。
- 回调结构化包：`callback` 与 `supervisor-callback` 事件携带结构化 `pack`，包含房间、话题、成员、任务状态、工作单回报/核验/交付状态、产物与证据入口；新增 `/callbacks` API 及 `teamkit` / `supervisor` 的 `callbacks` 动作，工作单同时保存最新回调包。
- 周报 / 时间线：协作记录改为按周查看，支持上一周、下一周和本周跳转，按天分组展示消息、派工、回调、任务和失败记录，并汇总每周回复、派工、回调、新建/完成任务与失败数。
- 中文事件搜索增强：全库搜索从仅消息正文扩展到全部协作事件，支持空格分隔的多关键词 AND 检索，可搜索中文成员名、任务、派工、回调、工作单编号、事件类型和状态，同时保留中英文事件标识。
- 其他：自动任务与原生 Team 任务板可并存，按任务 ID 选择更新路径；任务详情显示上次失败原因；移除待认领任务上不符合状态机的“直接完成”按钮。

## 0.63.0 · 2026-12-17

- 房间任务板兜底：关闭原生 Agent Teams 的房间改用房间自有任务板，支持创建、依赖阻塞、认领、完成、释放、重开与版本冲突校验；任务数量与状态随房间持久化，旧房间不再因原生任务板报错而只显示空列表或静默失败。
- 总 Bot 工作单恢复：暂停检查点记录工作单 ID；总 Bot 派给房间主 Bot 的普通工作单也可在「继续」后恢复并回传结果，不再报「没有可恢复的检查点」。
- 询问窗口：新增「取消」按钮与取消接口（发送 ask-cancelled 事件，原因 operator）；已回复事件包含结构化的选项与自定义文本；弹窗打开时接管键盘焦点并在关闭后还原。
- 审批卡：网络中断、登录过期、5xx 等暂态失败保留按钮可重试并显示错误；批准/拒绝成功后立即更新卡片，不再误标「已失效」。
- 外部 ACP Agent：权限请求进入审批中心并真正解除被阻塞的 JSON-RPC；ACP 与本地 CLI 按房间工作区作为启动目录，工作区切换会重建到期会话；回合结束清理残留权限请求。
- 自动审批加固：`find -delete/-exec/-ok/-fprint*`、`date -s/--set`、`git --output/--ext-diff` 等带写入副作用的「只读」命令不再自动放行。
- 产物归属：聊天里的本地产物链接携带成员与会话来源，切换工作区后旧消息中的产物仍能打开；未归属产物在数据面板与总 Bot 概览中单列，并可按记录根目录打开。
- 模板重导入：保留房间响应策略、中继深度、工作区绑定、房间/成员执行权限锁与暂停中的回合；模板显式声明的策略仍可更新。
- 界面修复：`@` 文件选择器在连续输入时不再丢弃请求且每次打开刷新；编辑旧消息会保存并在取消/发送后恢复原草稿；发送中切换房间不再锁住新房间输入框；工作区选择器随工作区变更刷新；Esc 可关闭产物面板与建房间面板；移除旧 WebKit 不支持的 ES2023 数组方法。
- 用量与产物历史归属：同一 Bot 重导入模板不再清空累计 Token/缓存统计与产物历史；复制成员或房间时新副本从零用量、空产物历史开始，避免重复计量和错误归因。
- 产物历史按工作区根目录 + 相对路径保存：切换工作区后同名产物不再覆盖旧记录；数据面板按根目录分组，文件接口只接受该成员历史中记录的根目录并保留显式 `root` 选择。
- 总 Bot 提议工作区时按真实路径校验：符号链接/Windows 目录联接指向隐藏目录、宿主数据目录或磁盘根目录会被拒绝；Windows 路径比较不再区分大小写。
- `supervisor` 的 `ask-user.options` 模式允许文档承诺的字符串或 `{label,value}` 对象（DSH 0.3.0-rc.2 的 `oneOf` 子集），不再出现描述允许、参数校验拒绝的不一致。
- `ask-user` 的最长等待与工具外层超时对齐：配置的询问超时超过 10 分钟时，`supervisor` 工具超时会随之延长，避免等待被外层提前终止。
- 其他：总 Bot 记忆接口读取总 Bot 自己的记忆存储；回合上下文回收后重新持久化检查点；总 Bot 房间清单返回真实任务数、执行权限与运行中成员；重启/授权等稳定性修复。

## 0.62.0 · 2026-12-16

- 产品名统一为 DSH-Bot：左侧栏标题、启动球、设置版本行、导出标题、package 显示名与 README。
- DSH-Bot 入口从「更多」折叠菜单移到左侧主面板列表（与插件、自动化任务并列），带独立图标，点击直接打开面板。

## 0.61.0 · 2026-12-16

- 模型静默卡死检测：只看大模型是否长时间没有响应（工具执行、审批、流式输出与最终答复都不算卡住）；先提醒总 Bot 检查，宽限期后仍无响应则暂停、保存断点并自动重新触发继续，重试有上限。
- 总 Bot、团队房间与独立 Bot 数据面板新增成员用量（上下文占用、缓存命中率、输入/输出/总 Token）和产物文件列表；独立 Bot 新增「数据」页。
- 每轮结束按工作区变化归因 Bot 产物（支持 HTML、SVG 与常见文本/代码文件），可在数据面板按 Bot 直接点击预览或复制目录地址，历史产物不随工作区切换失效。
- 总 Bot 可弹出询问窗口等待确认，支持多个问题、单选、多选与自定义回复；工作区动作可从主目录/桌面/文档/下载与硬盘目录中提议，更改前必须经操作者弹窗允许。
- 输入框控件变矮；窄屏下「完全权限」显示「权限」、「工作区」显示「目录」。

## 0.60.0 · 2026-12-16

- 总 Bot 的「智能派工」与「完全权限」改为主题化的自定义下拉菜单，不再使用系统原生弹窗；总 Bot 输入框新增全局默认工作区按钮（位于权限按钮右侧），可新建文件夹或选择 DSH 已有工作区，所有 Bot 默认在该工作区运行与写入文件，切换后旧子会话会被安全重建以使用新目录。
- 总 Bot 派单（delegate/amend）必须提供优化后的任务说明 `prompt`，宿主以「【任务说明】…【用户原始消息】…」组合后转交给执行的 Bot，原始用户消息完整保留；恢复中断任务沿用同一组合。
- 宽屏与平板下载宽阅读区域（最高 1440px，占主区 90%），减少两侧大片留白并让消息气泡与头像更舒展。
- 每条 Bot 回复气泡显示本次运行时长（从触发请求到回复完成的用时）。
- 左侧折叠栏：独立 Bot 或团队房间运行中显示带对比色小卡片的「工作中...」打字机指示与实时计时；独立 Bot 替换「独立 Bot」文字，团队保留成员数量并替换「主 Bot」文字，团队计时到房间全部 Bot 完成才结束。

## 0.59.0 · 2026-12-16

- 总 Bot 可沿用既有独立 Bot 或团队继续派工（`room` / `roomId` 接受数字或字符串），同一业务大类的小改动沿用原 Bot，不相关的跨领域任务才新建。
- 调度提示词按业务大类归并项目，提醒不要把无关任务塞进旧的垂直专项以免污染上下文，新建项目时给出稳定的大类 `scope`。
- Bot 默认完全权限；输入框、成员设置和总 Bot 的 `permission` 动作可选择自动、沙箱或完全权限（用户锁定优先，主聊天沙箱与只读复核不受影响）。
- 派工任务中断后可沿用原会话与进度继续，运行中可通过 amend 追加或修改要求。
- 总 Bot 输入框只保留「智能派工 / 仅对话」，不再有「新建独立 Bot / 新建协作团队」切换。

## 0.58.0 · 2026-12-15

- 适配 DSH 0.3.0-rc.2：`engines.dsh` 改为 `>=0.3.0-rc.2 <0.4.0`。
- 新增成员头像注册表（`avatar-registry.js`）与按成员身份生成的 SVG 伙伴形象（`ui/companions.js`，12 形态 × 配色/纹样组合）。
- 新增 Bot 子会话权限预设（`bot-execution.js`）：按房间/用户选择自动、沙箱或完全权限，只对确属本次投递的原生子会话生效。
- 新增总 Bot 简报（`plain-report.js`）：在总控实际路由下单次隔离模型调用，把成员回报整理成通俗中文结论；敏感信息脱敏、不可信文本围栏。
- 成员执行、路由与恢复逻辑补强；自动分配/回报测试覆盖同步扩充（本轮 485/485 通过）。

## 0.53.1 · 2026-12-14

- 合并运行状态条，将成员过程放入可展开区域，解决多人并行状态重叠。读取已有房间的任务板时不再反复写入更新时间。

## 0.53.0 · 2026-12-14

- 新增可选并行会审、成员状态与主 Bot 汇总，修正接力和工单完成时机。
- 重做会话入口、协作概览、主题、手机操作和任务板，修复草稿、附件与引用跨房间问题。
- 改进中断恢复、日志分页、写入失败恢复、记忆摘要和定时任务去重。详见 [使用说明](docs/0.53.1.md)。

# Changelog

## 0.52.3 — 2026-12-14

- Replace round avatars with eight animated silhouettes and a separate mark for the coordinator. Avoid repeated shapes for the first eight members in each room.
- Add translucent navigation, blue controls and softer surfaces with light, dark and reduced-motion support.

## 0.52.2 — 2026-12-14

- Animated abstract avatars use a stable member key, shift pace during live work and respect reduced motion.
- Neutral conversation and sidebar colors, borderless replies, compact room icons and a new orbital welcome graphic.
- All visuals render locally, without remote fonts, videos or image services.

## 0.52.1 — 2026-12-14

- Redesigned the conversation list, message layout, composer and welcome screen for light and dark themes.
- Separated team overview from chat and added compact navigation and touch message actions for narrow screens.
- Kept room data, member settings, routing and the existing API unchanged.

## 0.52.0 — 2026-12-14

- A new desktop and narrow-screen layout, night theme, live controls for each member, and an activity drawer.
- Reply targets the original member unless the user explicitly selects someone else, mentions a member, or chooses quote-only. Follow-ups keep a conversation topic ID.
- Independent members keep running while another is stopped. Queued cancellations now settle their request. A redirect checks that the original turn still exists before cancelling it.
- Short-lived duplicate request suppression, persisted reactions, manually scoped reference notes, and reusable drafts.
- Routine editor with time offsets, preview, manual execution, overlap protection, and stable selection by ID. Long prompts survive round trips.
- New route, concurrency, scheduling and isolation tests. The browser panel is served from lib/client.js.

## 0.51.3 — 2026-12-13

A resumed delivery that had already answered was declared lost, and the
same question went to a fresh child. Live: room `supervisor`, four times —
a child answered at 15.8 s and was replaced at 20 s, then the identical
message was sent again.

- **The watchdog and the session listener did not share one object.**
  `watchTurn` stored a spread copy of the entry while the sender kept the
  original; the listener set `started` on the copy and `lose()` read the
  original, which never changed. Every delivery therefore looked "never
  started" to the watchdog once its window closed. One object is stored now,
  so the verdict sees what the listener recorded.
- **Progress counts, not only `turn/start`.** A cold-resumed child can answer
  without ever publishing a `turn/start` for that turn. `step/start` and
  `assistant/message`, and `tool/call`, now count as the delivery having
  started, restricted to events recorded after the delivery went out so a
  late event from the previous turn cannot make a dead delivery look alive.
- Tests: `delivery-stall` gains two cases (a child that answers without a
  `turn/start`; a child that opens a turn but never answers). Both mutations
  that reintroduce the alias bug or ignore `started` turn a test red. 410/410.

## 0.51.1 — 2026-12-13

Gates 7/8/9 re-proven with live model turns, which exposed and fixed four
defects; the approval card now exists in the panel.

- **`request-approval` is callable.** The tool's action enum and description
  never named it, so the handler, the ledger and the route were unreachable
  from a bot. Both now carry it, with `title`/`detail`/`kind`/`command`/`path`.
- **A dispatch batch wakes the lead once.** Each dispatched member's reply used
  to send the lead a receipt of its own; a batch now owes one merged
  `[并行任务回执]` (`owed` + `receipts`), and an operator-addressed send owes
  none. Measured: two independent subtasks → one `callback {merged: 2}`; the
  chief summarised the batch in one turn.
- **A resumed delivery cannot pin the room.** It waits for the previous turn to
  end, the watchdog covers the acknowledgement as well as the turn, and the
  delivery races the host's promise; a replaced child's turn is refused at
  `llm/stream` before a provider is asked. A live room that stood still for
  1 h 47 s now finishes its fan-out in 16 s and idles 1.4 s after the last
  reply.
- **Settling members no longer start hidden root turns.** A child resumed from
  disk is materialised on the host's default `parent` route, whose settlement
  notice wakes the room's root session for a full agent turn (shell tools
  included, nobody watching: `ops` 39 such turns / 157 tool calls). A resumed
  member is bound to its room, a model call for a root session is refused, and
  the tool refuses a root session that would act as the operator.
- **Approval card.** `approval-requested` renders in place in the transcript
  (bot, kind, title, command or path, impact and rollback) with 批准 /
  本会话允许 / 拒绝; the decision folds into the same card; the request lapses
  with the bot's 10-minute wait; a 待审批 mark counts a room's pending
  requests in the rail. Both UI builds carry it, and the panel's decision is
  the `POST /api/teamkit/approval` the bot waits on.
- **Relay hand-back.** A→B→C→B works: the second turn for the same member is
  no longer swallowed, and the chief still receives one merged receipt.
- Tests 408 (from 372): `tool-schema`, `handoff-guard`, `parallel-receipts`,
  `delivery-stall`, `root-session`, `approval-card`; the concurrency test now
  measures order rather than wall time.

## 0.51.0 — 2026-12-12

Full audit-and-remediation pass against the production deployment: context purity,
per-room workspaces, real stop, approval cards, SSE, parallel fan-out, relay
unlock, routines, multimodal input, and 135 Chinese role summaries.
372/372 tests, 12 acceptance gates (see `DEPLOY_STATUS.md` for the live run).

The audits found four host bugs that every one of those features depended on:
a route budget that crashed a send instead of falling back, a resumed child
that reopened no live row after a failure, a room whose whole queue could hang
for an hour on one dead child, and a webhook that trusted the Host header over
the peer address. They are fixed first because a feature on top of them would
have been untestable.

### Fixed — queue and turn integrity

- **A dead resumed child no longer pins the room.** `sendMessage` into a child
  whose run is gone was accepted and then never opened a turn; the per-member
  lock waited out the whole turn budget (an hour by default) and every queued
  turn behind it. The host now waits `deliveryStartMs` (20 s) for `turn/start`,
  marks the delivery lost, reports `resume-not-started`, forgets the child and
  starts a fresh activation. Measured: 598 ms instead of 3,600 s.
- **Stop settles a resumed turn's waiter.** `/api/teamkit/stop` aborted the
  child but not the promise the drain loop was awaiting, so the queue reported
  empty while `running` stayed true and the room accepted nothing new. Stop now
  settles that waiter too; live retest 20 ms, `active 0 / queue 0 / running
  false`.
- **Routines survive an in-flight run.** A run finishing wrote the room's whole
  routine list back from a stale copy, so a delete or edit made while the turn
  ran was undone. The bookkeeping now patches the live record by id and writes
  no speculative `started` status.
- **`op` and `action` are the same field** on `/api/teamkit/routines`; the
  panel's `op` sequence used to fall through to "cron 无效".
- **An event no longer disappears when the same text repeats**: `eventKey`
  prefers the durable `seq`.

### Fixed — room isolation and context

- 420,594 chars of injected context (390 KB from one long-term memory section
  alone) became **15,883** by scoping three host plugins away from `teamkit-*`
  child sessions (id prefix or `session.header.parentSession`) and by not
  calling `agentTeams.setEnabled`.
- Every room root runs in its own `<dataDir>/workspaces/<room>` with
  `artifacts/`, `uploads/` and `notes/`; the `[WORKSPACE]` prompt block names it.
  A pinned operator path is never deleted with the room.
- Real provider usage replaces the estimate: `inputTokens + cache*` from the
  assistant message, measured 157,541 where the estimate reported a few
  thousand. `recordTurn` marks which turns were measured.
- A background model digest with a deterministic head/tail fallback keeps a
  bot's own memory bounded (`memory-digest.js`).

### Added — control

- **Stop**: `POST /api/teamkit/stop` with a room and optional bot aborts the
  running turn, drops its queue (per bot or the whole room) and cancels the
  chain; per-member stop leaves the other members alone.
- **Approval ledger** (`approvals.js`): a durable request/decision store with a
  TTL, a session-wide allow, and an auto-approve fast path for read-only work
  inside the workspace (`path.resolve` containment; `.dsh` excluded; shell risk
  words refused). ACP gains a third permission policy, `ask`.
- **SSE** `GET /api/teamkit/stream`: work rows, events and heartbeats over
  `text/event-stream` with `x-accel-buffering: no`. The panel opens one stream
  per room and keeps the poll only as a fallback; measured Network shows the
  stream and no `/work` polling.
- **Workspace file API**: `workspace/files` and `workspace/file` list and read
  inside the room's own tree (403 before any fs access for an out-of-tree path,
  realpath containment after; 512 KB cap, NUL-byte binary detection, kinds
  markdown/html/json/text/binary).

### Added — scheduling

- **Cross-member parallel fan-out**: one lock per member plus `maxConcurrency`
  (4) instead of one serial room queue. A broadcast to four independent members
  went from 777 ms to 269 ms with a measured peak of 4; two messages for the
  SAME member stay serialized, and an ordered broadcast or a relay stays
  strictly serial by construction.
- **Relay is unlocked**: a defect can be handed back to the engineer that spoke
  first, and a member that hands work on no longer also wakes the chief in that
  turn (the relay is decided before the callback).
- **Routines**: full CRUD with `add/update/toggle/delete/run-now`, a `run-now`
  that fires through the same path as the timer, a team-sized default budget
  (`maxTurns` 8, was hardcoded 1), and standalone bots covered by
  `listAllRunnable`.

### Added — input and presentation

- **Multimodal input**: `Ctrl+V` pastes a screenshot, a dropped or picked file
  attaches, and either becomes base64 bytes saved under the room's `uploads/`.
  An image also becomes a durable `image` content block when the deployment has
  an attachment store — verified live: the child session carried
  `attachmentId: sha256:11c464f0…`, `width 64`, `height 64`, `bytes 7831`, and
  the provider answered "Model does not support image input" for a text-only
  model, which is the truthful end of that path. A refused image emits
  `attachment-failed` instead of silently sending text.
- **`@file` completion**: the `@` popup lists workspace files next to members;
  picking one inserts `@artifacts/x.md`.
- **Send key is a preference** (`enter` / `mod`), persisted server-side, and the
  composer hint is generated from the same value so the label cannot contradict
  the handler. The shortcuts sheet follows it.
- **135 Chinese role summaries**, one per built-in role, 12–40 characters,
  naming the duty and the deliverable. A member imported before this release is
  migrated on load when its stored line is the old `label · category`
  placeholder; an operator's own wording is kept, and a genuinely custom role
  still shows no catalog summary.
- **Artifact pills and the workspace sheet**: a local link in a reply
  (`./artifacts/x.md`) renders as a pill, not a `file://` link; clicking it
  opens the room's artifact sheet, which lists the tree and previews Markdown,
  HTML (sandboxed iframe), JSON, plain text, or a binary notice, with download.

### Changed

- Room deletion reports what it reclaimed (`memoryRemoved`, `notesRemoved`,
  `workspaceRemoved`, `sessionId`) in the response as well as the event.
- `[ATTACHMENTS]` names every file attached to the turn, so a text-only route
  can open it by path instead of guessing.

## 0.50.1 — 2026-12-06

Muse-style token streaming in the room. 314/314 tests.

The companion app writes each content delta straight into the member's chat
bubble (`GroupChatManager.memberSpeakListener` → `appendLiveMemberContent`);
teamkit showed deltas only in the thought cloud and waited for a settled text
before anything entered the transcript.

### Added

- The live work snapshot now carries `liveText`: the current step's text from
  its start (8,000 chars, redacted), not the tail used by the thought cloud.
  `textRaw` stays host-only.
- The room transcript renders a live bot bubble from that field while the model
  writes, with a caret, and removes it when the settled reply lands. The bubble
  is plain text, so a half-written Markdown block cannot reflow mid-stream.
- `step/start` resets the step's text buffer, so an opening note and the final
  answer are never concatenated in one bubble; an interim line that already
  covers the streamed prefix suppresses the duplicate bubble.
- The host tees `ctx.on('llm/stream')` for a live room child (skipping calls
  with a `purpose`, such as compaction) and accumulates `text-delta` into the
  work row at most every 120 ms. This is the seam that actually carries tokens:
  child sessions delivered **no** `assistant/live-chunk` content deltas in four
  live probe turns, while the tee showed text growing 126 → 417 → 671 → 842 →
  1,010 → 1,266 → 1,551 → 1,638 characters while the turn was still running.

## 0.50.0 — 2026-12-06

Room replies are visible while the turn is still running, and one turn settles
once. 312/312 tests.

The reference projects solved the same problem in the same way: OpenMausBot
posts every assistant text as the turn runs and treats the last one as the
reply (`room-reply.ts`), while DS Bot posts each step's line immediately and
lets a room continue after a 15 s work grace (`groups.js`). A teamkit child
used to emit exactly one text at the very end — measured on the live host, an
18-minute turn (33 tool steps) produced a single message only when it stopped.

### Added

- **Interim room lines.** Every assistant text from a child is offered to the
  room as an `interim` reply: the first line is published immediately, later
  lines at most every 4 s and at most three per turn, never a duplicate, never
  a `pass` marker, and clipped to 4,000 characters so a note cannot fill the
  event log. The final answer is still the settlement text; if it is the same
  line it is not repeated. `lib/narration.js`.
- **A compact room-reply footer on every turn.** "Answer in one message. If the
  request needs work, write one short line saying what you will do before your
  first tool call, then work; do not narrate every step. End with the result."
  Resumed children already omitted the protocol and discipline, which left a
  resumed turn with no reply-shape instruction; the footer restores it at about
  290 characters instead of the full 5.8 kB scaffold.

### Fixed

- **A fresh turn settled twice.** The fresh activation observed its own result
  and also received `agent/turn-stopping`, so the room got two identical reply
  bubbles and the exchange was archived, remembered and counted twice. Live
  evidence: the 00:08 fresh turn produced `reply`/`archive` at 00:08:01 and
  again at 00:08:02 for the same child. Settlement is now claimed once per
  child + turn, whichever seam reports it; a test asserts one reply and one
  archive when both fire.

## 0.49.5 — 2026-12-05

Self-audit fixes, plus five mechanisms ported from DS Bot. 303/303 tests.

### Fixed

- **A router that ran out of time failed the whole send.** The route budget and
  the caller's disconnect both arrive as an `AbortError`. The route budget now
  falls back to the lead (`route-debug · route-timeout`), while a real
  disconnect still aborts; previously a slow router returned an error and no bot
  answered at all.
- **The provider catalogue was read twice per routed message.** Room route and
  global default each paid a live `listModels` with a 4 s ceiling, which was the
  6.7 s route latency on a real send. Reads are now cached per provider for 60 s,
  and a rejected read is not cached.
- **A pause masked a later hard failure.** A pause followed by a `send-failed`
  reported the room as `waiting` forever. Status is now decided by recency, and a
  pause is only cleared by a reply from **the bot that paused** — another member
  speaking no longer hides a durable, resumable checkpoint.
- **A byte-truncated event window read as complete.** `windowLimited` was
  inferred from the record count, but the reader is also bounded by 512 KiB, so a
  busy room silently reported "no failures". `readTail` now reports truncation.
- **A pause carried no evidence.** `lastPaused` is now part of the evidence the
  brief tells the orchestrator to cite.
- **The event log kept only one previous generation.** A room that logged past
  the cap twice between two visits lost its transcript while export, search and
  metrics presented the result as history. Two generations are kept and a
  `log-rotated` record discloses the gap.
- **Orphaned turn watches grew without bound.** A detached resumed send whose
  child never publishes `turn-stopping` pinned the room object plus both prompt
  strings and left a permanently "working" row. Every registration now carries
  an expiry that sweeps both maps and closes the row.
- **A stale router probe was never invalidated.** Changing the global model now
  clears the last-resort route cache and the catalogue cache.
- **A mention inside code started a relay.** `` `@qa` `` in a fenced block,
  inline code or a Markdown link target is an example, not a handoff.
- **Two events in one millisecond collapsed into one panel row.** Records now
  carry a monotonic `seq`; the panel keys on it and falls back to the content
  key for older records. A restart continues from the highest seq in the log, so
  a new run cannot collide with an earlier one.

### Added

- **Stagnation detection.** A chain is bounded by a turn count, and a count
  cannot tell progress from repetition. Each completed turn is fingerprinted per
  (chain, bot); a chain that repeats the same request and result `stagnationLimit`
  times (default 3) emits `chain-stagnant` and stops instead of spending the rest
  of its budget.
- **Context-overflow classification and one retry.** A provider whose real
  window is smaller than its metadata rejects the turn with a context error,
  which used to surface as an opaque "子 agent 未完成：error". The classifier
  separates a real token overflow from a rate limit, a quota, an output ceiling
  and a byte-sized 413; the host narrows the bot's window to the stated limit (or
  a conservative fraction of the input size), folds the dead child into memory
  and repeats the same message once.
- **Span-based credential redaction.** `redactSecrets` could not see a PEM
  private key, a JWT, an AWS/Alibaba/Tencent access key, a fine-grained GitHub
  token, a Stripe key or a URL password, so all of them were persisted verbatim
  in the library, the event feed, the work orders and the bot notes. Overlapping
  spans now merge, so nothing is left half-visible.
- **Fences for untrusted text.** A quoted message, a relayed reply and a silent
  note could contain `[ROOM INSTRUCTIONS — applies every turn]` and be
  indistinguishable from the real block. The fence width grows past the longest
  bracket run in the body (both directions) and labels are sanitized, so the
  body can neither open nor close a heading.
- **Answer order for a serial broadcast.** Members answer one at a time through
  the room queue but were never told that. Each member now sees the order and its
  own position, so the second and third add to the room instead of repeating it.

## 0.49.4 — 2026-12-05

A paused turn is no longer reported as idle, and the router works again when the
room root still names a retired model alias.

- **Paused turns are visible to the supervisor.** `send-paused` was counted as
  neither a reply nor a failure, so a room whose turn stopped with no answer read
  as healthy `idle`. The brief now counts `counts.paused`, exposes
  `pausedText`/`lastPaused`, raises `paused_turn` when the pause is newer than the
  last reply, reports the room as `waiting`, and totals `pausedTurns` for rooms
  whose pause is still current. A later reply clears the signal while the event
  stays in the window.
- **A stale room model no longer disables routing.** The room root session can
  outlive the model alias it was created with (for example a bare alias after
  the relay renamed its models). Every classification then failed and silently
  fell back to the lead, which looked like routing was working while no
  specialist ever answered. `resolveRoute` now checks the provider catalogue
  (`modelListIncludes`), accepts the room route only when the model is still
  listed, otherwise logs one `route-debug · stale-agent-route`, then falls back
  to the operator's global default and finally the registry. An empty or
  unreadable catalogue is treated as unverifiable and never blocks a route.
- **Route classification negotiates its effort tier.** The router asks for the
  cheapest tier (`off`), which DeepSeek V4.1 also rejects. It now uses the
  learned capability set when present and retries once on a
  `reasoning_effort` rejection, recording `route-debug · effort-retry`.
- **Tests.** 275/275, including a host test where a room carries a retired alias,
  the global default is valid, and the router recovers both its model and its
  effort tier before a member answers.

## 0.49.3 — 2026-12-05

Reasoning effort is negotiated at runtime instead of being pinned to a model
family.

- **Learn the accepted tiers from the provider.** A rejection such as
  `reasoning_effort must be low, high, xhigh, max, or an integer within [1, 100]`
  is parsed into an ordered set and persisted per `provider/model` under
  `effort-caps.json`. The learned set outranks advertised model metadata, which
  can list `medium` even when the upstream rejects it.
- **Switch up or down to the nearest accepted tier.** `nearestReasoningEffort`
  searches the full provider order (including `xhigh`) in both directions; an
  exact tie resolves to the lower tier to keep latency and cost down. There is
  no DeepSeek-specific table in the code.
- **Retry the turn automatically, once.** When a native turn dies on an effort
  rejection, the host records `effort-auto-switch` (`from`, `to`, `allowed`,
  `source`), folds the dead child into memory, starts a fresh child with the
  learned tier and repeats the same message. The retry is bounded to one extra
  attempt; a second failure pauses as before. The next turn uses the learned set
  with no failure at all.
- **Child bindings remember their tier.** `childEffort` is persisted when a
  child is created, so a later capability change replaces a stale child once
  instead of resuming an incompatible session.
- **Tests.** 272/272, including a host test that proves the first activation
  fails on the simulated 400, the second activation carries the learned `low`,
  the cache is written, and the audit event is emitted.

## 0.49.2 — 2026-12-05

Live feedback reads as a stream, and a finished turn reaches the transcript at
once.

- **A rejected reasoning tier no longer kills every native turn.** A DeepSeek
  V4.1 route rejects `medium` with `reasoning_effort must be low, high, xhigh or
  max`, so every room Bot used to fail after a few seconds with
  `子 agent 未完成：error`. A first compatibility mapping avoided the rejected
  value; 0.49.3 replaced it with runtime negotiation. The old child is folded
  into memory and replaced once
  (`childEffort` is persisted on the binding) because a resumed DSH child keeps
  the options it was created with.
- **Reasoning keeps its lines.** The host now redacts and bounds live bodies
  without collapsing them into one paragraph: a 1,200-character thought window
  and a 1,500-character answer preview, both carrying `thoughtChars` and a
  monotonic `rev`. Raw accumulators still never cross the wire.
- **The panel reveals text at reading pace.** `LiveText` rebuilds the stream
  from the bounded tail (matching the previous tail against the new head) and
  typewrites it with a caret; the thought cloud actually scrolls instead of
  snapping to a new snippet every poll. The cloud stays mounted while the tool
  workbench is shown, so it does not retype the whole thought afterwards, and
  it pins itself to the newest line again when the bench hands the row back.
- **The answer grows in place.** The live preview is no longer clipped to 160
  characters; it is a scrollable body that follows the stream.
- **No dead gap after the animations.** Live work is polled every 300 ms while
  a member runs (2.4 s idle), the transcript every 1.5 s while busy (5 s idle),
  and a live row ending triggers an immediate transcript pull plus retries at
  350 ms and 1.2 s. Send also rechecks at 0.6/1.5/3/7/12 s.
- **Less tool round-tripping for small talk.** The supervisor answers a
  greeting that needs no room state directly instead of reading a full brief.
- **Tests.** 268/268, including the DeepSeek V4.1 effort mapping, multi-line
  reasoning, bounded live bodies, revision monotonicity and the client
  streaming/poll contract.

## 0.49.1 — 2026-12-04

Live work feedback fixes from the redesigned panel.

- **The live row actually receives work data.** `Conversation` accepted a
  `work` prop but never passed it, so `LivePresence` always rendered an empty
  thought cloud and never a tool bench. It is now wired through; this one line
  is why the old panel only showed the word 思考.
- **Reasoning streams while the bot thinks.** `assistant/live-chunk`
  `reasoning-delta` and `text-delta` now update the live work row, so the
  thought cloud shows the model's actual reasoning instead of only the word
  思考; the text preview streams as the answer is written. Raw accumulators stay
  server-side; only bounded `thought` / `preview` fields cross the wire.
- **The tool workbench stays visible.** `tool/call` records `lastToolAt`,
  `tool/result` records `lastToolDoneAt`, and the panel keeps the 8-bit
  workbench on screen for four seconds after a tool finishes, so a fast read or
  shell call no longer disappears between two two-second polls.
- **The supervisor's rail avatar matches its chat avatar.** The rail renders the
  same deterministic face for 总 Bot instead of the shield glyph.
- **The paper plane lands.** It now spirals toward the target instead of
  orbiting one fixed point, is consumed on contact (the plane fades, an impact
  ring plays), and the ring starts only at contact rather than on mount.
- **Safer faces.** The animated SVG faces are built as React elements by a
  bounded parser over constant rig markup; the client no longer uses
  `dangerouslySetInnerHTML`.
- **Tests.** 266/266, including a live-chunk host test that asserts streaming
  thought/preview, tool timing and that raw buffers never serialize, plus a
  client contract test that keeps the `work` prop wired to `Conversation`.

## 0.49.0 — 2026-12-04

Blocking questions, silent notes and cancellation for tracked work.

- **A chief can pause a work order and ask.** `teamkit ask` turns the current
  supervisor work order into `waiting_input`, wakes the supervisor with the one
  blocking question, and ends that chief turn. `supervisor answer` records the
  answer and queues a new chief turn on the **same** work id. Threads stay
  serialized: a second question cannot open while the first is unanswered, and
  a chief reply never silently closes an open question.
- **Cancellation is durable.** `supervisor cancel` moves an open order to
  `cancelled`, skips it if it is still queued, and ignores a late chief reply
  instead of reviving it. Append, verify and deliver refuse a cancelled order.
- **Silent one-way notes.** `supervisor note` stores a note for one room Bot (or
  a standalone Bot). It is injected once into that Bot's next prompt as
  `[SILENT NOTES — one-way context, do not reply]`, never starts a turn, and is
  marked read only after the prompt is accepted. A failed send leaves it for the
  next attempt.
- **Visible in the feed.** `work-question`, `work-answer`, `work-cancel` and the
  `supervisor-answer` / `supervisor-cancel` / `supervisor-note` audit events get
  Chinese labels in the room feed; `supervisor work` and the overview expose
  `awaitingAnswer` plus the open question.
- **Tests.** 264/264, including a real host round trip: question → supervisor
  wake → answer → resumed turn → verify → deliver, plus cancel and a note that
  is injected exactly once.

## 0.48.0 — 2026-12-04

The supervisor can create a standalone Bot by itself.

- **New `bot-create` supervisor action.** It creates a one-to-one standalone Bot with no
  room: `label` plus `persona`, or a known catalog role. An optional valid slug sets the
  internal name; otherwise a unique `bot-…` name is generated. The result is the same
  `standalone` record the panel creates, so it appears under 独立 Bot and keeps its own
  session, model and compacted memory.
- **Same limits as the panel path.** The template validator still enforces the name
  grammar, one-bot rule, persona requirement, model/budget checks and the no-credentials
  rule. The `chief` slug, existing names and the 100-standalone ceiling are refused. The
  reserved supervisor room is never a target.
- **Audited in the supervisor transcript.** `supervisor-bot-create` records the target
  name and label; the room rail refreshes when the audit event arrives. `supervisor rooms`
  now also returns `standaloneBots`, so Atlas can see what it created. The persona says
  `message` can address a standalone Bot directly.
- **No deletion.** The supervisor tool still has no delete/remove action; deleting a
  standalone Bot remains operator-only.
- Tests: supervisor authorization, catalog/custom creation, audit, duplicate/chief
  refusal and `rooms.standaloneBots`; 256 tests pass.

## 0.47.0 — 2026-12-04

A standalone Bot that is not a room.

- **New 独立 Bot section in the left rail.** Its `+` opens a dedicated create sheet
  (role library, display name, optional internal name, persona). The result appears in
  that section, not in the room list, and opens a one-to-one chat.
- **No chief is injected and no room controls are shown.** A standalone bot is exactly
  one bot with `lead` equal to itself; the chat hides task/team tabs, room settings,
  room overview, global send and the target picker. The composer addresses that bot
  directly.
- **The data stays in the existing store as a `standalone` record.** This is deliberate:
  session binding, context budget, model resolution, compacted memory, event feed and
  cancellation reuse the room machinery instead of becoming a second runtime. The panel
  and the room APIs never expose it as a room; `/api/teamkit/standalone` is the operator
  surface.
- **Team semantics are refused.** `teamkit` returns an explicit error inside a
  standalone turn, member/room write routes reject it, and the prompt omits the team
  protocol and archive hint. A standalone bot cannot add members, become a room lead or
  use room tasks.
- **Editing and deletion are explicit.** The member sheet can change persona/model/run
  settings and carries a `删除独立 Bot` action; the existing operator remove route is
  reused. There is no silent conversion between a room and a standalone bot.
- Tests: standalone store/prompt/API/send/guard contracts; 255 tests pass.

## 0.46.0 — 2026-12-04

The supervisor can create rooms and add members, inside an audited and bounded path.

- **Two new supervisor actions.** `room-create` creates a normal room from a name,
  optional title/goal/instructions and up to ten members; a room with no explicit
  members starts with the fixed Chief. `member-add` adds up to ten catalog or custom
  members to an existing non-reserved room. Custom members still need their own persona.
- **The existing room contract is the validator.** Creation goes through the same
  template parser used by imports, so room-name grammar, the 200-member ceiling,
  persona/provider/model/run-budget checks and the no-credentials rule all still apply.
  Existing names, the `supervisor` reserved name and a 100-room ceiling are refused;
  neither action can target the reserved room.
- **Every mutation leaves an audit event in the supervisor transcript.** The room rail
  refreshes when that event arrives, so a room created in conversation appears without a
  manual reload. The audit records the target room and member names, never credentials.
- **No delete or remove capability was added.** The supervisor tool remains gated by
  Atlas's live child session, and the reserved room still refuses panel writes; room and
  member deletion remain operator-only.
- Tests: supervisor create/add-member authorization, validation, audit and refusal paths;
  249 tests pass.

## 0.45.0 — 2026-12-04

A third run mode: discovered local CLIs, bound without pretending they speak ACP.

- **`本地 CLI` joins `原生子 agent` and `第三方 ACP`.** A CLI bot stores
  `{ preset?, command, args?, cwd?, env? }` in its room record. The prompt is written to
  stdin only, one process per turn; stdout becomes the reply after ANSI/control-sequence
  removal. No shell, no prompt in argv, no environment-variable values persisted.
- **Lifecycle is bounded and cancellable.** A 400,000-character prompt ceiling, a
  200,000-character output ceiling, non-zero exit as a visible `CLI 退出` failure, and
  process-group termination on cancel/timeout. A delivered CLI reply enters the
  transcript/archive and the bot's compacted memory; memory is re-injected next turn
  because a stateless CLI has no session to resume.
- **Discovery now returns both protocols.** Five known one-shot CLI recipes
  (Claude Code, Codex, Gemini, Qwen, Goose) are listed beside the existing ACP recipes;
  other stdin/stdout CLIs remain available through manual binding. Each row has
  `protocol: 'acp'|'cli'`; ACP rows
  handshake before save, CLI rows save directly. Scan remains stat-only.
- **UI and storage are protocol-aware.** The member sheet has three run modes, CLI rows
  bind with one click, advanced fields are shared without cross-writing the inactive
  binding, and member cards/target pickers show an `CLI` badge and `CLI · <preset>`.
  Templates and `member-add` still cannot choose an executable.
- Tests: 10 new CLI tests plus host send/route coverage; 247 tests pass.

## 0.44.0 — 2026-12-04

One global model route with explicit per-bot overrides that survive reloads.

- **Settings now own a global default model.** The existing 房间设置 sheet gains a
  全局模型 section. Its provider/model pair is stored in the server-side prefs file, so a
  browser refresh, another hostname, or a service restart reads the same value.
- **Resolution order is explicit and testable**: a bot's own provider/model wins; an
  otherwise unset bot uses the global default; if no global route is set it falls back to
  the room root's live route. Changing the global route resets only inherited native
  children, so the next turn actually uses the new model; explicitly pinned bots are
  untouched. The routing model used to choose a speaker is unchanged.
- **New rooms and new members inherit the global route.** Creation pickers show the
  effective global model instead of a blank default, while keeping the stored member
  value empty so it continues to follow the global default until the operator pins one.
- **Main Bot and 总 Bot can each override the model.** Per-bot provider/model already
  persisted in the room store; a change rebuilds only that bot's child session. 总 Bot is
  now allowed to edit model/context/output/reasoning through the same route, while its
  persona, identity, ACP mode and room policy remain host-owned and immutable.
- **Refresh no longer shows stale member defaults.** The member sheet re-syncs on room
  name, persisted provider/model and identity changes; effective global model labels are
  shown on member cards and in model fields.
- Tests cover prefs validation/clear, global → per-bot precedence through the real send
  route, supervisor model persistence/locked identity, client wiring and reload state.
  237 tests pass.

## 0.43.0 — 2026-12-03

The supervisor now owns a durable work-order lifecycle, not just a status brief.

- **Every chief assignment becomes a persistent work order.** It stores the objective,
  expected artifact, acceptance evidence, room/chief, revisions and timestamped lifecycle
  events in an atomic JSON ledger. The existing serial room queue drives it; there is no
  second task runtime or parallel task board.
- **Work is closed only when it reaches the operator.** `queued → running → reported →
  verified → delivered` is explicit. Failed, interrupted and verified-but-undelivered
  orders remain open. `verify` requires concrete evidence, and `deliver` emits one
  `supervisor-delivery` transcript event exactly once; remembering a result is not delivery.
- **New requirements join the same work.** `append` keeps the work id and increments its
  revision. It edits a not-yet-started queued turn or serializes another turn to the same
  chief, never opening a parallel writer. Delivered work rejects further appends.
- **Recovery never guesses.** A restart changes queued/running orders to `interrupted`
  (unknown outcome) and never replays them. A real late callback may resolve that state;
  otherwise Atlas must read the room before deciding what to do. Failure and unknown
  outcomes can be delivered honestly instead of disappearing.
- **Memory gains provenance.** Supervisor notes can record a source and supersede an old
  conclusion. Active recall sees only current notes; history preserves the old record,
  replacement link and first/last confirmation timestamps. Existing notes remain valid.
- **The existing overview shows the real state.** Open work, awaiting verification and
  unknown outcomes appear in the current supervisor column, with no overlay, tutorial or
  new autonomous permission. New tests cover lifecycle, append/resume, idempotent delivery,
  restart recovery, corrupt storage, authorization and memory supersession.

## 0.42.0 — 2026-12-03

The global supervisor now works from fresh evidence and audits completion.

- **A new read-only `supervisor brief` gives Atlas one cross-room control snapshot.**
  It combines current room rosters, live/queued work, native task state, recent event
  evidence and supervisor receipts. Each room exposes explicit signals for running,
  queued, dependency-blocked, unowned-open, latest-turn-failed, awaiting-receipt and
  task-read-failed states. A task read failure is unknown, never a healthy empty board.
- **Dispatch, report and verification are separate states.** The supervisor persona now
  answers direct questions first, breaks down multi-step requests, delegates with one
  owner and acceptance evidence, waits for callbacks, re-reads current state before a
  follow-up, and audits every request point before its final answer. “Queued” or
  “replied” is never promoted to “verified” without concrete evidence.
- **Blocked work stays actionable.** The brief retains blocked dependency ids, unowned
  open tasks, recent failure text and evidence timestamps, with the completion policy
  beside the data. Open rows are bounded to 12 per room without undercounting totals;
  event reads use the existing 200-record tail per room and disclose that window.
- **Existing installs actually receive the new supervisor.** The canonical Atlas
  persona is now repaired when it differs, and the old child session/paused turn is
  retired so its cached prefix cannot preserve the old role. Supervisor rolling memory,
  durable notes, run budgets and the reserved room itself are preserved. Loading the
  same version again does not reset a newly bound child.
- The supervisor remains read-only apart from its own notes and chief-bound messages:
  no delete, shell, credential or arbitrary-HTTP action was added, and no UI overlay,
  work card or tutorial copy was introduced. Existing live work rows now name the
  actual supervisor action (for example `总 Bot · 全局简报`) instead of a generic tool call.

## 0.41.4 — 2026-12-03

Rooms open on the newest message; a running turn is drawn beside its members.

- **Opening a room no longer lands on old history.** The empty-query `searchHit` was being
  converted into an automatic `focusKey` on the first entry, so an `scrollIntoView` call
  overrode the latest-message snap after every room switch. Auto-focus now requires a real
  query. The room-open snap also runs in a layout effect with `scrollTo({behavior:'instant'})`,
  cancels any in-flight smooth scroll, and follows late font/layout growth once.
- **The target appears before its reply.** A send immediately creates one in-transcript
  member row per actual target (name + avatar), before the HTTP response. Global targets
  are known from the composer; an auto-route placeholder is replaced by the resolved list.
  Each row stays until that member replies or fails; no full-screen overlay or separate
  work card comes back.
- **A comic thought cloud sits right beside the member name.** It blooms in place and
  scrolls the real `work.thought` (or live `preview`) as those fields grow; when no
  reasoning is supplied it shows animated dots instead of fabricated text. During a real
  tool call the cloud becomes a small animated workbench with monitor, keys, hammer, saw,
  floating coin blocks and a hopping 8-bit sprite.
- **Messages are real paper planes with a real destination.** One SVG flight per target
  starts at the user's right-hand bubble, approaches on a curve, loops around a free-space
  ellipse, and only glides into the target avatar when that member produces its first
  thought/reply. Relay work rows carry the real `flightFrom`, so bot → bot handoffs get the
  same treatment. Reduced-motion users see no looping motion. Global sends create one
  plane per member, and pending presence is cleared only when all targets finish.

## 0.41.3 — 2026-12-03

The work card is gone too; the header reports a running turn.

- **A running turn adds nothing to the transcript.** The `WorkCard` that expanded itself
  below the conversation on every send (阶段 / 你→成员 flow rail / ticker / per-member
  timeline / draft preview / confetti / done stamp) is removed, together with its state,
  its `turnTimeoutMs` ring, and the `work.length ? h(WorkCard…)` mount.
- What still reports a run, from the same real `/work` rows: the header status cluster
  (`N 位在跑`), the per-member working indicator, and the live rail of member chips while
  any bot is running. (0.41.4 adds the target's own in-row presence, thought cloud and
  flight next to those badges; it does not bring back the standalone card.)
- Dead CSS went with it: every `tk-live*`, `tk4-live*` card rule, the card's phases /
  flow / ticker / peek / expand / bot-row / timeline / step / draft / radar / stamp /
  confetti rules, their keyframes, and the corresponding forced-colors and
  reduced-motion entries.

## 0.41.2 — 2026-12-03

The full-screen work view is gone.

- **A running turn no longer opens an overlay.** The `WorkTheater` surface, its 全屏
  button, its Esc/focus-trap/scroll-lock plumbing, the handoff animation state and the
  `react-dom` portal import are removed. (The in-chat card this entry mentions was
  removed as well in 0.41.3; the header badges and member rows are the live surface.)
- Dead CSS went with it (`tk-workTheater`, `tk-theater*`, `tk-handoffTravel`,
  `tk-flowGlyph`, `tk-liveToggle` and the reduced-motion overrides).

## 0.41.1 — 2026-12-03

Copy and surface cleanup; no behaviour change.

- **The global target is just 全局.** The picker option, the trigger label, the composer
  ribbon and the placeholder no longer narrate what a global send does; the control
  names its target.
- **No explanatory banner around 总 Bot.** The reserved room opens on the same surface
  as any other room: the tutorial strip, the subtitle captions and the settings hint
  are gone, together with their CSS. The shield row, its highlight and its position
  stay.

## 0.41.0 — 2026-12-03

The supervisor becomes a room, and the composer gains a global target.

- **总 Bot is now an ordinary room row, pinned first.** The separate overlay
  workbench is gone: selecting it opens the same transcript, composer, task board and
  settings surface as any other room, so switching to another room is one click and no
  longer needs a back-navigation layer. `/api/teamkit/rooms?includeSuper=1` exposes the
  hidden row to the operator panel only; every other caller keeps the historical
  `#list` contract. Its overview column shows cross-room totals, per-room in-progress
  counts and the isolated notes; room/member/collaboration edits and deletion stay
  hidden because the reserved-room guard refuses them. Existing installs have the room
  title and member label repaired to 总 Bot at startup.
- **The composer can address the whole room.** The target picker gains 全局 next to
  自动路由: `POST /send {all:true}` fans the message out to every member, who each answer
  in the same transcript. An explicit `@member` still wins over the picker. Broadcasts
  skip the per-member completion callback, which otherwise made the chief re-dispatch
  until the turn budget ran out.
- **Verification.** 214/214 tests locally, on <host> and in a clean copy, including new
  behaviour tests for the opt-in supervisor row, the broadcast fan-out (one user bubble,
  N dispatches, N replies, zero callbacks), mention precedence and the reserved-room
  write guards. Authenticated browser: the supervisor row is first and highlighted,
  switching to research-lab needs no back step, and a global send returned four
  independent replies.

## 0.40.0 — 2026-12-02

Long-turn recovery, a simpler honest ACP picker, and a live work surface.

- **Native turns no longer self-destruct at 120 seconds.** The bundle now agrees with
  the code at a 1-hour default (bounded 1 minute–4 hours), `/status` exposes the real
  value, and the panel uses it. Timeout/empty-stop paths preserve `childId`, write a
  durable paused checkpoint, and offer 继续任务 instead of silently starting over.
  Resume is explicit (never an automatic side-effect replay after restart); the
  continuation prompt asks the same child to inspect completed work and avoid repeats.
- **The supervisor is 总 Bot and sits at the top of the room rail.** Its left column
  now shows real room/member/task totals and per-room in-progress counts loaded from
  each room's task board, rather than a thin room-only list.
- **Member settings are mouse-operable.** Prompt/memory/member actions are a visible
  wrapping tool grid in the sheet body, not a horizontally scrolling footer. The
  member-list toggle has clear button chrome and a visible target-selection hint.
  The current room title is horizontally and vertically centred in the header.
- **ACP discovery is evidence-based.** The main flow has no static preset dropdown or
  generic `*acp*` filename clutter. It lists known launch recipes actually visible to
  the DSH service account, expands common version-manager directories, supports
  bounded `agentDirs`, reports directory count/truncation/read errors, and treats the
  real initialize + session/new handshake—not `--version`—as proof. Manual binding is
  retained under 高级 for commands discovery cannot find.
- **Work is visible while it runs.** A run was surfaced by a full-screen overlay and an
  in-chat card, both fed by the real work rows. (The overlay went in 0.41.2 and the card
  in 0.41.3 — both were second surfaces for data the header already shows and they got
  in the way of the conversation. Live state now appears only as header badges, the
  per-member working indicator and the member rail.)

## 0.39.0 — 2026-12-02

Room isolation, a real supervisor workbench, and a second full audit.

- **Bot tools are room-bound at runtime.** `lib/tool-policy.js` decides the boundary;
  `teamkit` rejects any bot-supplied foreign room before every action, scopes list and
  archive reads, and keeps import/remove operator-only. A real chief turn that tried to
  send `CROSS-ROOM-039` into ops returned `crossRoom:true`; target-room deliveries = 0.
- **chief is truly fixed.** Its coordinator persona is canonical in every room (no custom
  executor import), and a stale chief child is reset when the persona migrates. chief
  cannot rewrite its own prompt or run settings through the tool.
- **超级 Bot is now a standalone workbench, not a small sheet.** Rooms on the left, its own
  conversation in the centre, isolated memory + context stats on the right; container
  queries adapt it to tablet and phone. Mobile memory is a layer that Esc closes before
  the workbench; the composer stays at the bottom and few messages anchor to the end.
- **Audit fixes.** Reserved-room writes blocked on member/bot/prompt/room/task/pin/
  basic-info routes; supervisor polling is sequence-guarded; `{ok:false}` responses surface
  as errors instead of fake success; `fact-delete` is denied to model tools and the CLI by
  default and only the authenticated operator HTTP route opts in.
- **Verification.** 204/204 locally and on <host>; authenticated browser desktop (three
  columns), tablet, phone, dark theme contrast checks; room prefill, real atlas `UI-OK`
  reply, and a live remember → right-panel note round trip.

## 0.38.0 — 2026-12-01

Fixed coordination, completion callbacks, and the single global supervisor.

- **Every room now has the same fixed 主 Bot (`chief`).** A room import or an old
  record cannot promote another member, remove the coordinator, or omit it; the
  stock pre-0.38 chief prompt is upgraded in place, while a custom prompt stays.
- **主 Bot only coordinates.** Its new contract is user communication, dispatch,
  member creation, run configuration and prompt editing—not specialist work.
  The new `teamkit member-prompt` action is lead-only.
- **Completion callbacks replace idle waiting.** A dispatched member's reply or
  failure returns to chief as a bounded turn in the same chain; the room queue
  stays serial and the turn budget still applies.
- **One global 超级 Bot (`atlas`).** Its hidden room never appears in room lists
  or statistics and cannot be deleted or overwritten by an import. The
  session-authorized `supervisor` tool reads room overviews/transcripts/tasks,
  messages each room's chief, and receives the chief's answer as a callback.
  Its action enum deliberately contains no deletion, shell or raw-HTTP action.
- **Isolated supervisor memory.** Rolling context lives in `superbot/memory/`,
  durable notes in `superbot/notes.json`; neither shares a file with room
  members or the dsh-memory plugin. Notes are deduplicated, redacted and
  corrupt-file quarantined. The panel has a supervisor chat and notes view.
- **Context rows show real token counts** (`1.5k`) instead of a rounded `0%`
  against a 1M-token window; the exact percentage remains in the tooltip.
- **Tests and live proof.** 196/196 locally and on <host>. The authenticated panel
  opened 超级 Bot, sent a message and rendered atlas's real `SUPER-OK` reply.
  That live pass exposed two recordTurn calls still using the member-memory
  directory; both now use `memoryFor()`, and the first test turn was migrated
  into `superbot/` with no atlas file left under member `memory/`.

## 0.37.9 — 2026-12-01

Device-reported fixes, each reproduced on the panel before editing.

- **实时活动 timestamps were cut to `21:2`.** The list's overlay scrollbar sat on
  top of the last digit. Padding now belongs to the list, so that strip is
  outside the text; the card header wraps instead of squeezing the relative
  time, and the scroll container reserves its gutter. Verified on device: times
  read `21:23` / `22:21` in full.
- **Phone room name sits higher** in the header (top 2px), while staying
  centred between the back button and the actions.
- **Bot persona cards no longer carry a large empty block.** 0.31 forced a
  116px minimum height on a two-line clamp; cards now size to their content
  (measured ~66px per card), with long English briefs wrapped inside the card.
- **Tests.** 189/189, locally and on the host.

## 0.37.8 — 2026-12-01

Device fixes plus a host-hardening pass driven by a full backend source audit.

**Phone drawer.** The close button is replaced by 创建房间 (the backdrop already
dismisses the drawer), and the drawer follows a leftward drag: it tracks the
finger, dismisses past 72px, springs back otherwise. Vertical scrolling still
wins until the gesture is clearly horizontal.

**Long English briefs stay inside their cards** in 添加成员 (`anywhere` word
wrapping plus min-width containment).

**Preferences survive changing the URL.** localStorage is scoped per origin, so
opening the panel via the LAN address versus the public hostname silently reset
减少动效/回复通知. A new server-side store (`lib/prefs.js`, `GET|POST
/api/teamkit/prefs`, atomic rename, corrupt file quarantine) now carries
reduceMotion / notifyOn / density / timeMode / favRooms, merged on load and
saved on every toggle. Notification permission is still checked per device.

**Host hardening from the audit:**
- **No credentials in the event log.** Every string that reaches `emit` goes
  through the secret scrubber recursively, so message bodies, replies and
  provider diagnostics are redacted before they hit `events.jsonl` or an export.
  Verified live: a posted `api_key=sk-FAKE…` appears only as `[redacted]`.
- **Deleting a room cancels its queue.** Queued tasks are dropped and pending
  chains settle with `room deleted`; the drain loop skips cancelled chains.
  Previously a deleted room kept spawning turns and spending model calls.
- **Deferred handoffs continue the caller's chain.** Relay depth, the spoken set
  and the turn budget carry over (`parentChain`), so two bots can no longer
  ping-pong forever with the budget resetting on every handoff.
- **Deferred sends validate the roster synchronously** and return
  `目标成员不存在` instead of reporting accepted and dropping the message.
- **Timer and listener callbacks are exception-safe**: the relay timeout wraps
  its persistence work in try/catch and always resolves its waiter; the same
  guard covers the resumed-turn listener.
- **A delivered reply is never reclassified as failed** because a memory write
  failed afterwards; bookkeeping is best-effort.
- **Corrupt per-bot memory is quarantined** (`.corrupt-<ts>`) instead of being
  overwritten from an empty state.
- **The webhook checks the socket peer address** when available instead of
  trusting the forgeable Host header alone.

**Also fixed by the device check itself:** declaring `savePrefs` after a hook
that listed it as a dependency caused a temporal-dead-zone ReferenceError and
white-screened the panel. It is now declared first, with a regression test.

**Tests.** 187/187, locally and on the host, including real file-IO tests for the
prefs store and memory quarantine.

Still open from the audit (recorded, not fixed here): native child sessions are
forgotten rather than disposed because DSH exposes no per-child teardown on this
path, and the JSON stores mutate memory before the atomic write, so a failed
write can leave memory ahead of disk.

## 0.37.7 — 2026-12-01

Device refinements and a real navigation stack.

- **Layered sheets.** A sheet opened from 房间设置 now returns to it instead of
  dropping the operator into the conversation. Every sheet has one back control,
  top-left; the duplicate footer 关闭 buttons are gone. Escape follows the same
  rule. A first cut restored the parent without closing the child (both sheets
  stayed open); `closeSheet` now always closes the current sheet first, which is
  covered by a browser round-trip test.
- **Phone header.** The room name centres itself between the back button and the
  actions, and the global-search control is a bare 24px icon without button
  chrome. On desktop and tablet that icon is hidden: the rail and the
  diagnostics column already offer 全库搜索.
- **Phone kanban.** Three ~120px columns became a vertical stack of full-width
  sections with full-width cards. Column padding is inside the width now, which
  also removes the horizontal scrollbar this layout initially introduced.
- **Phone settings breathe.** One column of full-width 40px action rows instead
  of a two-column grid.
- **Activity timestamps.** A minimum width, right alignment and a gap from the
  card edge, in 10px secondary text, on every device — the tablet time read as
  clipped against the card edge.

## 0.37.6 — 2026-12-01

Phone ergonomics, second device pass.

- **Quick actions moved out of the input card.** They are now a toolbar directly
  above it, still one sideways-scrolling row. On phones the chips shrink to
  22px and the "加载更早的消息" button to 24px.
- **The sticky date divider is gone on phones.** `position:sticky` made 昨天 sit
  on top of the messages while scrolling, which is what the operator was seeing
  as text being covered.
- **Room drawer opener sits next to settings** in the header actions, instead of
  occupying the far left of the header.
- **Room title underline follows the text.** The header brand is a flex column
  with an inline-block title, so the 2px rule under a room name grows and
  shrinks with the name instead of spanning the header column.
- **Tests.** 171/171, locally and on the host; new assertions pin the toolbar
  being a sibling before the card, the removed date divider, the opener's new
  position and the title underline.

## 0.37.5 — 2026-12-01

Phone pass from a device screenshot.

- **Quick actions are one sideways-scrolling row.** The 0.37.2 wrap put them on
  two rows and cost the transcript a full line. They now scroll horizontally
  with the chips kept at natural width.
- **No search bar on the phone.** The transcript search strip is hidden below
  730px / 600px container width; 全库搜索 sits in the view switcher immediately
  after 团队, so it stays reachable on the same row as 动态 / 任务板 / 团队.
- **Truly full-screen panel.** The 0.36 top gap (52px reserved for the shell
  sidebar opener) is removed, and the sheets lose their compensating negative
  offset. The operator accepted the shell opener being covered. Measured on
  device: panel top 0, panel height = viewport height.
- **Delivery state no longer wraps** into a two-line stack next to the user
  bubble on narrow screens.
- **Tests.** 167/167, locally and on the host; the 0.36 shell-opener assertions
  were rewritten as the new full-screen contract.

## 0.37.4 — 2026-12-01

- **The glowing vertical bar over the diagnostics titles is removed.** The 0.23
  `.tk-card::before` accent gradient stayed on the card titles once the
  workbench frame made those cards edgeless and padding-free. The bar is
  disabled in this column, together with the card hover lift that no longer has
  a card to lift.
- **Tests.** 167/167, locally and on the host.

## 0.37.3 — 2026-12-01

Diagnostics legibility fixes reported from the running panel.

- **运行分析 was showing only its success ring.** 0.27's touch-density rule
  `.tk2-rings > div:last-child{display:none!important}` deleted the stat column
  (p50 / p95 / steps / failures / routes) and, in 房间, the native/ACP/budget
  badges. Those are data, not decoration; the column is shown again.
- **实时活动 no longer clips its rows.** The ticker was a two-column horizontal
  scroller, and clamping its overflow hid half of every event's text. It is now
  a single vertical list, one full-width row per event with the timestamp on
  the right; long entries ellipsize with the full text in the tooltip.
- **Settings is not duplicated.** The footer settings button is removed from
  both the diagnostics footer and the chat footer; the header keeps the only
  entry. Counters and service seams stay.
- **Tests.** 166/166, locally and on the host. New assertions pin the restored
  stat column, the single-column ticker and the single settings entry.

## 0.37.2 — 2026-12-01

A token-architecture and measured-accessibility pass over the 0.37 workbench.

- **One colour layer.** The 0.35 palette (`#f3f4f1`, `#6d5ce7`, `#18b7a5`…)
  and its separate `body[data-ds-dark-theme]` branch are gone. `--tk5-*` is now
  a set of aliases onto DSH semantic tokens (`--dsw-alias-bg-base`,
  `--dsw-alias-label-primary`, `--dsw-alias-state-business-primary`, …), so every
  older rule that reads them follows the app theme instead of a local palette.
- **Component measurements are tokens.** `--tk7-rail-w`, `--tk7-rail-collapsed`,
  `--tk7-side-w`, `--tk7-top-h` hold the frame's dimensions; the workbench rules
  reference them instead of repeating literals.
- **Measured contrast, both themes.** 375 text nodes per theme. Fixed the real
  failures: the "已投递" status label (2.28:1), the active code-toolbar button
  (3.91:1), the tab badge (3.71:1), code line numbers and ticker timestamps
  (3.71:1), the 空闲/live badges (2.28/4.23:1). Small text now uses the label
  tokens; state colours stay on dots and icons. Avatar gradients are darkened
  towards black — white initials on the raw warn/success tokens measured
  2.15–2.33:1. The remaining reported items are checker artefacts (the ring
  centre is painted by `::before`, measured separately at ~15:1).
- **Two layout defects found by measuring.** The diagnostics column overflowed
  the panel by 26px because its width excluded padding (`border-box` now), and
  the composer's quick-action chips ran off a 320px screen (they wrap now).
- **The 0.35 gradient underline on the selected room is removed**; selection is
  the inset bar and tint only.
- **Tests.** 163/163, locally and on the host. New assertions pin the token
  aliases, the removed hardcoded palette and the component measurement tokens.
- Not applied: the landing-page skill's page structure (this is a workbench, not
  a marketing page) and a shadcn/Tailwind toolchain (the plugin is built-free and
  styled by DSH tokens).

## 0.37.0 — 2026-12-01

A full front-end redesign after review found the panel had three competing
visual languages: a 0.35 hero deck, a 0.33 motion layer and a 0.34
humanization layer stacked on top of one another. One frame replaces them.

- **Three-column workbench.** A room rail (search, rooms, global actions), the
  chat column, and the diagnostics column. The rail collapses to a 54px icon
  strip; below 600px it leaves the screen and the existing drawer takes over,
  opened from a header button.
- **The hero deck is deleted.** `DeckHero`, its orbit/mesh scenery and the
  "BOT STUDIO" kicker are gone. The same live state now drives the header
  status cluster, the member strip and the work card; "梳理进展" stays
  available as a composer quick action.
- **Header renders each control once.** 0.36 printed the online/queue/latency
  badges twice. The view switch (动态 / 任务板 / 团队), focus mode, diagnostics
  toggle and settings moved into the header, so the old second toolbar row is
  gone too.
- **One accent, no gradient fills.** The user bubble was a hardcoded
  `#7563e8 → #5b4fc4` gradient with white text; it is now an 8% tint of the DSH
  business accent with primary text, and bot replies read as documents with a
  2px rule instead of coloured cards. Light and dark both follow the tokens.
- **Quiet surfaces.** 1px separators replace card shadows in the diagnostics
  column, the composer and the kanban. Decorative aurora/mesh/orbit/pulse
  animation is switched off; state is carried by text and colour.
- **Phone layout fixed.** The service footer moved inside the chat column —
  as a root-level child of the new horizontal flex layout it had become a
  fourth flex item and consumed a third of a phone screen.
- **Tests.** 161/161. New `product-037.test.mjs` pins the three columns, the
  single status cluster, the removed deck, rail ownership of room actions, the
  phone drawer fallback and token-driven bubbles; the 0.35.x layout assertions
  were rewritten for the new frame.

## 0.35.2 — 2026-12-01

- **Top actions move left.** Brand → status/search/new → room list is the new
  left-to-right order; the **动态 / 任务板 / 团队 / 设置** row starts at the left
  edge. Narrow layouts cannot push these actions back to the right.
- **No layout regression.** Phone idle chat remains 512px, tablet 355px, live
  phone chat 265px; the full-width Team grid is unchanged.
- **Tests.** 148/148, including explicit desktop order and narrow flex guards.

## 0.35.1 — 2026-12-01

A chat-first correction after field review found that the 0.35 deck and member
strip squeezed phone/tablet conversations despite overflow checks passing.

- **Compact default is conversation only.** At container widths up to 1080px,
  **动态** hides the command deck, member strip and inapplicable rail/focus
  controls. No blank placeholders remain.
- **Team becomes a real page.** The compact-only **团队** tab restores the full
  deck, members and existing diagnostics. The hero's brief action returns to
  the visible chat before focusing the composer.
- **Responsive diagnostics.** Tablets use two content-sized columns; phones use
  one scrolling column. The legacy 280px touch-rail width is explicitly removed
  in this view. `grid-auto-rows:max-content` prevents `overflow:hidden` cards
  from shrinking their grid tracks and overlapping.
- **Measured browser evidence.** Idle conversation height: 355px at 1024×768,
  512px at 390×844. Live phone: 265px conversation + 190px work card; composer
  remains at 793px inside an 844px viewport. Desktop remains unchanged.
- **Tests.** 145/145; `product-035-1.test.mjs` pins the real tab/view wiring,
  default compact hiding, full-width team grid and content-sized rows.

## 0.35.0 — 2026-12-01

A structural **Bot Studio** redesign, made after the 0.34 interface was judged
visually indistinguishable despite its large effect inventory. This version
changes the product shell and information hierarchy, not only its colors.

- **Command deck.** A large room surface combines a real member orbit, active
  state, current tool/reply, queue successor, event waveform, task completion
  and API latency. Idle and live layouts differ: the deck contracts while work
  runs to return space to the transcript.
- **Conversation canvas and focus mode.** Rounded message canvas, asymmetric
  bot/user bubbles, a floating composer, quiet right-hand diagnostics, larger
  type and fewer grey borders. Focus mode hides diagnostics/member noise and is
  available from the header, settings, command palette and Ctrl+Shift+J; its
  preference survives reload.
- **Twenty state-driven effects.** Ambient mesh, live beacon, dual orbit, core
  breathing, member pulses, current-step scan, waveform growth, room reveal,
  active-tab glow, message/delivery acknowledgement, composer aura, send charge,
  voice pulse, work sweep, phase travel, step scan, waiting eclipse, task
  shockwave and reconnect sweep. Every one has reduced-motion coverage.
- **Visible live work.** The work card is open by default and rendered between
  transcript and composer, never inside the auto-following scroll container.
  Detail scrolls inside the card; desktop and phone composers remain on screen.
  Light and dark work cards share the same deep real-time surface.
- **Queue and scheduling.** `/api/teamkit/work` adds `nextBot`, bounded unique
  `queueBots`, `totalSteps`, `doneSteps`, `failedSteps`, `startedAt`,
  `lastEventAt` and `longestRunningMs`. Direct work enters before pending relay
  turns while preserving direct and relay FIFO; the running turn is never
  preempted. TEAM_PROTOCOL rule 13 requires a fresh operator-message/task-board
  check before handoff.
- **Sixty frontend iterations.** R01–R60 plus V01–V20 and F01–F08 are mapped to
  source anchors in `PRODUCT-0.35.md`.
- **Verification.** 141 tests passed locally, on the deployed host and from an isolated clean
  copy. Authenticated Chromium covered desktop/tablet/phone, light/dark,
  live/waiting states, member settings, focus-mode persistence, task board,
  reduced motion and console errors. Legacy browser checks also passed for
  editing, favorites, notifications, search history, context scroll, drag state
  and phone overflow. No model turn was spent: only send/work responses were
  routed in the browser; the real work/status contracts were checked separately.

## 0.34.0 — 2026-12-01

A humanization and preference pass: 40 more frontend iterations (UI61–UI100),
completing the requested 60 iterations after the 20 effects (UI21–UI80), with
20 bonus items. Adoption choices are backed by public product research.

- **Editing and voice.** User messages get **edit and resend** (the original is
  retained and the action is labelled as such). A **microphone button** uses the
  browser speech-recognition API, appends interim text to the draft, and hides
  itself when unsupported.
- **Notifications.** Opt-in **browser notifications** for replies and failed
  deliveries while the panel is in the background; permission is requested from
  the settings toggle, never on load.
- **Organization.** **Favorite/pinned rooms** persist in `localStorage`, sort
  first and show a star on the room tab. The context rail remembers its scroll
  position per room. Full-library search keeps the **last 5 queries** and Enter
  locates the first hit.
- **Task board.** Cards are **draggable across columns** using the same explicit
  status operations; unsupported transitions ask the user to reopen first.
- **Preferences.** Relative/absolute time, a local **reduce-motion** switch, and
  a notification switch live in room settings.
- **Interface polish.** Transcript skeleton on first load, sticky date
  separators, transcript/rail scroll shadows, per-step details, failed-step chip,
  queue bump, stage-colored rings, live-rail `+N`, toast click-dismiss and
  countdown ring, sticky board headers, empty-column CTA, status stripes,
  external-link glyph, code-copy glow, thin code scrollbars, tabular numerals,
  autofill/dark-badge/disabled-cursor fixes and reduced-motion coverage.
- **Research evidence.** Public adoption signals (Open WebUI 159,881 stars,
  LobeHub 86,289, LibreChat 47,691, OpenMausBot 29,303) and the top
  community-requested features by GitHub reactions are recorded in
  `PRODUCT-0.34.md`; features needing new backends (RAG, OAuth, realtime voice,
  image generation) were deliberately not faked.
- **Verification.** `npm test`: 133 passed / 0 failed locally and on the host;
  real-browser checks for edit, favorites, time mode, notification toggle
  (permission stubbed in headless; native API in real browsers), reduce-motion,
  toast dismissal, search history, context scroll restore, drag affordances,
  sticky dates and 390px overflow. The host’s agent-teams 400 remains unrelated.

## 0.33.0 — 2026-12-01

A visibility pass: every waiting, loading, routing, tool, reply and completion
state now has a state-driven visual, and the interface was iterated 60 times
(20 effects + 40 polish items).

- **Twenty dynamic effects.** Boot orb with staged steps; aurora activity band
  whose speed follows active bots; a global live rail of running bots; a
  mission-control work card with a phase rail; a per-step timeline with
  durations; a turn-budget ring; a live reply draft with a caret; a route radar;
  a completion stamp with a drawn check and confetti; a working equalizer; a
  60-minute activity waveform; a rotating wait card with real elapsed seconds;
  an offline countdown with automatic retry; a command-palette spotlight with
  contiguous/subsequence match marks; a scroll-progress jump pill; toast icons
  with a hover-paused life bar; a task success glow; an animated team-pulse
  connector; and a room-switch blur lift.
- **Work metadata.** `GET /api/teamkit/work` returns `meta` (active/done/queue,
  running, chains, turns/maxTurns) and each work row carries per-step
  `durationMs` plus step counts. Durable `work-run` records keep step durations.
  `/api/teamkit/status` exposes `live.rooms` and `live.active`.
- **Live cadence.** Work polling is 1.2 s while a bot is running and 2.4 s when
  only a finished strip remains. Offline/degraded mode retries once per 15 s
  with a visible countdown.
- **Prompt discipline.** Team protocol rule 12 asks bots to make each real tool
  step observable instead of bundling unrelated operations.
- **Polish.** Design-token layer, scrollbar/selection/focus refinement, touch
  hit-slop, sheet backdrop blur, sticky table headers, empty-state orbits,
  safe-area insets, toast stack behavior, fuzzy palette ranking, queue chips,
  send charge ring, live-card header/peek, member orbit ring and reduced-motion
  coverage for every new selector.
- **Verification.** `npm test`: 129 passed / 0 failed locally and on the
  deployed host. Real browser at 1440×900, 1024×768 and 390×844; light contrast
  ≥ 5.8:1, dark ≥ 8:1; reduced motion computes `animation-name: none`; no
  horizontal overflow at 390.

## 0.32.0 — 2026-11-30

A phone layout pass: the room tabs move from a full-width top row into a
collapsed left drawer, giving the conversation the height back.

- **Phone room drawer.** At `≤600px` the top room strip is hidden. A compact
  pill in the brand row shows the active room and room count and opens a
  300px left drawer with the same room rows (46px), search, current-room dot
  and lead labels. The drawer is closed by default and closes on room
  selection, the close button, the backdrop or `Escape`. It is rendered at the
  root with `position:fixed` so the sticky, backdrop-filtered top bar cannot
  become its containing block.
- **Chat gets the space back.** At 390×844 the top bar drops from ~80px to
  ~43px, the feed starts at `y=125` instead of `y=167`, and its height grows
  from 635px to 677px. Desktop 1440×900 keeps the top strip and the same
  `844×773` chat.
- **Tests.** 123 passed / 0 failed; `test/product-032.test.mjs` covers the
  default-closed drawer, phone-only hiding, shared row renderer, overlay,
  Escape and the fixed-position rule.

## 0.31.1 — 2026-11-30

A reliability and layout pass: the ACP scan list is readable, bot-to-bot
messages are deferred instead of deadlocking, the work card is compact with an
explicit stall signal, and the room moves its state tools into a left rail.

- **ACP scan list.** `.tk-agentFound` was flex-shrunk to 4px inside the sheet,
  so its scrollbar had no visible area, and the render hid results after the
  first 12. It is now `flex:none` with `max-height:min(42vh,360px)`,
  `touch-action:pan-y` and `overscroll-behavior:contain`; every result is
  rendered. The member-sheet footer also splits the profile actions from the
  pinned Cancel/Save row on phones.
- **Bot-to-bot deferred handoff.** A bot that called `teamkit send` inside its
  own room turn waited on the queue that was waiting on its turn. When
  `activeCallerTurn` recognises the caller, the host now queues the message,
  returns `{ok:true, deferred:true, queued:true}` immediately, and starts the
  teammate after the caller's turn ends. Labels and stored names both resolve,
  so `bot: "取证员"` reaches the `scout` member instead of being dropped. The
  protocol and tool description tell the bot not to wait for the reply in the
  same turn. The tool value is normalised at the boundary (string target list,
  JSON round-trip for the awaited result), so an empty teammate reply cannot
  surface as DSH's `value is not lossless JSON` error. Operator, hook and
  routine calls still await the normal result.
- **Hard turn budget.** `raceAbort` wraps `sendMessage`, `startActivation` and
  `act.result`; a provider/tool that never settles now produces `send-failed`,
  clears the child binding and releases the room queue. Start failures also
  emit `send-failed` instead of returning silently.
- **Compact live card.** The default work card is an ~85px strip with a moving
  glyph rail (`你 → bot`), stage ticker, elapsed time and heartbeat; the phase
  rail, route row and per-bot tool spans are behind `详情`. A bounded
  `reasoning`/text preview shows thinking/reply progress.
- **Stall detection.** After 20s without a work update the card pauses the rail
  and says `已 N 秒无新事件 · 仍在等待模型/工具`; the next event clears it. No
  invented progress percentage.
- **Tool-step labels.** `teamkit` tool calls now show `团队协作 · 派发/查看任务/
  分析路由…` instead of a generic `调用工具`.
- **Left context rail.** The selected room no longer repeats its title, status,
  `主 Bot · 值班协调 · 2 位成员` or `智能路由` at the top. The rail is the first
  grid column (`320px`), the chat takes the rest, and the search box plus `全库`
  are pinned at the rail's top. The rail's cards use 12.5–13px/600–700 text, the
  member chips shrink to a 34px strip, live activity flows into a second
  horizontally scrollable column, and `快捷键 ?` plus the version line move to
  the rail foot. Collapsing the rail returns search and footer to the chat.
- **Reaction popover.** `.tk-msg` allows overflow, the popover uses
  `z-index:1200`, and own-message popovers flip to `right:0`, so the four
  reaction buttons are no longer covered by the left rail.
- **Queue and abort hardening (audit pass).** A pre-aborted signal no longer
  leaves the abandoned provider promise without a rejection handler
  (`unhandledRejection`); every queued chain now has its own completion promise
  and result list instead of receiving the first chain's results; hook and
  routine deliveries go through the same room queue, so they cannot overwrite
  a live child's resume watcher; quote text is router context only and cannot
  redirect explicit `@mentions`; an aborted route no longer falls back to a
  detached lead turn; early delivery failures emit `send-failed` and close the
  live row; and a send that finishes after a room switch no longer reopens
  pending/typing or applies the old room's task board to the new one.
- **Tests.** 121 passed / 0 failed; `test/turn-guard.test.mjs` covers the live
  caller, deferred handoff and raceAbort (including a late rejection after
  cancellation); `test/product-031.test.mjs` covers ACP scroll, compact flow,
  stall, footer split, describeTool label, per-chain queue, abort-aware routing
  and the 0.31.1 left-rail/layout markers.

## 0.30.0 — 2026-11-30

A group-chat model pass: one-bot rooms, reference-compatible responder policies,
bounded bot-to-bot relay, and a single room-settings entry.

- **Single Bot / group creation.** The create drawer now has `单 Bot`, `群聊` and
  `自定义` modes. A single-bot room is a real one-to-one room with exactly one
  member and no synthetic Chief; a group may include the Chief or not. Create is
  direct (`POST /api/teamkit/import` with a JSON room and `createOnly: true`), so
  135 catalog personas keep their full multi-line text instead of being flattened
  through YAML. Existing `生成模板` remains available for manual editing.
- **Responder policy.** Rooms persist `responder: auto | lead | mentions |
  everyone` and `relayDepth: 0..6`. `auto` keeps the router (one fitting bot,
  fall back to the lead); `mentions` answers nothing without an explicit mention;
  `everyone` answers with the whole roster. `@name`, `@everyone` and `@all`
  override the policy. The parser rejects email/local-part prefixes and Unicode
  word suffixes, and ignores an ambiguous name shared by two members.
- **Bounded bot-to-bot relay.** A bot reply can mention a teammate; `lib/index.js`
  queues that turn in the same room, serializes it behind the current speaker,
  excludes the sender and everyone who already spoke, and stops on the room's
  `relayDepth` or the 8-turn cap. A bot's `@everyone` is ignored. Relay turns are
  recorded as `relay`/`relay-queued` events, not as fake user messages, and are
  not written into the user Q&A archive.
- **Room settings.** The crowded header actions (library, add member, records,
  playbooks, edit, duplicate, export, density, delete) are now one `设置` sheet.
  It also edits the responder policy and relay depth. The top bar keeps only the
  room switcher, search, `新建` and the room tabs/context toggle.
- **Prompt provenance.** `docs/PROMPT-PROVENANCE.md` states plainly that all 135
  prompts are original, not scraped or machine-translated; it lists the public
  role catalogs and Grok Bot/OpenMausBot mechanics used as references.
- **Tests.** New `test/room-chat.test.mjs` and `test/room-create.test.mjs` cover
  mention boundaries, all four policies, relay bounds, one-bot rooms, policy
  persistence, re-import preservation and the router's `__all__` branch.

## 0.29.0 — 2026-11-30

An operator-facing pass on prompt quality, ACP friction and visible motion.

- **English prompt pack.** All 135 catalog roles are now native English working
  briefs with Mission / How You Work / Inputs / Deliverable / Quality Gate /
  Collaboration / Boundaries; no Chinese duty line is translated word-for-word.
  `MAIN_BOT` is English too, with the green/yellow/red authority model and the real
  `member-add` / `member-config` names. `lib/discipline.js` and `lib/protocol.js`
  were rewritten in English, as were the prompt headers for room instructions,
  facts, archive, quotes and long-term memory. Chinese UI labels stay.
- **Migration.** A pre-0.29 Chinese role card is detected by its deterministic
  header, and the earliest short one-line Chinese duty by its 你-led seed shape
  (plus exact historical hashes where available); both upgrade in place. A custom
  persona outside those shapes is preserved.
- **ACP one-click bind.** Clicking a scanned agent now performs the real
  `/acp/test` handshake and then saves the binding (`agent: 'acp'`, permission
  `reject`) without filling fields or pressing Save. Shell wrappers are refused
  before spawn; a failed handshake keeps the sheet open with a redacted error.
  The old fill-only `pickDiscovered` path is removed.
- **Twenty visible motion effects.** Activity rail, boot sequence, room transition,
  message-arrival sweep, thinking bubble, tool-flow connector, done stamp, send
  ripple, toast stagger, ACP radar, discovery cascade + bind progress, save fill,
  task burst, context-ring fill, sparkline draw, error shake, offline beacon, sheet
  spring, member orbit and count-up numbers. Every effect is state-driven and has a
  `prefers-reduced-motion` fallback.
- **Tests.** 93/93 (was 89). `test/product-029.test.mjs` enforces the English
  personas and scaffolding, the one-click ACP path, all 20 effect tokens and the
  reduced-motion coverage; existing 0.23/0.28 ledger tests still pass.
- See `PRODUCT-0.29.md` for the item ledger and boundaries.

## 0.28.0 — 2026-11-30

A resilience and collaboration pass on top of 0.27. The 0.23 product ledger is now a
machine-checked regression surface (60/60 still present), and this release adds 20
new product items rather than re-labelling the old ones.

- **No blank panel.** A class error boundary wraps the panel and offers retry/reload;
  a failed first load gets an explicit retry card instead of an empty workspace.
- **Connection truth.** Offline/refresh failures show a non-blocking banner with the
  last-known-data warning and a retry button.
- **Keyboard and focus.** Alt+1…9 selects a room, `[`/`]` walks the room order, and
  every modal traps Tab inside its topmost dialog and focuses its first control.
- **High contrast.** A targeted `forced-colors: active` layer keeps card borders,
  selected room/tab states, focus rings and buttons visible without replacing the
  whole design.
- **Member operations.** Set another member as lead, duplicate a member (fresh child,
  no inherited context), or remove a member with an explicit confirm; a room keeps at
  least one member and promotes a new lead if the old one is removed.
- **Room operations.** Duplicate a room's bots, instructions, routines, playbooks and
  selected facts without copying live child/session state or operator pins.
- **Prompt and memory visibility.** Read-only prompt preview (persona + protocol +
  room instructions + selected facts + archive instruction) and per-bot long-term
  memory (summary, recent exchanges, folded/compaction counts) from the member sheet.
- **Context history.** The context card renders the last 12 compaction occupancy
  ratios as a compact sparkline, with a warning color at ≥85%.
- **Message links.** Copy a local `#tk=<room>:<eventKey>` link (never the auth query);
  opening it selects the room, scrolls to the row and flashes the target.
- **Phone header fix.** The room action row no longer squeezes “动态/任务板” into a
  two-line sliver at 390px; its controls stay on one horizontally scrollable line.
- **Tests.** 89/89 (was 85): the new 60-item ledger guard, member/room invariants,
  and static client/backend surface checks. Real-browser checks at 1568 and 390,
  offline mode, forced colors, focus trap and member/room operations.

## 0.27.0 — 2026-11-30

Real touch density for wide tablets and phones, and the product name becomes **Bot**.

- **Touch detection, not just width.** A 1366–1600px tablet reports a desktop-sized
  container, so the 0.26 width queries never fired. The root now gets `tk-touch` when
  `(any-pointer: coarse)` matches or touch points exist at ≤1600px; the 1600px guard
  keeps a touch-enabled desktop monitor on the roomy layout.
- **Density is actually reduced.** Measured at 1568×1063: header 66→47px, room tab
  40→32px, action buttons 30→24–26px, member card 64→40px (avatar+name only), composer
  160→106px, input 52→32px (one row), quick chip 23→18px, context rail 320→280px,
  context card 281→195px (pulse/extra badges hidden), footer 39→27px. Phone composer
  126→105px with a 34px input and 28px send button.
- **Brand is now Bot.** Header eyebrow/title `BOTS` / `Bot`, menu item `Bot 团队协作`,
  sidebar action `Bot`, plugin display name `Bots` / `Bot`, export title `Bot 对话`.
  Internal package/room names stay `dsh-teamkit` and “room” so existing installs and
  data keep working.
- **Tests.** Export assertion follows the new `Bot 对话` title; a static client-surface
  guard checks the touch selector/name, and the full suite is 84/84.

## 0.26.0 — 2026-11-30

Phone/tablet adaptation for the team-room UI, plus ZCode's public context-compaction
and prompt-caching ideas adapted to per-bot budgets.

- **Phones get a full-screen room, not a squeezed desktop panel.** The host hides the
  main panel below 730px, so `.tk-root` becomes `position:fixed; inset:0; 100vw ×
  100dvh` at that width, with a back button in the brand row that calls
  `ctx.layout.selectPanel(null)`. Body-level horizontal overflow is gone at 390×844.
- **Two-row mobile header.** Room tabs move to a full-width horizontally scrolling
  strip, the room title/actions row wraps, and the action bar scrolls as one row
  instead of wrapping into a tall stack. Member chips collapse to avatar + name in a
  single scrolling row; gauges/roles/crown are hidden on phones.
- **Compact touch sizing.** At ≤768px the segmented controls are 26px, tool/icon
  buttons 28px; at ≤600px they are 24px, quick chips 21px, member avatars 26px, send
  32px, composer 12.5px text. The composer tool row is hidden on phones and
  keyboard hints/footer seams are removed, so the input stays reachable without
  scrolling. Tablet widths keep the desktop structure but use the 768px sizing.
- **ZCode-style compact threshold.** New `lib/context-policy.js`:
  `reserve = min(maxOutputTokens, max(21K, 8% of window))`, `buffer = 13K`,
  `threshold = min(window − reserve − buffer, window × contextCompactAt)`. The 21K/13K
  floors scale down for tiny bots (1,600/256 → 1,216). `contextCompactAt` now defaults
  to 0.9 and clamps 0.5–0.98. `context-reset` reports
  `threshold/reserve/buffer/zcodeThreshold`.
- **Per-bot summary budget.** The durable summary is capped at
  `min(contextSummaryChars, 25% of window, 50% of maxOutputTokens)` with a 400-char
  floor instead of always 6,000; `ContextMemory.compact/promptBlock/remember` accept
  the budget, so both threshold compaction and the 40-exchange overflow fold stay
  inside the bot's budget.
- **Stable prompt prefix for provider caching.** A resumed child receives only the
  changing tail (room instructions, facts, memory, quote, message); protocol and role
  discipline are sent once when the child is created and again after compaction or a
  fresh child. This follows ZCode's frozen prompt snapshot instead of rewriting the
  prefix every turn.
- **Tests.** New `test/context-policy.test.mjs` (7 cases) covers the 1M/110K and
  200K/32K thresholds, tiny-window scaling, ratio ceilings, summary budget, the
  overflow fold, and the `ContextMemory` option plumbing; `discipline.test.mjs` adds
  a resume-prefix case. Full suite 82/82.

## 0.25.0 — 2026-11-30

Per-role work discipline distilled from the user's Skill 1 (C1–C22), and a written
record of what was deliberately not adopted.

- **One discipline block per role family, not the whole skill.** `lib/discipline.js`
  has a 9-line common block (answer first, restate before acting, separate fact from
  assumption, no “done” without self-verification, approval for external/destructive
  actions, quantified delivery, better-option disclosure, jargon/memory lookup,
  self-decided list) plus family blocks:
  `general / eng / ops / data / research / content / growth / design / product /
  security / biz / personal / lead`. Twenty roles get an extra block (`qa`, `review`,
  `incident`, `release`, `backup`, `sre`, `oncall`, `architect`, `tech-lead`,
  `frontend`, `mobile`, `android`, `ios`, `database`, `api`, `security`, `secops`,
  `analyst`, …). `botPrompt` injects the selected block every turn for native and ACP
  bots; unknown custom bots get the neutral `general` block, never a random role's
  rules.
- **Explicitly not the full skill.** The per-turn user-framework prediction, chat
  archive duty, script/tool/product tier gates and personal framework data stay in
  the skill, because they are either personal, one-off-task rules, or too heavy for
  every bot turn. The mapping and the reasons are in `docs/design-references.md`
  (“Not adopted, and why”).
- **Tests.** New `test/discipline.test.mjs` (4 cases) checks every catalog category
  gets a bounded block, engineering vs content blocks really differ, QA/review/lead
  extras are present, and unknown bots get the neutral block. Full suite 74/74.

## 0.24.0 — 2026-11-30

DSH-wide shared knowledge, a real per-bot long-term memory, and route/compaction
observability. Context design follows public agent-engineering sources, not DSH internals;
see `docs/design-references.md`.

- **Shared context bank for every DSH agent.** 基础信息 and 用户信息库 moved out of the
  team plugin into one bank at `$DSH_HOME/context-bank/library.json` (override with
  `contextBankDir`). A legacy `teamkit/library.json` is copied once and left intact.
  New `context_bank` tool (`stats` / `facts` / `fact-add` / `fact-update` /
  `fact-delete` / `search` / `fetch` / `archive`) and a neutral
  `GET|POST /api/context-bank` route let normal conversations use the same facts and
  Q&A archive without a Team Room; `bin/context-bank.mjs` gives shell-only agents such
  as the Super Agent main Session the identical action layer over the same file. Team
  rooms keep selecting facts for automatic injection; `archive` defaults to room `dsh`.
- **Per-bot long-term memory.** At 80% of a bot's `contextWindow` (configurable via
  `contextCompactAt`, clamped 0.5–0.95) the plugin folds all but the last
  `contextKeepExchanges` (default 2) into a bounded summary (`contextSummaryChars`,
  default 6,000), recycles the native child, re-injects the memory block, and emits
  `context-reset` with `compacted` / `folded` / `kept` / `summaryChars`. Memory is
  stored per room+bot under `teamkit/memory/<room>/<bot>.json`, survives restart, and
  auto-folds overflow above 40 exchanges. Summaries are labeled history, not current
  truth. The old 85% reset-only path is gone; `CONTEXT_RESET_RATIO` and the docs now
  say 80%.
- **Route observability.** `routeMessage` records `floor`, `latencyMs` and the
  fallback/reason on every routed turn. `/metrics` totals add `routes`,
  `routeFallbacks`, `routeLowConfidence`, `routeAvgMs` and `compactions`; the panel’s
  metrics card shows 压缩 and a 路由/回落/均 row. `context-reset` toasts report how many
  exchanges were folded and kept.
- **Team protocol.** HANDOFF now treats `Status=done` with empty `Evidence` as partial
  and a `Next Action` without an owner as invalid; acceptance criteria must be
  mechanically checkable and a reviewer blocks only on real blockers (3 rejects then
  escalate).
- **Docs.** README documents the shared bank, the `context_bank` tool and the
  `/api/context-bank` route, memory paths and configuration. New
  `docs/design-references.md` records Anthropic, Letta, LangGraph/LangMem, Mem0,
  OpenAI Agents SDK, OpenMausBot and CAMEL sources plus what was adopted or rejected.
- **Fixed during live verification.** Resumed child turns — the normal path after a
  bot's first turn — estimated context from question+reply only and skipped
  `memory.remember`, so the budget grew roughly 15× too slowly and durable memory
  captured only the first exchange. Both native paths now call one `recordTurn` helper
  with the exact delivered prompt, memory write and archive (regression test included).
- **Tests.** New `test/context-memory.test.mjs` covers compaction/reload, per-room/bot
  scoping, bounded summaries, shared-bank CRUD/confirmation, legacy migration and the
  resumed-turn usage/memory recording and the shell CLI over the same bank; route/ratio
  expectations updated to 80%. Full local and <host> suites pass (70/70).

## 0.23.0 — 2026-11-30

The 60-item product pass: a second UI layer, conversation collaboration tools, live
work visualization, and six new read/persist APIs.

- **Visual layer (`tk2-*`).** 24 new icons; primary/secondary/ghost/danger/icon button
  variants with press scale and hover sheen; focus-glow fields and an invalid border
  wired to member-persona validation; card heads with icon/action slots and hover lift;
  `live/ok/warn/err` badges; empty states with a CTA; four skeleton shapes; toasts now
  animate a 5 s progress bar, accept an action button (`去任务板`, pin `撤销`) and cap
  at four.
- **Top bar.** Sticky blurred header with a gradient edge; room strip has edge fades,
  wheel-to-horizontal scrolling, a hidden scrollbar (the thick Chromium track is gone),
  collapse to the active room + count, 0.18 s tab fade-in and hover preview cards. The
  create menu covers task/template-room/member/work-log. Room search expands on focus,
  shows an `Esc` hint, stores the last five filters in `localStorage` and offers them as
  chips. Status cluster reports online/running bots, pending queue and API latency.
- **Members.** Lead crown + warm border, model badge, presence dot, relative last-active,
  hover send/settings/reset, search above 8 bots, and two compact rings: active ratio
  and a green/blue native-vs-ACP composition ring. The room card now uses a per-room ACP
  count instead of the global total.
- **Conversation.** Icon toolbar with tooltips (copy/reply/resend/pin/task/handoff),
  local emoji reactions (`teamkit:reactions`), persisted pins with a top bar and jump,
  same-author grouping, long-message collapse/fade, code blocks with language/line
  numbers/wrap/copy, Markdown quotes/tables/task lists, `Ctrl/Cmd+F` search with
  prev/next + hit indices, new-message divider, jump-to-latest, clickable quote avatars,
  delivery states and retry.
- **Composer.** Glass card + focus glow, floating tools, seven slash commands, five quick
  chips, per-room draft persistence with a saved badge, character ring with over-limit
  shake, send ring and success check morph, target picker (lead star + search), drag to
  resize (52–340 px) and double-click reset.
- **Live work.** Four-phase stepper (route/think/tool/reply), live elapsed/steps/active/
  token meta, per-step durations, expandable tool details, per-bot context bars, team
  pulse, p50/p95/success analytics, filterable ticker, task ring + mini burndown.
  Verified with a real `sleep 6` turn: 路由✓ / 思考● / 工具✓ / 已用 11 秒 / 步骤 6 秒.
- **APIs.** `GET /metrics`, `/routines`, `/health`, `/search`, `GET|POST /pin`, and
  `GET /export?format=md|json|html`. `nextCronRun` rejects impossible dates;
  `summarizeRuns`/`searchEvents` are pure and unit-tested; pins survive a template
  re-import. HTML export escapes content; JSON uses `dsh-teamkit/transcript@1`.
- **Fixed during the pass.** A null `room` on first paint crashed the new status badge
  and blanked the page; it is now guarded. The room card's ACP count no longer leaks the
  global total. The room strip's native scrollbar is hidden while wheel scrolling stays.
- **Tests / deployment.** Local and <host>: 64/64 `node:test` pass; `test/product.test.mjs`
  covers pins, `nextCronRun`, analytics/percentiles, server search and exports. Browser
  verified at 1600 light, 900 light and 900 dark; md5 parity across `client.js`,
  `index.js`, `store.js`, `package.json`.

## 0.22.0 — 2026-11-30

Per-bot run settings, discovered ACP agents, structured role prompts, and a top-bar room
strip.

- **Per-bot context / output / reasoning.** Every native bot now carries
  `contextWindow` (default 1,000,000), `maxOutputTokens` (default 110,000) and
  `reasoningEffort` (default `medium`), persisted in `rooms.json`, accepted by templates
  and `POST /api/teamkit/bot`, and exposed as three fields in the avatar sheet. Output
  and effort are passed to DSH's in-process child `agentOptions`; effort is resolved
  against `llm.resolveModelInfo` and the nearest supported level is used (DeepSeek V4
  offers off/low/high/max, so `medium` → `high`, disclosed in the sheet and
  `runDetail`). Output is clamped to the model's own `maxOutputTokens`. The live
  DeepSeek V4 catalog reports 1,000,000 context and 256,000 output, so the defaults fit
  without clamping. Verified on the deployment host: a temporary bot with
  `maxTokens:300 / low` really ran with those options; the lead changed another bot to
  `400 / high` through the `member-config` tool and the values persisted.
- **Context memory model made explicit.** Research conclusion: DSH's `contextWindow` is
  model-catalog metadata, not a per-child `AgentOptions` field, and each teamkit bot has
  its own child session while the room transcript is not auto-injected (only the current
  message/quote/facts). The plugin therefore treats the configured context as a
  **host-side memory budget**: `estimateTokens` over the bot's own send/reply records,
  and at 85% `contextBudgetExceeded` resets the child and emits `context-reset`
  (used/budget) before the next turn. A budget-only edit keeps the conversation; output
  or effort edits rebuild the child. This is disclosed as a budget, not faked as a model
  API capability.
- **The main bot can configure other bots.** New tool action `member-config` (lead-only:
  the caller's session must be the lead's child) patches a member's context window,
  output ceiling and reasoning depth. `member-add` accepts the same three fields.
  Verified live: chief changed the reviewer to `maxOutputTokens:400`,
  `reasoningEffort:high`; a `member-config` event was emitted and the values survived a
  reload.
- **ACP agent discovery replaces static-only presets.** New `lib/discover.js` scans
  `PATH` plus common install directories (`/usr/local/bin`, `/usr/bin`, `/opt/*/bin`,
  `~/.local/bin`, `~/bin`, `/snap/bin`, and the Windows equivalents), dedupes realpaths,
  and lists known adapters (hermes, zcode-acp, zcode, deepagents-acp, claude-code-acp,
  codex-acp, gemini-acp, qwen-acp, opencode-acp, kimi-acp, cursor-agent-acp, goose-acp,
  amp-acp) with absolute path/args; other `*acp*` executables are listed name-only and
  never auto-probed. `POST /api/teamkit/agents/scan` runs version probes (`--version`,
  timeout, no shell, scrubbed env) only for known candidates; `/agents` carries the
  cached list plus `scannedAt`. The ACP section has `扫描本机 agent`, a found list that
  fills command/args/env names, and a shell-wrapper warning. On the deployment host the
  scan found Hermes (`/usr/local/bin/hermes acp`), a generic `hermes-acp`, opencode and
  `spa-acp-tool`; selecting Hermes filled the binding end to end.
- **Structured role prompts.** The 135-bot catalog now builds each persona from a role
  card (【职责】【输入】【产出】【验收】【协作】【红线】) per category, and the main bot
  carries a full chief prompt (planning, green/yellow/red permissions, `member-add` /
  `member-config`, forbidden actions, three-row stage summary). This follows the user's
  Grok Bot research report/prompt pack, Anthropic's delegation four elements, CAMEL role
  lock, Hermes SOUL.md anti-filler, OpenMausBot HANDOFF/room discipline and Ekko
  approval/budget/evidence guardrails. Room prompts also prepend a shared team protocol
  (single owner, six-field HANDOFF, artifacts by reference, fact/assumption/done/pending
  separation, CONFLICT format, human approval for external actions, no filler). The
  router keeps using the short duty line, not the full role framing. Legacy bots whose
  persona exactly equals the old one-line duty upgrade automatically; a custom persona
  is preserved, and the avatar sheet offers `载入角色库提示词` when the slug exists in the
  catalog.
- **Top-bar rooms and real collapse.** The left room rail was removed; room tabs now sit
  in the header that used to hold only the “团队房间” title, with the counts on the left
  and the filter / `导入模板` / far-right `刷新` unchanged. A left chevron collapses the
  strip to the active tab; the right work header gains a chevron that collapses the
  320px context rail. Both were clicked on the live page (button labels flip to
  `展开…`), and the 800/900px layouts wrap the top bar instead of clipping.
- **Tests 59/59.** New `test/run-config.test.mjs` covers defaults, template parsing and
  rejection, store persistence/validation/reset semantics, effort fallback, the 85%
  recycle point, structured catalog/lead prompt, router brief, discovery (known vs
  generic, dedupe, no-probe), and the legacy-persona upgrade. Two existing tests were
  updated for the protocol block. Live browser verification: 1,000,000 / 110,000 / 中
  in the sheet, both collapse toggles, ACP scan found 4 agents, `v0.22.0` footer.
- **Known boundary.** `contextWindow` is a host budget (see above); `medium` is not a
  supported DeepSeek V4 level and resolves to `high`; existing custom personas are not
  rewritten automatically (the button is available); discovery lists known adapters and
  generic `*acp*` names, not every possible agent.

## 0.21.0 — 2026-11-30

Per-bot third-party agent binding over ACP (Agent Client Protocol).

- **Run mode per bot.** The avatar sheet now has `原生子 agent` / `第三方 ACP`.
  ACP bindings persist `preset`, `command`, `args`, an optional absolute `cwd`, the
  **names** of inherited environment variables, and a `reject` (default) / `allow`
  permission policy. `rooms.json` never stores an environment value. Switching mode or
  changing the binding resets the native child and closes the old ACP process.
- **ACP stdio client.** New `lib/acp.js`: NDJSON JSON-RPC v1 (`initialize`,
  `session/new`, `session/prompt`, `session/cancel`, `session/request_permission`),
  persistent process/session per room+bot, serialized turns, `agent_message_chunk`
  streaming, `tool_call`/`tool_call_update` work steps, permission decisions, 200k
  output cap, redacted one-line diagnostics, 8-session cap / 30-minute idle eviction,
  and process-group teardown on reset/remove/unload. No SDK dependency.
- **Security boundaries.** `spawn(command, argv)` never uses a shell, so message text
  cannot become a command. The environment is an allowlist plus explicitly named
  variables; `NODE_OPTIONS`, `LD_PRELOAD`, `PYTHONPATH`, etc. are refused. Permission
  requests default to `cancelled`; `allow` selects the agent's `allow_once` option.
  Templates and `member-add` always create native bots — imported untrusted content
  cannot choose an executable; only the authenticated panel/API can. Windows `.cmd`
  shims are not executed by the no-shell spawn; point `command` at the real `.exe`.
- **Prompt and transcript.** External bots get the same persona, room instructions and
  selected basic facts, but no teamkit tool hints (`archive-search`, `member-add`) they
  cannot call. Replies enter the transcript and user-Q&A archive; tool/permission
  events appear in the live work strip; spawn/exit/protocol failures emit
  `send-failed` with a redacted diagnostic and stay recoverable on the next send.
- **Presets and UI.** Built-in presets for `hermes acp`, `zcode-acp server`, and
  `deepagents-acp`; a `测试连接` action performs initialize + `session/new` without
  keeping the process. Member cards show `ACP · <preset>` plus an `ACP` badge; the hero
  counts bound bots. `GET /api/teamkit/agents` and `POST /api/teamkit/acp/test` back
  the UI; `/bot` accepts `agent` and `acp`.
- **Research basis.** The wire shape follows the host's official
  `@deepseek-ai/dsh-subagent-acp` provider and OpenMausBot's `customAcp` driver;
  Hermes Agent's `hermes acp` adapter/entry was read for its session and permission
  behavior; Ekko Studio's unified agent registry informed the per-bot binding model.
  The client is implemented in-tree because the official package creates one fresh
  process/session per run and cannot be configured per bot from the panel.
- **Tests 50/50.** New fake-ACP fixture covers handshake, session reuse, serialized
  manager turns, permission reject/allow, tool updates, cancel, spawn/exit failure,
  child crash, environment scrubbing, and binding replacement. Live on the deployment host: real
  Hermes ACP (`hermes acp`, v0.20.5) answered `HERMES-ACP-OK` through the client; the panel
  `测试连接` and a bound fake ACP bot answered `ACP-ECHO:...` end to end, permission
  deny/allow produced visible work steps, a missing agent produced `send-failed`, and
  native send still answered `NATIVE-OK`.
- **Known boundary.** The host's service user must be able to run and authenticate the
  external agent. On the deployment host the panel runs as an unprivileged service user
  while Hermes credentials/quota live under another user's protected home, so the
  panel's Hermes handshake fails visibly (observed: auxiliary provider payment/credit
  error) until the service user has its own provider config. ACP sessions are
  process-local and do not survive a DSH restart.

## 0.20.0 — 2026-11-30

Per-bot models, a guaranteed main bot, and a user context library.

- **Per-bot model route.** Bots — including the auto-added main bot — accept optional
  `provider`/`model` in templates, the import drawer and a new avatar-opened settings
  sheet. Blank inherits the room route, a model alone inherits the provider, and a
  provider without a model is rejected. The picker reads the live
  `llm.listProviders()`/`listModels()` catalog (5 s parallel bound, generic failure
  text) and still accepts a hand-typed id. Persona/route edits clear that bot's stored
  child so the next turn spawns with the new route; a label-only edit keeps the
  conversation. `/api/teamkit/models` and `POST /api/teamkit/bot` expose this to the
  panel. A duplicate `templateFromBots` declaration that shadowed the route-aware
  version was removed, so the generated template really carries every chosen route.
- **Every room has a main bot.** The import drawer prepends the catalog `chief`
  (“主 Bot”) when the picked roster has none; a template without `lead` falls back to
  the first bot; legacy `rooms.json` records are normalized with a lead. The lead's
  prompt carries a “主 Bot 权限” block and the `member-add` tool, so the main bot can
  add catalog or custom members (with optional provider/model) itself.
- **基础信息 / 用户信息库.** A two-tab drawer and durable `library.json`: shared user
  facts (500 max, category, title/content bounds) selected per room and injected into
  every turn as a 6,000-char “system announcement · facts” block; answered Q&A pairs
  archived automatically after every successful reply (10,000 max, deduped by
  room+question, grouped/filterable/searchable, 50 per page, two-click delete).
  Key-shaped strings are redacted before persistence; basic info refuses a clear
  credential assignment. `GET|POST /api/teamkit/basic-info` and
  `GET|POST /api/teamkit/archive`, plus `basic-info`, `basic-info-set`,
  `archive-search` and `archive-fetch` tool actions.
- **Failed turns are visible and recoverable.** A spawned child that returns no text,
  `stopReason: error` or a diagnostic now emits `send-failed` with the pinned
  `provider/model`, records an error `work-run`, and clears the stored child id instead
  of leaving later sends to resume a dead session. Empty replies no longer look like a
  successful turn.
- **Panel.** Member cards split avatar (settings) from body (send target), show
  `跟随房间模型` or `provider / model`, and suppress a duplicate “主 Bot 主 Bot” badge;
  the header gains add-member and library buttons; the room form edits display title
  and goal; the command palette lists both new drawers.
- **Tests 37/37.** Live-verified on the deployment host: live model catalog, a pinned working route
  answered `MODEL-PROBE-OK`, the main bot added `factcheck` through its own tool, a
  selected fact was answered from the injected block, and the same Q&A auto-archived
  and searched. Synthetic test rows were removed from the live event log (backup kept).

## 0.19.1 — 2026-11-29

Redaction hardening for the live/history step labels: `Authorization: Basic`
base64 values and MySQL’s attached `-p<password>` form are now replaced with
`[redacted]` alongside the existing Bearer, `--password/--token/--api-key`,
`sk-`/`ck_`/`ghp_`/`xoxb-` and `*_TOKEN=` patterns. Tests 28/28; display strings
continue to be bounded and flattened server-side before leaving the process.

## 0.19.0 — 2026-11-29

Navigation and discoverability for a room list that keeps growing.

- **Rail filter.** A compact search field under `房间` filters by room name as
  you type, with Esc to clear and an explicit “没有匹配的房间” state; the selected
  room is not changed by filtering.
- **Keyboard help.** `?` (outside an input) opens a shortcuts sheet: command
  palette, focus, send/newline, `@`, Esc, `?`, with platform-correct ⌘/Ctrl key
  caps. The footer has a `快捷键 ?` entry and the command palette lists it.
- **Command palette additions.** 工作记录 and 流程 are now runnable commands, not
  just header buttons.
- **Tests 28/28**; browser-verified filter results, `?` sheet, Esc close and the
  footer link.

## 0.18.0 — 2026-11-29

Playbooks were parsed, validated and stored since the first version, but there
was no way to see or run one. This release makes orchestration installable
content instead of dead data.

- **流程 drawer.** When an installed room has playbooks, a book button in the
  header opens a sheet with each playbook’s numbered steps and a
  `交给 <lead>` action. The sheet states that human-confirmation steps stop and
  ask.
- **Playbook prompt.** Running one sends a bounded (4,000 chars) structured
  prompt to the room lead: `【流程：name】`, every step, the reporting rule and
  the “don’t claim completion without verification” boundary. Delivery is
  detached, so the live strip appears immediately.
- **Starter coverage.** The 运维值班 starter now ships an 事件响应 playbook
  (scope → evidence → rollback/stop conditions → human approval), so importing
  it exercises the feature; old rooms without playbooks simply do not show the
  button.
- **Tests 28/28** (playbook parsing already covered); browser-verified with a
  temporary room.

## 0.17.0 — 2026-11-29

Run summaries now have a face. The context rail gets a compact **运行** card
built from the last eight `work-run` events (routing rows excluded):

- **Sparkline** — one bar per run, height relative to the slowest run, accent for
  success and red for interrupted, with a grow-in animation.
- **Three numbers** — success rate, average duration and total tool steps, plus
  “最近 N 次”.
- **Open the full history** — `查看工作记录 →` opens the same drawer as the
  header button.
- Empty state explains that the card fills after the first delivery; no fake
  zeroes.
- **Tests 28/28**; verified against real runs (20 s / 1 step) in the browser.

## 0.16.0 — 2026-11-29

A measured layout fix. At a 900 px window the panel was 844 px wide, but the
252 px room rail, 320 px context rail, 48 px padding and 18 px gap left the chat
only **205 px**: sentences wrapped every few characters and the composer’s target
picker stacked vertically.

- **Context rail hides below a 1080 px panel, not 800 px.** The old threshold was
  copied from a peer number that counted its own sidebar; this plugin has a room
  rail inside the panel. 1080 px is the smallest width that still leaves a
  ~442 px chat beside the rail, and at 900 px the chat now gets the full width.
- **The 4 recent-activity rows label `work-run`** as `运行记录 · <member> ·
  <duration> · N 步` instead of printing the raw event kind.
- **Tests 28/28**; browser widths 1600/1280/1000/900/820/768 checked for overflow
  (`root.scrollWidth == clientWidth`, document has no horizontal scroll).

## 0.15.0 — 2026-11-29

Live work disappears after ~12 s by design; the process itself should not
disappear with it. This release keeps a compact, redacted run history and makes
it readable without leaving the room.

- **`work-run` events.** When a turn (or the routing step) finishes, the server
  appends one summary to the room log: bot, start/end, duration, status, reply
  size and up to 12 step labels. Labels are already the redacted ones shown in
  the live strip; full tool arguments are never persisted.
- **工作记录 drawer.** A history button in the room header opens a right-side
  sheet with the latest runs (newest first). Each row shows status dot, member,
  duration, step count and relative time; expanding it lists the steps with
  ✓ / ● / ✕. Empty and loading states are explicit.
- **Transcript/export stay clean.** `work-run` rows are skipped by the
  conversation mapper and the Markdown export, so history does not duplicate
  replies or turn into `work-run` bullets.
- **Tests 28/28**; verified in the browser after a two-bot parallel turn.

## 0.14.0 — 2026-11-29

The panel used to lock the composer for the whole turn: a fresh bot spawn waits
for `act.result`, so sending was disabled until the bot answered. That made
parallel collaboration impossible and made the live strip feel like a progress
dialog.

- **Detached delivery.** The panel posts `detached: true`; the route returns as
  soon as the target is resolved, and `sendToBot` finishes in the background
  under the 5-minute turn budget (never the HTTP request signal, which aborts
  when the response closes). The composer unlocks immediately.
- **Parallel bots.** A second send while one bot is running now dispatches to
  another child session; `/work` returns both, the live strip renders both rows
  and the member cards pulse independently. The same bot is protected by the
  existing unique activation-name retry.
- **Single-flight room materialization.** Concurrent sends share one
  `sessionController.create` promise per room instead of racing to create two
  root sessions.
- **Late failures are visible.** A detached delivery that fails after the HTTP
  200 emits `send-failed` (bot + error), rendered as a red system row; it also
  clears the typing indicator instead of leaving it for 5 minutes.
- **Routing row from 0.13.0** still applies; its target is returned with the
  detached response so the pending indicator names the chosen bot.
- **Tests 28/28**; browser verification covers two bots answering concurrently.

## 0.13.0 — 2026-11-29

The wait before a bot starts was still a black box: auto-routing is a model call
and can take seconds. This release makes routing a visible stage and rounds out
the input/segmented/empty-state surfaces.

- **Live routing row.** A `/send` without an explicit bot now creates a
  `__route__` work entry before the router runs. Its single step moves from
  “分析消息与成员能力” to `已选择 <label>（<confidence>%）` (or
  `回退给 <label>` when the router fell back); errors/cancellation show a red
  dashed row. The route row is excluded from the “N 位成员” count, so the card
  reads 路由 → bot instead of pretending the router is a teammate.
- **Routing tests.** `routeLabel` is exported and covered for confidence,
  fallback, unknown bots and an empty decision (no misleading `0%`).
- **Input polish.** Search, single-line inputs and the template editor get a
  soft tinted gradient, an inset shadow and a 3px focus glow; the search icon
  warms to the accent when focused.
- **Segmented tabs.** The active 动态 / 任务板 pill gets a tinted gradient and
  accent shadow; inactive tabs warm on hover; press scales slightly.
- **Empty state motion.** The spark orb floats and emits a slow ring, so an
  empty room reads as inviting rather than broken. Reduced-motion turns both
  off.
- **Tests 28/28.**

## 0.12.0 — 2026-11-29

Live, in-turn visibility plus the visual pass the panel was missing: richer
controls, motion and depth instead of flat text buttons.

- **Live work pipeline.** The server maps each room bot to its child session and
  reads DSH's session events (`turn/start`, `tool/call`, `tool/result`,
  `assistant/message`, `turn/end`, `agent/turn-stopping`) into a memory-only work
  state. Tool calls become short Chinese rows (`执行命令：…`, `写入文件：…`,
  `搜索网页：…`) with `now / done / failed`; the state expires 12 s after the turn
  and is never written to `events.jsonl`. A shell result is marked `failed` when
  its body carries `[exit code: N]` with a non-zero N, not only when the tool
  result itself says `isError`.
- **`GET /api/teamkit/work?room=`** returns the live snapshot (bot, stage, elapsed,
  last four steps, reply size). The panel polls it every 1.5 s only while a
  delivery is pending or a finished strip is still on screen.
- **Live strip in the conversation.** Bot avatar, stage (思考 / 工具 / 回复),
  elapsed seconds, an indeterminate progress bar and the step list with
  ✓ / ● / ✕ marks; the working member card pulses, and the strip auto-follows the
  bottom only when the reader is already there. The strip is `flex: none` — a
  flex child with `overflow: hidden` would otherwise collapse to its header.
- **Secret redaction before display.** Tool arguments are flattened and bounded,
  and `sk-…`, `ck_…`, `ghp_…`, `Bearer …`, `--password/--token/--api-key` and
  `*_TOKEN=…` forms become `[redacted]` server-side; malformed JSON still yields a
  safe row.
- **Visual pass.** Buttons gain gradient fills, an inset highlight, hover sheen,
  1 px lift and press scale; icon buttons get the same treatment; the send button
  gets a radial highlight and a pulsing ring while sending; room, member,
  template, bot and task cards lift/warm their borders on hover; room switches,
  the live strip, mention picker, reply strip and toasts animate in; the hero
  glow drifts. Motion is fully disabled under `prefers-reduced-motion`. The live
  strip announces only stage/step changes through a visually hidden polite
  region, so the 1.5 s timer never repeats itself to a screen reader.
- **Tests 28/28**, adding tool-name mapping, malformed arguments and redaction
  coverage. Real browser: `sleep 6 + echo` produced `执行命令…` at ~3 s, `✓` at
  ~11 s, turn ended ~13 s; a two-call turn showed two `✓` rows while the turn was
  still composing its final reply; a failing `ls /definitely-missing-…` rendered
  a red `✕` while the bot was still composing; card height 108 px, fully inside
  the conversation.

## 0.11.0 — 2026-11-29

Composer and transcript gain the two interaction patterns peer chat products lead
with: addressing a teammate inline, and replying to a specific message.

- **`@` mention picker.** Typing `@` at a word boundary opens the room roster
  above the composer; type to filter by Chinese label or slug, ↑/↓ to move,
  Enter/Tab to pick, Esc to dismiss. Pick inserts `@label` and sets the send
  target, so a mention is addressed directly instead of going through the router.
  Manually typed `@label` / `@slug` is also detected on send (longest label wins,
  so `SEO 策略` beats `SEO`); labels containing spaces work.
- **Reply / quote.** Hovering a user or bot message offers 回复; the composer shows
  a reply strip (author + one-line quote), Esc cancels it, and the sent message
  carries the quote in the event log. The bot receives
  `【引用 <author>】` before the new turn, the transcript bubble shows the quote,
  and Markdown export keeps it. Quotes are bounded to 1,000 characters.
- **Date separators** in the transcript (今天 / 昨天 / YYYY-MM-DD), so long
  histories read like a chat rather than a flat list.
- **Tests 27/27** (quoted prompt, quote bound, export quote), with server-side
  normalization so a malformed quote cannot enter a prompt.

## 0.10.0 — 2026-11-29

The bot roster itself is now researched, not just the UI numbers:

- **Peer team library inspected.** OpenMausBot's public catalog has 72 entries
  that expand to 121 bots (54 single bots, 10 departments, 8 curated teams of
  2–8 members). Its curated teams explicitly name Tech Lead, Backend, Frontend,
  QA, SEO Strategist, Keyword Researcher, Technical SEO Auditor, Growth /
  Creative / Distribution leads, Competitive Researcher, Strategy Analyst,
  Sales Operations, Follow-up Writer, Producer, Clip Editor and Motion/Brand
  Finisher. MetaGPT (product manager, architect, project manager, engineer) and
  ChatDev (CEO, CTO, programmer, reviewer, tester, designer) were used as a
  second role checklist.
- **Roster 120 → 135, 10 → 11 categories.** Added engineering `architect` and
  `tech-lead`; added the **市场与增长** category with `growth-lead`,
  `seo-strategist`, `keyword-research`, `technical-seo`, `distribution`,
  `paid-ads`, `lifecycle`, `community`, `sales-ops`, `outbound`, `publisher`
  and `conversion`; added `video-editor`. Renamed overlapping roles to
  `产品增长`, `搜索内容编辑`, `客户关系`, `商务合作`.
- **Every persona now has a hard boundary.** The old one-liners averaged 26
  characters; every entry now states the job and what it must not do (“never
  invent volumes”, “verify before claiming completion”, “human approval for
  destructive actions”, “do not auto-send”). New average is ~50 characters,
  still under the router's 200-character full-line budget.
- **Seven starters**: the existing ops/research/content plus an engineering
  squad, growth/SEO desk, competitor watch and video-repurposing team, so the
  researched roles are usable without hand-building a template.
- **Tests remain 26/26** and now assert 135 unique bots, 11 categories, ≥12
  roles per category, the presence of the peer-derived roles, and that every
  persona carries a boundary. README records the full roster provenance.

## 0.9.0 — 2026-11-29

Every self-chosen parameter is now compared against the peer implementation and
public design systems, and the values that could not be defended were changed:

- **Long messages are no longer cut to a preview.** The event log stored only the
  first 1,500 characters of a sent message, so transcript and Markdown export lost
  the rest of a long paste. The full message is stored now, bounded at 20,000
  characters (OpenMausBot `BOT_API_MAX_MESSAGE_CHARS`); the composer, HTTP route and
  tool all enforce the same limit, and replies may use the full bound too.
- **Page size 80/60 → 50/50.** The peer transcript default is 50 with a 200 hard cap
  (`DEFAULT_PAGE=50`, `MESSAGE_PAGE_MAX=200`); our event clamp already matched 200.
- **Room ceiling 120 → 200, warning 16 → 20.** 200 is the peer bot-library and
  catalog ceiling; 20 is the peer roster's full-line cut-off (`ROSTER_FULL_MAX`).
  Above 20 the router prompt still lists every name, but only the first 20 carry a
  persona (200 chars, matching `ROSTER_ABOUT_MAX`), so large rooms stay routable.
- **Spawn timeout 2 min → 5 min** (peer `DEFAULT_ROOM_TURN_TIMEOUT_MINUTES=5`), and
  the typing row/pending state follows the same 5-minute bound instead of 90 s.
- **Poll 8 s → 5 s** (peer live panels poll at 2–15 s; 5 s is the common cadence;
  hidden tabs still skip polls).
- **Toast 3.2 s → 5 s** (peer notices stay 5–6 s).
- **Context rail 304 → 320 px**, hidden below **800 px** rather than 980 px: 320 px
  rail + 440 px chat is the peer's side-panel geometry; 768 px is Tailwind's `md`
  stack point.
- **Router prompt:** long messages keep both ends (4,000 + 4,000 chars), and every
  room member is still nameable up to the 200-bot ceiling.
- **Room instructions now actually reach the bots.** They were stored, shown and
  exported but never put in a spawn or resume prompt, so editing them changed only
  the panel and a bot kept answering from stale context (the “演练” reply came from
  exactly this gap). Every turn now sends `【房间说明 · 每轮生效，优先于历史对话】`
  before the message, so an edit applies to the very next turn without resetting a
  child session. The edit route also applies the same credential/operator-address
  ban as templates, so it cannot become the way around that rule.
- **Task dependency chips** are no longer silently capped at 10; the row scrolls.
- Instructions are capped at 4,000 chars at import too (`ABOUT_ME_MAX`), not only
  when edited later.
- **Parameter provenance table** added to the README with the exact peer constants;
  tests **26/26** (room ceiling, instruction cap, long-message head+tail, persona
  cut-off, message bound, instruction delivery).

## 0.8.0 — 2026-11-29

Chinese bot names everywhere, and the room-size cap is no longer arbitrary:

- **Each bot carries a Chinese `label`.** Templates accept an optional
  `label:` per bot (≤24 chars), the store persists it, and every human-facing
  surface resolves slug → label: roster cards, room list, message authors,
  routing chips, target picker, task owner, preview, and Markdown export.
  Slugs remain the internal native-catalog name (`backend`, `sre`, …) because
  DSH's 32-character agent grammar is ASCII; no English is shown in the panel.
- **The 12-bot cap was my own limit and is gone.** The picker now allows up to
  the catalog ceiling (120). Above 16 the counter warns that routing-prompt
  cost grows; the hint recommends 3–8. Nothing about 12 came from Grok Bot.
- **Existing rooms migrated.** `ops`, `research` and `workbench` bots received
  labels (值班协调/取证员/分析师/写作者/后端工程师/可用性工程师/研究员/代码评审)
  by an atomic edit of `rooms.json` that preserved child bindings; a backup
  `rooms.json.bak-labels-<ts>` was kept.
- Catalog templates now emit `label:` and starter templates carry Chinese
  labels, so newly created rooms are Chinese from the first render.
- **Tests 22/22**: label parse/persist, export headings/route lines in Chinese.

## 0.7.1 — 2026-11-29

Live-check fix for routing on thinking models:

- **Router no longer spends its whole answer budget on reasoning.** The route
  call used `maxTokens: 200`, and a thinking model consumed all of it before
  emitting JSON (`finish.kind = max-tokens`, raw empty), so every message
  silently fell back to the lead. Routing now sends
  `reasoningEffort: 'off'` with a 600-token ceiling: the classifier answers
  immediately and the fallback chip only appears for a real parse failure.

## 0.7.0 — 2026-11-29

The bot roster becomes a catalog, and the import drawer stops looking empty:

- **120 built-in bots across 10 categories** (`lib/catalog.js`): engineering,
  ops/infra, data/ML, research, content, design, product, security, business
  operations and personal productivity. Each entry has a slug, a Chinese label
  and a one-line persona; names are validated against the native 32-character
  catalog grammar and unique across the catalog.
- **Bot library in the import drawer.** A tabbed drawer offers 团队模板 and
  Bot 库 · 120. The library has full-text search, category chips, multi-select
  (up to 12 bots per room) and shows selection order; the first bot becomes the
  lead. A room-name field and 生成模板 turn the selection into the normal
  Markdown+YAML template, which is previewed and installed through the existing
  validated path — no second creation code path.
- **No more blank editor.** Opening 导入模板 pre-fills the first starter (and a
  timestamped room name for the library) so the drawer always shows real
  content; the selected starter card is highlighted.
- **`GET /api/teamkit/catalog`** and the `teamkit` tool's `catalog` action expose
  the roster to the panel and to agents.
- **Tests 22/22**: roster size/category balance, unique valid names, and
  selection → template → `parseTemplate` round-trip.

## 0.6.0 — 2026-11-29

History, export and the small facts that make a panel feel finished:

- **Load earlier.** `GET /api/teamkit/events` accepts `before` (an index cursor
  returned as `start`) and `offset` (events counted back from the newest
  record), returning `total` / `hasMore`. The cursor version is used by the
  panel so appends between polls cannot shift a page and open a gap; a room
  switch is guarded so a slow history response cannot land in the next room.
  The transcript shows 加载更早的消息 while history remains, and prepending
  restores the scroll position so the message being read does not jump.
- **Markdown export.** `GET /api/teamkit/export?room=` renders the room log as
  a Markdown attachment (metadata, room instructions, quoted messages, italic
  route decisions, one bullet per system event). It reads the rotated `.1`
  generation first, then the live file, so the export survives rotation. The
  room header and the command palette both trigger it; the filename is
  `teamkit-<room>-<date>.md`.
- **Incremental polling.** The 8 s poll used to replace the transcript, which
  discarded loaded history and inflated the unread count on every page. It now
  merges by event identity, keeps chronological order, and counts unread only
  from rows newer than the previous tail.
- **Version and session facts.** `/api/teamkit/status` reports the plugin
  version, the footer shows it, and the context rail's session id has a copy
  button with the same clipboard path as message copy.
- **The context rail now fits a normal window.** It used to disappear below a
  1180px container, which is exactly what a 1320px window leaves after the app
  sidebar — so session facts and task progress were unreachable on common
  laptops. The breakpoint is 980px; at 1040px the rail is present and the chat
  keeps ~720px.
- **Density.** A header toggle switches cozy/compact spacing (hero, bubbles,
  member rows, cards, composer, kanban); the choice persists in localStorage.
- **First-load skeleton.** Before rooms arrive the panel renders the rail/work
  geometry as shimmering placeholders (animation disabled for reduced motion)
  instead of an empty frame.
- **Tests 21/21**: backward paging (offset clamp, equal timestamps, hasMore),
  full-log read, transcript quoting/route/system formatting, export filename
  sanitisation.

## 0.5.1 — 2026-11-29

Live-review fixes after the 0.5.0 deployment:

- **Command palette was a sibling of its mask**, not a child, so it landed at
  the bottom of the panel in normal flow. It now renders inside the mask,
  centred, with clicks inside the dialog no longer dismissing it.
- **Task detail showed 状态 twice** (a stray label above the key/value row).
- **Blocked tasks no longer offer actions that must fail**: 认领 is disabled
  with a reason when dependencies are open, and 完成 is not shown until the
  task can actually be claimed. The card and the sheet share the rule.

## 0.5.0 — 2026-11-29

Tasks, rooms and navigation get the same product treatment:

- **Task composer with dependencies.** The board's create row expands into a
  form: subject, description, and a chip picker for `blockedBy` (native
  dependency graph). `POST /api/teamkit/task` and the tool now accept
  `blockedBy`.
- **Task detail sheet.** Clicking a task opens a right-hand sheet with the full
  description, id, revision, owner, dependencies and readiness. Actions are
  status-aware (认领 / 完成 / 释放 / 重开) and reuse compare-and-set revisions.
- **Per-status actions on the card.** Pending cards offer 认领 and 完成 (complete
  auto-claims first), in-progress cards offer 完成 and 释放, completed cards
  重开. Nested controls are real buttons; the card itself is not a button role.
- **Board filters.** 全部 / 未完成 / 已完成 plus a task search over subject,
  description and id; the 任务板 tab shows the open-task count.
- **Toasts.** Creation, imports, room edits and task transitions confirm
  inline; a stale revision refreshes the board and reports it instead of
  failing silently.
- **Template gallery.** Three starters (运维值班 / 研究分析 / 内容编辑) fill the
  editor in one click.
- **Live template preview.** `POST /api/teamkit/preview` parses without saving
  and returns name, lead, members, routine/playbook counts or the validation
  error.
- **Room instructions editing.** The pencil in the room header edits the
  instructions through `POST /api/teamkit/room` (`store.updateRoom`), keeping
  bots, child bindings and the session intact.
- **Command palette.** `Ctrl/Cmd+K` opens a filterable command list: switch
  room, open feed/board, create task, import, edit instructions, refresh;
  arrow keys + Enter, Escape to close.
- **Tests 19/19** (added `updateRoom` binding-preserving round-trip).

## 0.4.0 — 2026-11-29

Conversation and composer become a product surface, not a log view. Patterns
were taken from assistant-ui's Thread (message action bars, scroll-to-bottom,
welcome suggestions, load-earlier behaviour), AutoGen Studio's playground
(run controls, live state) and common chat-product conventions.

- **Markdown replies.** Bot messages render a safe subset — fenced code with a
  language label and copy button, inline code, bold/italic, headings, ordered
  and unordered lists, links limited to `http(s)`. Rendering is React nodes;
  no HTML string ever reaches the DOM.
- **Message actions.** Hovering a message shows 复制; user messages also offer
  重发. Copy reports 已复制 / 复制失败 instead of failing silently.
- **Conversation search.** A live filter with match count and highlight,
  `Esc` clears it, and an explicit "no match" state.
- **Relative time.** 刚刚 / n 分钟前 / n 小时前 / 昨天 hh:mm, updated every
  minute; the exact timestamp is the tooltip.
- **Jump to latest.** Scrolling up shows a pill with the number of new
  messages; clicking it pins the transcript and refocuses the composer.
- **Typing indicator.** A queued or in-flight turn shows “{bot} 正在处理…”
  with animated dots until its reply arrives (90 s safety stop).
- **Target picker.** The native `<select>` became an avatar listbox with
  自动路由 / members / lead badge, `aria-haspopup`/`aria-selected`, Escape and
  outside-click handling.
- **Drafts per room.** The composer restores a draft when you switch rooms and
  clears it on send (localStorage, private-mode safe).
- **Composer ergonomics.** Ctrl/Cmd+Enter sends too, `Enter` still sends,
  Shift+Enter breaks the line, `/` focuses the composer from anywhere, a
  char counter appears past 800 and the send button blocks past 4000.
- **A11y.** A polite live region announces the newest bot reply.

## 0.3.2 — 2026-11-29

Two review fixes from the live panel:

- **The sidebar row no longer carries an icon.** That row renders in the shell's
  menu, outside `.tk-root`, so the panel stylesheet (including `.tk-icon`'s
  16px size) is not mounted there — the bare SVG had no intrinsic size and
  filled the menu at 264px. The row is now text-only (`团队房间` + the
  `Agent Teams` hint), 32px high, with inline token styles and `role="menuitem"`,
  matching the shell's own rows.
- **Card outlines are real borders now.** Card surfaces relied on the elevation
  token's `0 0 0 .5px` ring. At 100% zoom a half-pixel ring on a 16–28px corner
  arc anti-aliases down to nothing, so the outline looked broken/not wrapped.
  Every surface (`member`, selected `room`, context `card`, `import`, composer,
  `task`) now draws `1px solid var(--dsw-alias-border-l4)`; the ring still adds
  depth. Corners are continuous at 1x in both themes while staying a hairline.

## 0.3.1 — 2026-11-29

Proportions, and the backend contract details behind them:

- **Right context rail.** A wide panel no longer leaves an empty band beside a
  capped 860px conversation. The feed is now `minmax(0,1fr) 304px`: chat and
  composer fill the main column, and a rail carries room facts (lead, members,
  session id, deliveries), task progress (stacked bar, per-status counts, up to
  three open tasks, jump to the board) and the last four events. The rail is
  hidden below a 1180px container and the chat takes the full width.
- **Full-width headers and board.** The room header, member row, alert, import
  panel and the three-column kanban lost their 980px caps, so no right-side gap
  remains on wide screens. Horizontal padding is owned by one `24px` (16px under
  760px) so the alert/import panels no longer hang outside the column.
- **Tool cancellation.** `teamkit` now takes `execute(args, exec)` and forwards
  `exec.signal` into routing, spawn/resume and board writes, matching the tool
  contract ("async work must observe or forward `exec.signal`"). Delivery still
  combines it with `sendTimeoutMs` via `AbortSignal.any`.
- **Request cancellation.** `POST /send`, `/task`, `/task/update` and the
  loopback webhook pass `request.signal`, so a dropped panel request aborts the
  model call or spawn instead of leaving a detached turn.
- **Bounded event feed.** Reads take the last 512 KiB and start on a record
  boundary; appends rotate `events.jsonl` to `events.jsonl.1` at 5 MiB. A room
  can run for months without the panel parsing the whole file.
- **Store durability.** `rooms.json` is written through a temp file with
  `fsync` before rename. An unparsable file never becomes an empty in-memory
  state (the last good copy stays authoritative and the next write repairs the
  file); a file that is already corrupt at startup is moved to
  `rooms.json.corrupt-<ts>` for manual recovery instead of being overwritten.
- **`agentPreset` config** (default `standard`) is honored when a room session is
  created and documented in `cordis.patch.yml`; empty uses the host default.
- **Honest task deletion.** `changeTask` no longer hints at a `confirm=true`
  path the tool never had; task deletion is not exposed by teamkit. `op` is
  validated against the four supported transitions only.
- **Tests 18/18**: bounded tail read (window starts mid-line, newest record kept,
  order preserved), one-generation rotation, and the two store-corruption cases.

## 0.3.0 — 2026-11-29

The panel becomes a conversation, and the board becomes a kanban:

- **Hero header** with a soft accent wash, eyebrow label, title, room/member
  counts and an overlapping avatar stack; room cards get gradient avatars,
  a selected accent bar and elevation.
- **Member cards** replace pills: avatar, name, lead/成员 role, accent ring when
  picked as the send target.
- **Conversation** instead of a log: user bubbles right (`--dsw-specific-bubble`),
  bot bubbles left with avatar and name, route decisions as centered chips
  (confidence or fallback), system rows muted. New events animate in; the view
  sticks to the bottom only when already near it. Legacy `spawn`/text-less events
  are skipped rather than rendered as empty bubbles.
- **Event schema (breaking, documented)**: `send` now carries `message`, and the
  finished turn emits `reply` with `text`; `spawn` is no longer emitted. This is
  what lets the transcript survive reloads. Events stay local in
  `<dataDir>/events.jsonl`.
- **Resumed turns answer too**: a queued message wakes the child session, whose
  `assistant/message` events are watched and whose final text is emitted as a
  `reply` when the child's turn stops (`session/event` → `agent/turn-stopping`,
  text read from `event.data.message`). Previously a resume showed “delivered”
  with the answer stranded in the root session.
- **Kanban task board**: 待认领 / 进行中 / 已完成 columns that stretch to the board
  height, with counts, dashed empty slots, hover elevation, claim+complete/reopen
  unchanged; “waiting for dependencies” now only appears on a pending task.
- **Floating composer**: `--dsw-radius-panel` card, prominent elevation, accent
  ring on focus, circular send button, pill target selector, Enter/IME handling.
- **Empty states** get a gradient orb; narrow containers stack the rail and
  collapse the kanban to one column.

## 0.2.0 — 2026-11-29

Panel redesign against the DSH design system, plus the native task board:

- **Theme tokens only.** All colors, radii, borders, shadows and fonts now come from
  `--dsw-alias-*` / `--dsw-radius-*` / `--dsw-elevation-*` / `--dsw-font-family`. Light
  and dark follow the app (`body[data-ds-dark-theme]`) with no local palette, no theme
  selectors and no hardcoded hex. Hairline borders are 0.5px; raised surfaces use
  elevation shadows; hover sits under `(hover: hover)`; reduced motion disables
  transitions and the spinner.
- **Three-region layout.** Room rail (avatar, member count, lead) · workspace (title,
  roster chips that pick the send target, inline-confirm delete, 动态 / 任务板 tabs) ·
  seam footer. `window.confirm` is gone.
- **Delivery feed** from `GET /api/teamkit/events`: imports, routing decisions with
  confidence or fallback reason, spawns, queued deliveries, resume failures, routines
  and task changes, with outcome badges; spawn replies render under their row. Polls
  every 8s while visible and only auto-scrolls when already near the bottom.
- **Composer** with auto-growing textarea, Enter/Shift+Enter (IME composition safe),
  target select, sending state with spinner, and inline error banner.
- **Task board** (`GET /api/teamkit/tasks`, `POST /api/teamkit/task`,
  `POST /api/teamkit/task/update`): create, claim+complete, reopen, with revision
  shown; pending → claim → complete uses compare-and-set revisions. Task delete stays
  tool-only behind confirm.
- **Tool** gains `task-create` and `task-update`; `tasks` now shares the board helper.
- **Responsive**: container query at 680px stacks the rail above the workspace and
  collapses the room metadata; empty, loading, error and disabled states all designed.
- **Live-verification fixes**: the native board rejects an empty `description`, so
  `task-create` falls back to the subject instead of pushing that rule onto callers;
  completed tasks no longer show “waiting for dependencies”; task feed rows map status
  codes to readable labels; informational metadata uses the secondary label token
  (the tertiary role measured 3.71:1 in light, secondary 5.8:1).
- **Tests 14/14**: added the feed reader (room filter, chronological order, malformed
  line skip, limit clamp).

## 0.1.1 — 2026-11-29

Live-verification fixes (all found by real-browser + real-model runs on the deployment host):

- Client module died at load: `exports.inject = inject` referenced an undeclared
  identifier. Declared `const inject = ['slots', 'layout']` (same shape as
  dsh-perception). The sidebar row and panel now register.
- Subagent names are permanently unique in the parent's catalog, so a second
  spawn of the same bot threw DUPLICATE_AGENT_NAME. First spawn takes the roster
  name, later spawns take `name-2`, `name-3`... with a bounded retry loop; the
  base is capped at 26 chars so the suffix fits the 32-char name grammar.
- Continuation failed with `Cannot read properties of undefined (reading
  'throwIfAborted')`: `sendMessage` requires `options.signal`. Now passed.
- Child bindings (`childId`, `seq`) persist per bot in rooms.json
  (`store.bindChild`), so queued continuation survives restarts.
- Router never decided: `llm.stream` without a provider/model route returned an
  empty stream, and blind registry discovery picked a stale model (404). The
  router now uses the room root session's live model route first (the same one
  its bots answer with), discovery only as last resort; `finish.reason.kind` and
  failure text are captured. Verified: research→scout 0.98, coordination→chief
  0.98, both `fallback:false`.
- Unknown explicit bot now errors instead of silently falling back to the lead.
- Route decisions and fallback diagnostics (raw answer, finish kind, failure)
  emit to events.jsonl; UI/API sends emit route events too.
- Dark OS scheme variant for the panel.
- Tests 13/13 (added activation-name grammar + durable bindChild round-trip).

Known limitations (deliberate, v0.1.x): queued turns deliver to the child's
inbox and the reply lands in the room root session, not the panel output;
re-importing a room resets bot bindings (next spawn takes a new suffix);
room sessions use the `standard` preset (no silent privilege elevation).

## 0.1.0 — 2026-11-29

First release. A thin kit over DSH native Agent Teams (`ctx.agentTeams`, `ctx.subagents`
provider `spawn`); every bot is an in-process DSH subagent, never a third-party CLI.

- Team template importer (Markdown+YAML subset or JSON) with validation: name grammar,
  unique bots, lead membership, persona required, and refusal of credentials / operator
  addresses (key-like tokens, password assignments, Bearer, private/loopback IPs).
- Room store `<dataDir>/rooms.json`, atomic temp+rename, mtime+size reload so external
  edits are picked up rather than overwritten.
- Room materialization: root session via `sessionController` + `workspaceRegistry`,
  Team mode enabled via `agentTeams.setEnabled`; bots spawned/resumed as named
  in-process subagents (`startActivation` / `sendMessage`).
- Router: model picks one roster name with confidence; below `routeFloor`, unknown name,
  or unparsable answer falls back to the lead.
- Routines: 5-field cron with overlap-skip gate; optional loopback-only webhook.
- Events: NDJSON `events.jsonl` + `teamkit/event` for orchestrator integration without
  code merging.
- Client: rooms/roster panel, template import, send (auto-route or explicit bot), remove
  with confirm, seam status line. Response shapes validated before use.
- Tests 11/11: template parse/reject, YAML subset, router fallbacks, overlap gate, cron
  matcher, store round-trip + external-edit reload.
