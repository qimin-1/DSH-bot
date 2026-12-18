# DSH-Bot（dsh-teamkit）

[English](README.md) · [参与开发](CONTRIBUTING.md) · [架构](ARCHITECTURE.md) · [安全](SECURITY.md)

> 仓库：GitHub `qimin-1/DSH-bot`。包名/插件 id 保持 `dsh-teamkit`，让已有安装、房间数据和 API 路由继续可用；只有产品名是 DSH-Bot。

DSH-Bot 是建立在 **DeepSeek Harness 原生 Agent Teams** 之上的房间式团队界面。默认情况下，每个 Bot 都是一个**进程内 DSH 子智能体**（subagent provider `spawn`）。任何 Bot 都可以改绑**外部 ACP agent**（Hermes Agent、ZCode ACP 桥、Deep Agents，或任何通过 stdio 说 ACP 的命令），或一个没有 ACP 端点的**本地 CLI**；原生默认模式不需要任何第三方 CLI，且绑定是按 Bot 逐个选择加入的。每个 Bot 带有自己的上下文预算、输出上限和推理档位（默认 1,000,000 / 110,000 / medium）。

**当前版本 0.65.0（2026-12-19）**。最近几次发布的主要变化：

- **0.65.0**：缓存命中率仅在提供方实际上报缓存统计时计算，未上报显示 `—` 而非 `0%`；移除手机输入栏星星快捷按钮及「总结进展／建议分工／建任务」弹窗，窄屏工具栏保持单行、发送按钮留在输入卡内；门禁兼容 Android PWA 从主屏恢复时的同源 `cross-site` 请求标记，外站与 `null` Origin 继续拒绝。
- **0.64.0**：真实派工自动同步任务板，以稳定派工标识去重并支持失败原因与重试；协作记录新增按周聚合的时间线；中文多关键词事件搜索覆盖事件类型、成员标签、状态与正文；结构化回调包关联成员、任务、工作单、产物和证据链接；修复周切换状态更新问题。
- **0.63.0**：房间任务板兜底（原生 Agent Teams 关闭时用房间自有任务板，含依赖阻塞、认领/完成/释放/重开与版本冲突校验）；总 Bot 工作单恢复；询问窗口新增取消与结构化回复；审批卡暂态失败可重试；外部 ACP 权限请求进入审批中心并解除阻塞；生产工具型"只读"命令的自动审批加固；产物归属与按工作区根目录的历史隔离；模板重导入保留策略/权限锁/暂停回合；大量界面修复。
- **0.62.0**：产品名统一为 DSH-Bot；入口从「更多」菜单移到左侧主面板列表（独立图标）。
- **0.61.0**：模型静默卡死检测（提醒总 Bot → 宽限后暂停、存断点并自动续跑）；成员用量与产物面板；按工作区归因产物；总 Bot 询问弹窗（多问题/单选/多选/自定义）；全局默认工作区。
- **0.60.0**：总 Bot 的派工/权限改为主题化自定义下拉；全局默认工作区按钮；派单必须有优化后的任务说明并保留原始用户消息；宽屏阅读区；每条回复显示运行时长；折叠栏运行中指示与计时。
- **0.59.0**：总 Bot 可沿用既有独立 Bot/团队派工；调度提示词按业务大类归并项目；Bot 默认完全权限（自动/沙箱/完全权限可选）；派工中断可续；总 Bot 输入框只保留「智能派工 / 仅对话」。
- **0.58.0**：适配 DSH 0.3.0-rc.2（`engines.dsh >=0.3.0-rc.2 <0.4.0`）；成员头像注册表与 SVG 伙伴形象；Bot 子会话权限预设；总 Bot 简报（脱敏、隔离模型调用）。
- **0.52–0.53**：重做会话/侧栏 UI（明暗主题、手机/窄屏布局、活动抽屉）；可选并行会审、成员状态与主 Bot 汇总；中断恢复、日志分页、草稿/附件/引用跨房间修复、定时任务去重。

**流式实时反馈（0.49.2）、协商 effort（0.49.3）、路由恢复（0.49.4）、循环/溢出加固（0.49.5）、房间中间行（0.50.0）、Muse 风格 token 流式输出（0.50.1）、审批卡（0.51.1），以及现在会读取实际记录条目的恢复投递看门狗（0.51.3）。** 工作中的 Bot 的当前步骤会在模型输出时填入实时聊天气泡，第一段稳定文本立即发布到房间（限流、限长、去重），新一轮只结算一次而不是两次。提供方拒绝会被解析成允许的推理档位并按 provider/model 缓存，死掉的回合会按最近的可接受档位重试一次（向上或向下，平局取较低档）。子会话记录创建时的档位，因此过期的子会话会被替换而不是恢复不兼容的路由；代码里没有模型家族表。路由器用实时提供方目录校验房间根模型（按提供方缓存）：退休的别名回退到操作者的全局默认，而不是让每次分类都失败；路由器超时会回退给 lead 而不是让发送失败。重复同一请求和结果的链会发出 `chain-stagnant` 并停止；上下文窗口溢出会被分类（排除限流、额度、输出上限和字节级 413），Bot 的窗口收窄并重试一次。以前以不透明错误出现的上下文溢出现在带有原因。凭据按片段脱敏，因此 PEM key、JWT 或云访问密钥不再可能原样落盘；引用、转述和笔记文本会被围栏，防止打开或关闭提示词标题。总控简报会把没有回复就停住的回合报告为 `paused_turn`/`waiting` 而不是 idle，按最近时间决定暂停是否有效，并且只在暂停的那个 Bot 回答了才清除暂停。推理和回答的 delta 现在保留行结构并使用更长的有界窗口（`thought` 1,200 字符、`preview` 1,500 字符），带 `thoughtChars` 和单调递增的 `rev`。面板的 `LiveText` 从有界尾部重建流，并用光标逐字揭示，所以思考云会连续滚动而不是每次轮询只变一次；实时回答在原位增长而不是被截到 160 字符。成员运行中每 300 ms 轮询实时工作、忙碌时每 1.5 s 轮询对话记录，实时行结束时立即拉取对话记录，已完成的回复不再等 5 s 空闲轮询。

**阻塞性提问、无声笔记与取消（0.49.0）。** 处理总控工作单的主 Bot 在卡在只有全局总控才能做的决定时，可以调用 `teamkit ask`。工作单进入 `waiting_input`，总控被唯一的问题唤醒，`supervisor answer` 用同一 work id 和新的主 Bot 回合恢复；回复不会静默关闭未决问题。`supervisor cancel` 停止打开的工作单，仍在排队的跳过，并忽略迟到回复。`supervisor note` 在某个 Bot（房间主 Bot 或独立 Bot）的下一条提示词里留下单向笔记（`[SILENT NOTES — one-way context, do not reply]`）：它不启动回合，只在提示词被接受后消费。工作摘要暴露 `awaitingAnswer` 和未决问题；审计事件进入总控对话记录。

**总控创建的独立 Bot（0.48.0）。** 总 Bot 可以用 `supervisor bot-create` 创建独立 Bot，用 label + persona 或已知目录角色，可选模型/预算。结果和面板路径创建的独立 Bot 记录一样：恰好一个 Bot、没有 Chief、没有房间控件、自己的会话和压缩记忆。该动作使用模板校验器，拒绝 `chief` slug、已有名字和 100 Bot 上限，并写入 `supervisor-bot-create` 审计事件；`supervisor rooms` 也返回 `standaloneBots`，让 Atlas 看到自己创建了什么。仍然没有总控删除动作。

**独立 Bot（0.47.0）。** 左侧栏现在有独立 Bot 分区。`+` 创建一个没有房间的 Bot：选角色或写 persona、给显示名，然后以一对一聊天打开。不注入 Chief，聊天隐藏任务/团队标签、房间设置、房间概览、全局发送和目标选择器。记录以 `standalone` 存在既有 store 中，因此会话、模型、压缩记忆、事件流和取消复用同一套机制；`/api/teamkit/standalone` 是操作员接口，房间列表从不显示它。独立 Bot 不能用 teamkit 工具、加成员或成为房间 lead。可以在其成员面板编辑，并用 `删除独立 Bot` 删除；房间和独立 Bot 永远不会因名称冲突互相转换。

**总控创建房间（0.46.0）。** 总 Bot 现在可以从对话里创建普通房间并加成员，而不只是读取和派发。`room-create` 接收房间名加上可选 title/goal/instructions 和最多十个成员；不指定成员时房间以固定 Chief 开始。`member-add` 往现有普通房间加最多十个目录或自定义成员。两个动作都复用模板校验器（名字语法、成员/persona/模型限制、无凭据），拒绝保留房间和已有名字，并写审计事件到总控对话记录。房间栏无需手动刷新即可接上事件。没有总控删除或移除动作：那些仍只属于操作者，且总控工具只被授权针对 Atlas 的实时子会话。

**本地 CLI Bot（0.45.0）。** Bot 的运行模式现在有三个值：`原生子 agent`、`第三方 ACP`、`本地 CLI`。CLI 绑定保存预设、`argv` 命令、参数、可选绝对工作目录和环境变量**名字**；回合提示词只通过 stdin 写入，绝不插值进命令行。每回合都是新进程：stdout 经 ANSI/控制序列清理后作为回复，200,000 字符上限，提示词 400,000 字符上限，取消/超时杀死进程组。Bot 的压缩记忆每回合重新注入，所以无状态 CLI 仍有连续性。`扫描本机候选` 现在和 ACP 预设一起列出五个已知 CLI 一次性配方（Claude Code、Codex、Gemini、Qwen、Goose）；ACP 行保存前仍要握手，CLI 行直接保存并由第一条真实消息检验。任何其他一次性读 stdin 写 stdout 的可执行文件都可以通过 `高级：手动绑定` 绑定。原生仍是默认，模板或 `member-add` 都不能选择可执行文件，wrapper 脚本会显示但不能绑定。

**一个全局模型加每 Bot 覆盖（0.44.0）。** 房间设置现在包含存在服务端 preferences 文件里的全局模型对。没有自己 provider/model 的 Bot 按以下顺序解析模型：显式 Bot 路由 → 全局默认 → 房间根路由。新房间和新成员因此从全局模型开始，并持续跟随直到被单独固定。改全局路由只重置继承来的原生子会话，下一回合用新模型；固定的 Bot 不受影响。固定的模型在刷新、重进和服务重启后仍存在，因为它保存在 `rooms.json`；修改它只重建该 Bot 的子会话。总 Bot 现在可以通过同一成员面板设置自己的模型和运行预算，但身份、persona、ACP 模式和房间策略保持不可变。模型选择器在刷新后显示生效的全局路由，而不是空白/像默认值的值。

**持久总控工作单（0.43.0）。** Atlas 发给房间主 Bot 的消息现在创建持久工作单，带目标、期望产物和验收证据。既有房间队列驱动 `queued → running → reported → verified → delivered`；`append` 往同一 id 追加新要求，不引入并行写者；重启把进行中的工作标为 `interrupted`（结果未知）而不是重放。失败、中断以及已验证但未投递的工作单保持打开。`deliver` 恰好一次把结果写入总控对话记录；写笔记不算投递。总控笔记也带来源、首次/最近确认和替代链接，所以陈旧结论留在历史里但离开活跃召回。既有概览展示这些真实工作单状态，不加浮层也不加第二套任务运行时。

**证据驱动的全局监督（0.42.0）。** 总 Bot 现在用只读 `supervisor brief` 开始跨房间状态工作：一次新鲜快照包含运行中和排队的工作、任务阻塞与归属、最近回复/失败、未决总控回执，以及每个注意力信号背后的时间戳。它的完成门禁区分已派发、已报告和已验证的工作，检查每个请求点，并报告阻塞或不可读证据，而不是平滑成"完成"。规范总控提示词现在会替换旧的已安装 persona，只退役旧的子会话前缀；隔离滚动记忆和持久笔记保留。

**触摸密度（0.27.0）。** 宽平板报告桌面尺寸视口，所以纯宽度断点从未触发。Bot 现在检测触摸能力（`any-pointer: coarse` 或触点 ≤1600px）并切换到真正的紧凑密度：47px 顶栏、32px 房间标签、24px 操作按钮、40px 成员胶囊、106px 带单行 32px 输入框的输入区、195px 上下文卡片。730px 以下房间变成全屏 sheet 带返回按钮；600px 以下用两行顶栏、横向滚动房间条、仅头像成员芯片和 19–28px 触摸控件，让输入区保持可达且页面不横向滚动。上下文压缩遵循 ZCode 的 reserve 阈值；见下方「Per-bot run budget」和 [`docs/design-references.md`](./docs/design-references.md)。

**单 Bot、群聊与回复策略（0.30.0）。** 创建抽屉现在有三种一等模式：**单 Bot**（恰好一个目录或自定义 Bot 的一对一房间，不强制 Chief）、**群聊**（两个或更多成员，可选 Chief）、**自定义**（名字 + persona）。每个房间存储未提及消息的回复策略——`auto`（路由器选一个）、`lead`（总是 lead）、`mentions`（只响应显式 @）、`everyone`——以及 0–6 的中继深度。显式 `@name`、`@everyone` 和 `@all` 总是覆盖策略。Bot 可以通过在回复里提到队友来交接回合；房间串行化这些回合，排除发送者和已经说过话的人，并在深度/回合上限停止，所以两个 Bot 不能无限乒乓。拥挤的房间头按钮合并为一个**设置** sheet（房间信息、策略、成员、记录、剧本、导出、密度、复制和删除）。提示词来源记录在 [`docs/PROMPT-PROVENANCE.md`](./docs/PROMPT-PROVENANCE.md)：135 个提示词全部原创，参考公开角色目录与 Grok Bot/OpenMausBot 房间模型，不是抓取或机器翻译。见 [`PRODUCT-0.30.md`](./PRODUCT-0.30.md)。

**ACP 扫描、Bot 交办与左侧栏（0.31.1）。** ACP 扫描结果不再被 flex 压缩成一条缝；列表 `flex:none` 带自己的触摸滚动并展示每个发现的 agent，成员面板底部在手机上把 profile 操作留在可滚动行、Cancel/Save 固定在独立行。Bot 在自己的回合里发消息给另一个 Bot 不再死锁房间：宿主返回 `{ok:true, deferred:true}`，排队消息并在调用者回合结束后启动队友，同时解析存储名和显示标签。延迟回执是纯字符串目标列表，await 的结果走 JSON 往返，所以 DSH 的无损 JSON 工具边界永远看不到 undefined `text`；两个方向都验证过（`scout → chief` 回复 `B2B-FINAL-0311`）。运行中的回合在头部（`N 位在跑`）、成员行和成员栏显示。从 0.41.4 起，实际目标也作为最新消息下的成员行出现：漫画式思考云在名字旁滚动真实推理，真实工具调用把云换成动画工作台，每个目标一个 SVG 纸飞机只在成员的第一个思考/回复到达时飞入目标头像。（0.31–0.41.2 还在那里画独立工作卡片，0.41.3 移除。）选中的房间不再重复其标题和 `主 Bot · 值班协调 · 智能路由` 头部；房间状态和工具放在左侧上下文栏，顶部固定搜索 + **全库**，更大的粗体卡片文字，34px 成员条，两列可滚动实时活动列表，栏脚有快捷键/版本行。自己消息的反应弹窗向右翻并在栏上方（`z-index:1200`）。每次投递和恢复回合都受硬中止竞态约束，hooks 和 routines 共享房间队列，每个排队链有自己的结果集，引用的 `@mentions` 不能改变路由，房间切换后才完成的发送不会在新房间里重新打开打字状态。见 [`PRODUCT-0.31.md`](./PRODUCT-0.31.md)。

**手机房间抽屉（0.32.0）。** 屏幕上 600px 以下，房间标签不再占据顶栏下整行。品牌行里的紧凑胶囊显示当前房间和房间数；点它打开 300px 左抽屉，带同样的房间行、搜索、头像、lead 标签和活跃点。抽屉默认关闭，选择房间、关闭按钮、遮罩或 `Escape` 都会关闭。390×844 下顶栏从约 80px 降到约 43px，聊天区从 635px 增到 677px 高；桌面保持原顶条和 844×773 聊天区。见 [`PRODUCT-0.32.md`](./PRODUCT-0.32.md)。

**可见工作与 0.33 UI 轮次。** 每个等待、加载、路由、工具、回复和完成状态现在都有状态驱动视觉：启动序列、极光活动带、全局实时运行栏、工作中均衡器、60 分钟活动波形、旋转等待卡、离线重试倒计时、带匹配标记的命令面板聚光、滚动进度跳转胶囊和房间切换模糊升起。`GET /api/teamkit/work` 现在返回队列/活跃元数据和每步耗时，实时轮询在实际运行回合时以 1.2 s 运行。界面在这一轮迭代了 60 次（20 个动态效果加 40 个布局、排版和组件项），并在真实浏览器中验证了浅/深对比度、手机/平板重排和 reduced-motion。见 [`PRODUCT-0.33.md`](./PRODUCT-0.33.md)。

**安静的顶栏、设置拥有的底栏（0.36）。** 头部不再带房间过滤输入框或借来的 "Bot Studio" 字标：它显示当前房间，然后三个图标动作（折叠房间列表、全库搜索、创建房间），接着状态簇和设置，全部左对齐。创建房间是单一入口「创建房间」。底栏去掉了快捷键提示和版本字符串；两者现在都在房间设置的**快捷键与版本**中，手机不再有死底栏。

手机上，全局面板内缩到壳头部下方（`--tk-mobile-top-gap`），让核心侧栏开启按钮在面板内部仍可达。设置 sheet 使用同样内缩并去掉旧的 `88dvh` 上限（过去会切掉最后一节）。手机字号底线把密集的 9–10.5px 微字号提到 11.5px；桌面排版不变。

**左对齐顶栏工作流（0.35.2）。** 桌面和窄屏头部现在从左到右读作品牌 → 状态/搜索/新建 → 房间列表。**动态 / 任务板 / 团队 / 设置**动作行同样左对齐，没有把控件推回右侧的窄屏规则。聊天优先比例不变。

**聊天优先的手机与平板布局（0.35.1）。** 容器宽度到 1080px 时，默认**动态**页完全移除指挥台、成员条和隐藏侧栏控件。新的仅紧凑模式**团队**标签拥有完整 deck、成员和诊断卡，**任务板**保持独立。平板团队卡用全宽两列网格；手机用单列滚动。桌面工作台不变。空闲对话高度在 1024×768 为 355px、390×844 为 512px；手机布局保留对话和可见输入区，没有工作卡固定占屏。见 [`PRODUCT-0.35.md`](./PRODUCT-0.35.md)。

**Bot Studio 结构重设计（0.35.0）。** 这替换了密集的 admin-table 轮廓，而不是再加一层小效果。大型 **Bot Studio 指挥台**显示房间目标、真实活跃成员轨道、当前步骤、队列后继、真实任务完成度和最近 API 延迟。对话是独立圆角画布，诊断移到安静的右侧栏。二十个新/重做动效绑定真实状态；工作时 deck 收缩，实时状态位于头部和成员栏而不是对话记录上的卡片。持久化**专注模式**（按钮、设置、命令面板或 Ctrl+Shift+J）移除诊断和成员噪声。`lib/queue-policy.js` 把新的直接工作排在尚未开始的 relay 回合之前且不打断运行中的回合；`/work` 元数据现在包含 `nextBot`、`queueBots`、聚合步数以及实测心跳/耗时字段。团队协议规则 13 让更新的操作者指令取代过时的 relay 计划。六十次新前端迭代和全部八项功能/后端项映射在 [`PRODUCT-0.35.md`](./PRODUCT-0.35.md)。

**人性化、偏好与另外 40 次迭代（0.34.0）。** 面板现在有用户消息的编辑重发、浏览器语音转文字输入、可选回复通知、收藏/置顶房间、任务列拖放、对话记录骨架、最近搜索查询、每房间上下文栏滚动恢复、相对/绝对时间、本地 reduce-motion 偏好和通知开关。另外四十次前端迭代（UI61–UI100）完成"20 个效果之后的 60 次迭代"：UI21–UI60 + UI61–UI80 = 60，UI81–UI100 是额外奖励。这些选择的采纳证据在 [`PRODUCT-0.34.md`](./PRODUCT-0.34.md) 和 [`docs/design-references.md`](./docs/design-references.md)。见 [`PRODUCT-0.34.md`](./PRODUCT-0.34.md)。

**英文提示词、一键 ACP 与动效（0.29.0）。** 全部 135 个目录角色现在是原生英文工作简报（Mission / How You Work / Inputs / Deliverable / Quality Gate / Collaboration / Boundaries），而不是短中文职责行；共享协议、每角色纪律、事实/档案/引用/记忆标题和 lead 提示词也是英文，中文仍是 UI 语言。扫描到的 ACP agent 现在**一键**绑定：客户端运行真实 `/acp/test` 握手，然后把成员保存为 `agent: 'acp'` 权限 `reject`，无需命令/参数表单或按保存；shell wrapper 在 spawn 前被拒绝。面板也获得 20 个状态驱动动效（活动栏、启动序列、房间过渡、到达扫光、思考气泡、工具流连接器、完成印章、发送涟漪、toast 错峰、ACP 雷达/级联、保存填充、任务爆发、环/sparkline 绘制、错误抖动、离线信标、sheet 弹簧、成员轨道、数字递增），每个都有 `prefers-reduced-motion` 回退。见 [`PRODUCT-0.29.md`](./PRODUCT-0.29.md)。

**韧性与协作（0.28.0）。** 面板现在有渲染错误边界、离线/陈旧数据横幅、首载重试卡、高对比度支持和真正的 modal focus trap。成员可以被提升为 lead、用新子会话复制或确认后移除；房间可以复制而不复制实时会话或操作者固定项。只读提示词预览和长期记忆检查器暴露 Bot 实际收到什么，上下文卡显示最近 12 个压缩比，消息链接（`#tk=<room>:<rowKey>`，绝不含 auth query）打开房间并闪烁目标行。Alt+1…9 和 `[`/`]` 切换房间。20 项台账是 [`PRODUCT-0.28.md`](./PRODUCT-0.28.md)；0.23 的 60 项台账现在是 `test/product-ledger.test.mjs` 的机器检查回归面（60/60 存在）。

## 0.23 产品轮次 — 60 项 UI/UX 与 API 改进

0.23.0 是在 0.22.0 之上的一次有意产品轮次。完整台账与逐项证据在 [`PRODUCT-0.23.md`](./PRODUCT-0.23.md)；全部 60 项已实现。

- **视觉系统** — 在现有 tokens 之上的第二设计层（`tk2-*`）：新增 24 个图标、五种按钮变体（primary/secondary/ghost/danger/icon）带按压缩放和悬停光泽、带焦点光晕和无效边框的字段、带图标/动作槽的卡头、徽章（`live/ok/warn/err`）、带 CTA 的空状态、四种骨架形状，以及带 5 s 进度条、可选动作按钮和最多四层堆叠的 toast。
- **顶栏与房间** — 粘性玻璃头部带渐变边缘；横向房间条带边缘渐隐、滚轮转横向滚动、隐藏滚动条、折叠到活跃房间加房间数、悬停预览卡（title/goal/members）。创建菜单现在覆盖新建任务、模板/房间、加成员和工作日志。房间搜索聚焦时展开，显示 `Esc` 提示，记住最近五个过滤器到 `localStorage`，并从 chips 弹窗恢复。状态簇显示在线/运行 Bot、待处理队列和 API 延迟。
- **成员** — lead 皇冠和暖边框、模型徽章、在场点、最近活跃相对时间、悬停发送/设置/重置、超过 8 个 Bot 时成员搜索，以及栏里紧凑的活跃率环和绿/蓝原生 vs ACP 构成环。
- **对话** — 带 tooltip 的图标工具栏（复制/回复/重发/固定/任务/交办）、本地 emoji 反应、持久固定项带顶部固定栏和跳转、同作者分组、长消息折叠渐隐、带语言/行号/换行/复制的代码块、Markdown 引用/表格/任务列表、`Ctrl/Cmd+F` 搜索带前/后和命中序号、新消息分隔线、跳到最新、可点引用头像、投递状态和重试。
- **输入区** — 玻璃卡片和焦点光晕、浮动工具、七个斜杠命令、五个快捷 chip、每房间草稿持久化带已保存徽章、字数环带超限抖动、发送环和成功勾变形、带 lead 星标和搜索的目标选择器、拖动调整高度（52–340 px）和双击重置。
- **实时可视化** — 四阶段步进器（route → think → tool → reply）、实时耗时/步数/活跃/token 元数据、每步耗时、可展开工具详情、每 Bot 上下文条、团队脉冲、p50/p95/成功率运行分析、可过滤活动 ticker、任务完成环和迷你燃尽图。
- **新 API** — `/metrics`（每 Bot 运行、成功率、p50/p95、重置）、`/routines`（cron 有效性与下次运行）、`/health`（seams、ACP、library、事件字节、每 Bot 上下文）、`/search`（覆盖完整轮转日志的有界片段）、`/pin`（GET/POST 持久固定项，上限 50）以及 `/export?format=md|json|html` 带稳定文件名。`store.pinMessage/unpinMessage` 在模板重导入时保留操作者固定项；`nextCronRun` 处理不可能日期；分析与搜索由 `test/product.test.mjs` 覆盖。

## 它增加了什么

DSH 已经自带团队底座：`ctx.agentTeams`（持久共享任务板）、`ctx.subagents`（命名的进程内子会话）以及 agent 预设注册表。本插件是在其上的一层薄套件：

- **每个房间一个私有工作区** — 每个房间的根会话运行在 `<dataDir>/workspaces/<room>`，带 `artifacts/`、`uploads/` 和 `notes/`，提示词会写明该目录。Bot 写出的交付物在它被要求的房间里，绝不在宿主的源码 checkout。`workspace/file` 和 `workspace/files` 只在该树内读取（越界路径在访问文件系统前就 403）；面板把 Bot 的 `./artifacts/x.md` 链接渲染成胶囊，打开产物面板（Markdown、沙箱 HTML、JSON、文本、二进制提示、下载）。
- **停止与审批** — `POST /api/teamkit/stop` 中止运行中的回合并丢弃其队列（一个成员或整个房间）。想要做危险操作的 Bot 调用 `request-approval`；请求出现在对话记录对应位置——谁问的、什么类型、确切命令或路径、影响与回滚——带「批准 / 本会话允许 / 拒绝」，同一回合继续或停止。等待时房间栏标记「待审批」。房间自己工作区内的只读检查不需要卡片。ACP 新增 `ask` 策略路由到同一台账。
- **SSE 取代轮询** — `GET /api/teamkit/stream` 推送工作行和事件并带心跳；面板只把轮询保留为断线重连回退。
- **并行成员** — 一条消息的独立接收者并发运行（受 `maxConcurrency` 限制，每成员一把锁），而 relay、回执和有序广播保持严格串行，因为每个都必须看到前一回合。
- **多模态输入** — 粘贴截图或拖入文件；保存到房间的 `uploads/`，当部署有附件存储时图片还会作为持久图片块发送。`@` 同时补全成员和工作区文件。发送键是 `Enter` 或 `Ctrl/Cmd+Enter`，在设置里选择，提示也由同一值派生。
- **团队模板** — 带 YAML frontmatter（或 JSON）的 Markdown，描述房间、Bot（name / persona / model）、lead、cron routines 和 playbooks。导入会校验并存储房间；模板绝不携带凭据或操作者地址。
- **房间** — 每个房间物化为启用 Team 模式的根 DSH 会话；Bot 作为该根的命名进程内子智能体生成/恢复。房间主体的 instructions 预置到每个 Bot 回合（新的或恢复的），所以编辑立即生效，不会让子会话留在陈旧上下文。
- **有 lead，不总是有 Chief** — 每个房间都有 lead，但单 Bot 房间的 lead 就是它唯一的 Bot。群聊模式可以包含目录里的 `chief`（"主 Bot"）或不包含；没有 `lead` 的模板回退到第一个 Bot。lead 提示词说明它可以用 `member-add` 工具加成员。已有房间在加载时规范化，旧 `rooms.json` 会获得 lead 而不是显示无人拥有的房间。
- **每 Bot 模型路由** — 每个 Bot（包括可选的主 Bot）可以在创建时或之后从头像固定 `provider` + `model`。空对继承房间/会话模型，只有 model 继承 provider，只有 provider 没有 model 会在到达 DSH 前被拒绝。修改 persona 或路由会清除该 Bot 存储的子会话，让下一回合用新路由生成新子会话；只改 label 保留对话。选择器实时读取 `llm.listProviders()/listModels()`，但接受手打模型 id，因为目录只是建议。
- **每 Bot 运行预算** — `contextWindow`（默认 1,000,000）、`maxOutputTokens`（默认 110,000）和 `reasoningEffort`（`off|minimal|low|medium|high|max`，默认 medium）按 Bot 存储，可从头像面板、模板、`member-add`/`member-config` 工具和 `POST /api/teamkit/bot` 编辑。输出和 effort 传给 DSH 的子会话 `agentOptions`；effort 对照 `llm.resolveModelInfo` 解析并回退到最近支持档位（DeepSeek V4 暴露 off/low/high/max，所以 `medium` 解析为 `high` 并显示提示）。`contextWindow` 是**宿主侧记忆预算**，不是模型 API 字段：插件估算 Bot 的子会话对话记录。它在 ZCode 风格阈值压缩——`window − reserve − buffer`，其中 `reserve = min(maxOutputTokens, max(21K, 8%))`、`buffer = 13K`（两者在极小预算下按比例下调）——且不晚于 `contextCompactAt`（默认 0.9）。此时把较早的交流折叠进持久的每 Bot 摘要（最后两轮原文保留，摘要预算按 Bot 缩放），回收子会话并重新注入该记忆（`context-reset` 带 `compacted:true`，包括 `threshold/reserve/buffer`）。这遵循 Anthropic 的压缩指引、ZCode 的公开 compact 策略和 OpenMausBot 的上下文实现；设计笔记在 `docs/design-references.md`。恢复的子会话只收到变化的尾部（房间说明、事实、记忆、消息）而不是重发协议和角色纪律，保持提供方缓存前缀稳定。输出/effort 变化重建子会话；只改预算保留对话。lead 可以通过 `member-config` 改任何成员的预算；其他 Bot 不能。
- **每角色工作纪律** — 每个 Bot 回合都带一个紧凑块，改编自操作者的 Skill 1（C1–C22）：通用的证据 / 自测 / 审批 / 量化交付规则，加上 engineering、ops、data、research、content、growth、design、product、security、business、personal 或 lead 的家族块，以及可选角色扩展（QA 复现、review 只拦阻塞、事故/发布/备份规则、architect/tech-lead 权衡、移动/平台检查）。它不是整个 skill：个人预测框架、聊天存档义务和脚本/工具/产品分级门禁不包含。未知自定义 Bot 收到中性 `general` 块。实现在 `lib/discipline.js`；`botPrompt` 对 native、ACP 和 CLI Bot 每回合注入。
- **每 Bot 外部 ACP** — Bot 的头像面板可以把运行模式从 `原生子 agent` 切到 `第三方 ACP`。绑定保存预设、`argv` 命令、参数列表、可选绝对工作目录、环境变量**名字**以及权限策略（默认 `reject` / `allow`）。命令直接 spawn（绝不经过 shell），进程和 ACP 会话在该房间+Bot 的后续回合复用，`测试连接` 执行 initialize + `session/new` 握手但不保留进程。修改命令/参数/env/权限或按 `重置会话` 关闭旧进程；空闲会话 30 分钟后驱逐，最多保留 8 个。ACP 输出流进同一实时工作条（工具调用和权限决策成为步骤），回复进入对话记录/档案，spawn/exit/协议失败变成可见的 `send-failed` 带脱敏单行诊断。
- **每 Bot 本地 CLI** — 同一面板的第三种模式 `本地 CLI` 绑定没有 ACP 端点的 CLI。它存 `{ preset?, command, args?, cwd?, env? }`，用 argv 数组直接启动命令，把提示词写到 stdin，从 stdout 读取最终答案。每回合都是全新进程，所以没有会话要重置；记忆每回合压缩并重新注入。输出去 ANSI 并限制 200,000 字符；非零退出即使 CLI 打印了文字也算可见失败。取消/超时关闭进程组。凭据只按变量名继承。`扫描本机候选` 包括五个已知一次性 CLI 配方；CLI 行直接绑定（无计费探测回合），ACP 行保存前仍要求成功握手。
- **发现** — 模板和 `member-add` 工具绝不携带可执行文件：导入内容是不可信的，所以只有已认证的 Bot 面板/API 才能选择。面板的 `扫描本机候选` 遍历 `PATH` 加常见用户/版本管理器/全局 bin 目录（有界、非递归，加可选 `agentDirs` 配置），只列出 DSH 服务用户确实存在的已知启动配方。它只做 stat：不跑 `--version` 探测，不做通用 `*acp*` 文件名匹配，也不在第一次真实回合前声称 CLI 会回答。ACP 行只在点击绑定握手后变成 `ACP 已验证`；CLI 行立即是 `CLI 已绑定`。wrapper 脚本（`.cmd`/`.bat`/`.ps1`）显示但不能绑定。命令/参数/env 表单仍在 `高级：手动绑定` 下。`agentDirs` 加部署特定的非递归目录而不扩大默认扫描。
- **DSH 全局共享上下文库** — 所有 DSH agent 共用的一个库，不只是团队 Bot：普通对话、Super Agent 和 Bot 房间都读同一个 `$DSH_HOME/context-bank/library.json`（旧的 `teamkit/library.json` 复制一次后保留不动）。两个 store：**基础信息**（关于用户的持久事实：业务、资产、偏好、约束）和**用户信息库**（已回答的问答对）。任何 agent 都可以用 `context_bank` 工具：`facts` / `fact-add` / `fact-update` / `fact-delete` / `search` / `fetch` / `archive` / `stats`；中性的 `/api/context-bank` 路由向其他插件暴露同样的动作。Bot 房间还会把为房间选中的事实以有界「系统公告 · 事实」块（6,000 字符）注入每个 Bot 回合；问答档案按房间+问题去重、分组、可搜索、分页和删除。两个 store 持久化前都对密钥形状字符串脱敏，基础信息拒绝明文凭据赋值。档案只作为历史呈现，绝不是当前真相。
- **路由** — `route` 向会话模型询问一个 roster 名字加置信度；低于 `routeFloor`（默认 0.6）、未知名字或无法解析的回答都回退给 lead。路由从不发明成员。
- **定时任务** — 5 字段 cron，重叠跳过：上一次运行还在进行时到来的 tick 被跳过而不是排队。
- **Webhook** — 可选仅回环 `POST /api/teamkit/hook/<secret>` 往房间发消息（未设置 `hookSecret` 时禁用）。
- **任务板** — 原生 Agent Teams 板（`agentTeams.listTasks/createTask/updateTask`）作为房间视图暴露：列表、创建、认领、完成、重开，带 compare-and-set 版本。任务删除不暴露；破坏性看板维护留给原生板。
- **事件** — 每次 import/route/send/reply/routine/task 变化都往 `<dataDir>/events.jsonl` 追加 NDJSON 并发出 `teamkit/event`，编排器（例如 Super-agent 管家）无需合并代码即可反应。读取取最后 512 KiB，文件到 5 MiB 轮转到 `events.jsonl.1`，长寿命房间不会让面板解析整个日志。

## 面板

主列里的一个页面加上左侧主面板列表的顶层行（带堆叠图标，在插件和自动化任务旁边；「更多」菜单不再使用）：

- **顶栏** — 品牌块保留房间/成员数；房间列表从左侧栏移出，成为同一头部的横标签条，切换房间不占垂直工作区。左箭头把条折叠到当前标签（会话内记住）。右侧保留房间过滤、一个 `新建` 菜单（新任务、新房间/导入、加成员、工作日志、刷新），没有单独的导入/刷新图标；抽屉覆盖在页面上。
- **工作区** — 房间显示标题 + lead/成员/策略行、动态/任务板标签和一个**设置** sheet。sheet 包含房间 title/goal/instructions、回复策略、中继深度、加成员、基础信息/用户库、工作记录、playbooks、密度、Markdown/JSON/HTML 导出、复制、复制链接、刷新和删除（二次点击）。旧的头部图标行已移除。
  - *动态*：对话——你的消息在右，Bot 的回答在左带头像，路由决策居中 chip，系统变化为弱化行，日期分隔。输入 `@` 行内选队友（↑/↓、Enter/Tab、Esc；带空格的中文标签可用），或悬停消息选「回复」引用；引用进入 Bot 提示词、对话记录和 Markdown 导出。Enter 发送，Shift+Enter 换行，尊重 IME 组字；视图只在已经接近底部时跟随。
  - *实时工作条*：回合运行时输入区上方一条实时条显示 Bot 名字、阶段（思考 / 工具 / 回复）、耗时秒数和动画进度条，并把最近工具调用列为步骤——`✓` 完成、`●` 运行中、`✕` 失败。自动路由的发送首先显示路由行（`分析消息与成员能力` → `已选择 <label>（<confidence>%）`，或 `回退给 …`），是独立行而不是假队友。步骤来自 DSH 会话事件（`turn/start`、`tool/call`、`tool/result`、`assistant/message`、`turn/end`），服务端脱敏，仅存内存：回合结束约 12 s 后消失，不进入对话记录。工作中的成员卡也会脉冲，所以对话滚上去时仍可见。发送是分离的：目标解析后输入区立即解锁，第一个还在跑时就能给第二个 Bot 派活，两条行都保持实时。
  - *任务板*：原生共享板的 待认领 / 进行中 / 已完成 看板，带认领+完成和重开（compare-and-set 版本）。
- **成员卡** — 点头像打开该 Bot 的设置（label、persona、context window、max output、reasoning depth、运行模式、native 的 provider/model、external 的 ACP 命令/env 名/权限、CLI 命令/参数/env 名，有子会话或 ACP 会话时还有「重置会话」）；点主体选为发送目标。native 区显示三个运行字段及 1,000,000 / 110,000 / 中 默认值，校验范围，并注明所选模型不提供请求的 effort 时。ACP/CLI 模式下 `扫描本机候选` 行列确实在宿主机找到的东西，对 shell wrapper `.cmd` 给出警告；ACP 结果执行握手并无需二次保存直接绑定，CLI 结果直接保存。卡片显示 `跟随房间模型`、`provider / model`、`ACP · <preset>` 或 `CLI · <preset>` 及匹配徽章；lead 带 `主 Bot` 徽章（label 本身是 "主 Bot" 时不显示，避免 "主 Bot 主 Bot"）。sheet 的 `测试连接` 启动并立即关闭 ACP 会话，让打错的命令在真实回合前失败；CLI 没有探测，因为探测就是一次计费模型回合。
- **添加成员** — 头部加号打开目录抽屉，带搜索、分类 chip 和 135 个 Bot 名单的多选，排除房间已有成员；加进来的成员可以打开头像固定模型。房间 lead 也能通过 `member-add` 做到，所以主 Bot 真能扩充自己的团队。
- **信息库** — 头部库按钮打开两标签抽屉：*基础信息* 创建/编辑/删除共享事实卡、选分类并勾选哪些卡注入本房间；*用户信息库* 搜索归档问答、按房间过滤、显示每房间数量、每次 50 条分页、警告历史不是当前真相，二次确认后删除一对。每回合的「系统公告」块携带选中的事实；档案只在成功回复后写入，失败/空回合不会变成假记忆。
- **上下文栏（可折叠）** — 宽面板上是两列布局：聊天和输入区在主列，320px 栏显示房间事实（lead、成员、会话 id 带复制按钮、投递）、带每状态计数和最多三个未决任务的任务进度条、一张**运行**卡（最近八次运行：sparkline、成功率、平均时长、工具步数总计、链接到工作记录）以及最近四个事件。工作头部右箭头折叠/展开栏（折叠时聊天占满宽），所以分栏现在是显式操作者选择而不只是断点。1080px 以下面板仍由容器查询隐藏栏（聊天会窄于 440px）；头部和看板在任何尺寸保持全宽。
- **历史与导出** — 每个房间打开在最新消息（空查询搜索结果从不自动聚焦最旧行）；对话记录在旧记录存在时向后分页（`加载更早的消息`，保持滚动位置），设置 sheet 的导出动作把房间写成 Markdown、JSON 或 HTML（先读轮转的 `.1` 代，再读实时日志：元数据、房间说明、引用消息、路由决策、系统行）。同样的 Markdown 动作在命令面板里。设置 sheet 的「工作记录」动作把每个完成的回合/路由步骤作为可展开行，带成员、状态、耗时、步数和脱敏步骤标签，最新在前。
- **密度** — 顶栏、气泡、成员卡、任务卡、输入区和看板的 cozy/compact 间距，持久化在 localStorage，从设置 sheet 切换。
- **键盘** — `Ctrl/⌘+K` 命令面板，`/` 聚焦输入区，`?` 打开快捷键 sheet（也在页脚和面板里），`Esc` 关闭浮层/回复，Enter 发送，Shift+Enter 换行。
- **首载骨架** — 房间条/工作几何在房间解析前渲染占位，不会先闪空帧或"没有房间"。
- **Bot 库与新房间模式** — 抽屉有 11 类 135 个 Bot 的名单（engineering、ops、data、research、content、growth/marketing、design、product、security、business、personal）。搜索、过滤、选；房间最多接受 200 个 Bot，超过 20 时计数器警告，路由提示词保留名字但丢弃 persona。`单 Bot` 立即创建一个成员的房间，`群聊` 创建可选 Chief 的群，`自定义` 用名字和 persona 创建一个 Bot。第一个选中的 Bot 是 lead。`生成模板` 仍用于审查/编辑。Bot 在每个面板表面有中文 `label`，内部 `name` 保持 ASCII slug 供 DSH 的 agent 语法使用。
- **Playbooks** — 房间带 playbooks 导入时，设置 sheet 暴露流程：编号步骤加 `交给 <lead>`。运行会向 lead 发送有界结构化提示词（步骤列表、每步报告、人工确认边界）；投递分离且实时条立即打开。没有 playbooks 的房间不显示该动作。
- **接缝页脚** — llm / subagents / agentTeams / sessionController / workspaceRegistry 的实时圆点。

事件日志保留消息和回复文本（`send.message`、`reply.text`），所以对话在刷新后还在；它留在 `<dataDir>/events.jsonl`。完成的回合还追加一行 `work-run`（Bot、耗时、状态、脱敏步骤标签，绝不含完整参数），驱动「工作记录」但被对话和 Markdown 导出跳过。

样式只使用 DSH 语义 tokens（`--dsw-alias-*`、`--dsw-radius-*`、`--dsw-elevation-*`、`--dsw-font-family`），所以明暗跟随应用主题，没有本地调色板；窄容器让顶栏和房间条换行而不是堆侧栏。没有组件库，没有硬编码调色板，悬停只在 `(hover: hover)` 下，reduced-motion 关闭过渡和所有动画。按钮带图标、柔和渐变、悬停光泽、1px 抬起和按压缩放；房间/成员/模板/Bot/任务卡在悬停时抬起并暖化边框；房间切换和实时条动画进入；发送按钮发送中长出脉冲环；搜索、行输入和模板编辑器有内阴影和 3px 焦点光晕；活跃标签胶囊着色并抬起；空状态球体缓慢漂浮带光环。

审批**没有**重实现：原生 Bot 跑在 DSH 正常权限/审批子系统下，破坏性的房间删除需要显式确认。外部 ACP agent 跑在自己的进程里；它的 `session/request_permission` 请求由绑定的策略（默认 `reject`）回答，而不是 DSH 审批 UI。绑定你信任的命令、保持默认，只有在你审查过该 agent 的工具工作后才用 `allow`。

## 安装

把目录复制到 profile 的 `plugins/` 并添加 bundle 行，或者 link：

```json
"dsh-teamkit": "link:/path/to/dsh-teamkit"
```

并把 `dsh-teamkit` 加入 `dsh.profile.bundles`。自带的 `cordis.patch.yml` 用默认值插入插件。房间根会话创建时应用 `agentPreset`（默认 `standard`）——设为 `''` 继承宿主默认。要求 DSH `>=0.3.0-rc.2`（原生 Agent Teams + 进程内子代理）。ACP 客户端只用 Node 内建模块（`node:child_process`，无 SDK 依赖）；外部 agent 是独立程序，必须由宿主服务用户安装并认证。

## 模板形态

```markdown
---
name: ops-room
title: 运维值班
goal: 接收告警、定位变更、按回滚方案处置
lead: chief
bots:
  - name: chief
    label: 值班协调
    persona: You coordinate the room and delegate.
    provider: x
    model: deepseek-v4.1-flash-1017
    contextWindow: 1000000
    maxOutputTokens: 110000
    reasoningEffort: medium
  - name: reviewer
    persona: You review diffs and flag risk.
    model: deepseek-chat
    contextWindow: 500000
    maxOutputTokens: 64000
    reasoningEffort: high
routines:
  - cron: "*/30 * * * *"
    prompt: summarize open work
playbooks:
  - name: incident
    steps:
      - triage
      - assign
---
Room instructions live in the Markdown body.
```

名字是 1–32 个小写字母/数字/连字符，以字母开头；`lead` 保留。`label` 是可选的人类可见名字（中文可以，≤24 字符），绝不替换 native 目录里的 `name`。`title`（≤80）是显示名，`goal`（≤300）在工作区/导出显示；两者默认来自 `name`/空。Bot 的 `provider` + `model` 可选：都空继承房间路由，只有 model 继承 provider，只有 provider 没有 model 无效。`contextWindow`（1,000–10,000,000，默认 1,000,000）、`maxOutputTokens`（256–1,000,000，默认 110,000）和 `reasoningEffort`（`off|minimal|low|medium|high|max`，默认 `medium`）是可选每 Bot 运行设置；超范围值拒绝模板而不是静默夹取。lead 总是固定协调者 `chief`，缺失时第一个插入；它的规范协调者专用 persona 由每个房间共享，旧的 custom chief 子会话迁移时重置。只接受上面的 YAML 子集（标量 map、列表、map 列表）；锚点和 flow collection 被拒绝。模板总是作为 **native** Bot 导入；文件里的 `agent`/`acp` 键被忽略。重导入同名房间会保留匹配 Bot 上操作者设置的 ACP 绑定，而不是静默解绑。

## 工具

`teamkit` 的 `action`：`import`、`list`、`catalog`、`route`、`send`、`member-add`、`member-config`、`member-prompt`、`basic-info`、`basic-info-set`、`archive-search`、`archive-fetch`、`tasks`、`task-create`、`task-update`、`remove`。一个在线房间 Bot 的每个动作都绑定自己的房间：命名其他房间会被拒绝，`list`/档案读取限房间，`import`/`remove` 仍仅操作者。派发成员的成功或失败以有界完成回调回合返回给 chief。不带 `bot` 的 `send` 使用路由器；`catalog` 返回 135 Bot 名单加 `mainBot`；`member-add` 接收 `bot`（目录 slug 或带 `persona` 的自定义 slug）加可选 `label`/`provider`/`model`/`contextWindow`/`maxOutputTokens`/`reasoningEffort`，或 `bots` 数组加入多个成员，拒绝重复/保留名字；`member-config` 仅 lead（调用会话必须是 lead 的子会话）并补丁另一个成员的预算；`member-prompt` 同样仅 lead 并改写另一个成员的 instructions（chief 本身固定）；`basic-info` 列出事实和房间选择；`basic-info-set` 接收 `ids`；`archive-search`/`archive-fetch` 接收 `q`/`room`/`offset`/`limit`；`task-update` 接收 `taskId`、`revision` 和 `op`（claim / release / complete / reopen）；`remove` 要求 `confirm: true`。`send` 对 native 和 ACP 绑定 Bot 都有效；`member-add` 总是创建 native Bot，因为选择可执行文件是操作者动作，不是工具能力。

`context_bank` 是独立工具，对所有宿主暴露插件工具的 DSH 会话可用——不只是团队 Bot——`action`：`stats`、`facts`、`fact-add`、`fact-update`、`fact-delete`、`search`、`fetch`、`archive`。它指向共享的 `$DSH_HOME/context-bank/library.json`（用 `contextBankDir` 覆盖）；`archive` 默认房间 `dsh` / "DSH 全局对话"。`fact-delete` 对工具和 CLI 拒绝——只有已认证操作者 HTTP 路由可以删除共享事实。普通聊天或 Super Agent 因此也能读写同一个基础信息 / 用户信息库，而无需创建 Bot 房间。

`supervisor` 是第三个工具，只对唯一的全局总控 Bot（`atlas`）存在。它住在一个保留房间里，向操作者显示为第一行高亮房间「总 Bot」，用普通房间表面渲染（对话记录、输入区、任务板、导出）；它的概览列携带跨房间总计、每房间进行中计数和隔离笔记。保留房间本身的编辑和删除不提供，因为保留房间守卫拒绝。工具可以构建新的跨房间 `brief`、检查持久 `work` 工作单、向 chief 发带目标/产物/证据契约的 `message`、`append` 同一工作单、`verify` 具体证据、`deliver` 结果进对话记录、`room-create` 普通房间、`bot-create` 独立一对一 Bot、`member-add` 普通房间，并通过 `remember` / `recall` / `forget` 管理 `~/.dsh/teamkit/superbot/` 下的隔离长期笔记。三个变更都使用模板校验器并在总控对话记录审计；都不能针对保留房间。`rooms` 也返回 `standaloneBots`，让 Atlas 看到它创建的私有 Bot。笔记可以带来源和 `supersedes` 链接；`recall` 可以显式包含该历史。任务读取失败明确为未知而不是空板。动作集合没有 delete、remove、shell、credential 或任意 HTTP 能力，每次调用都针对 atlas 的实时子会话授权。总控自己的完成门禁从不把派发当成完成，也不把 chief 的报告当成独立验证。

`/api/teamkit/rooms` 保持历史契约（仅用户房间）。面板传 `?includeSuper=1` 追加保留行；输入区目标「全局」发送 `{all:true}`，房间每个成员都收到消息并回答，而文本里的显式 `@member` 仍然优先。

宿主暴露精选工具列表的 agent（Super Agent 主会话暴露 `orchestrator_*` 工具加 bash/job/file 工具，而不是插件工具）通过 `bin/context-bank.mjs` 到达同一 store，它使用相同动作层和文件：

```bash
node /path/to/dsh-teamkit/bin/context-bank.mjs --action stats
node .../bin/context-bank.mjs --action facts --q 业务
node .../bin/context-bank.mjs --action archive --question "..." --answer "..."
```

它打印与工具相同的 JSON，在 `ok` 为 false 时非零退出。这是 shell-only agent 的桥；不是第二个 store。

## 路由

`GET /api/teamkit/rooms`、`GET /api/teamkit/catalog`、`GET /api/teamkit/models`、`GET /api/teamkit/agents`、`POST /api/teamkit/agents/scan`、`GET|POST /api/teamkit/model`、`GET /api/teamkit/status`、`GET /api/teamkit/work?room=`、`POST /api/teamkit/import`、`POST /api/teamkit/preview`、`POST /api/teamkit/room`、`POST /api/teamkit/bot`、`POST /api/teamkit/acp/test`、`POST /api/teamkit/member`、`POST /api/teamkit/prompt`、`GET /api/teamkit/memory`、`GET|POST /api/teamkit/basic-info`、`GET|POST /api/teamkit/archive`、`POST /api/teamkit/send`、`POST /api/teamkit/stop`、`POST /api/teamkit/remove`、`GET /api/teamkit/events`、`GET /api/teamkit/stream?room=`、`GET /api/teamkit/approvals`、`POST /api/teamkit/approval`、`GET /api/teamkit/workspace/files?room=`、`GET /api/teamkit/workspace/file?room=&path=`、`GET /api/teamkit/export?format=md|json|html`、`GET /api/teamkit/metrics`、`GET|POST /api/teamkit/routines`、`GET /api/teamkit/health`、`GET /api/teamkit/search?room=&q=`、`GET|POST /api/teamkit/pin`、`GET /api/teamkit/tasks`、`POST /api/teamkit/task`、`POST /api/teamkit/task/update`、`GET|POST /api/context-bank`，以及可选的回环 hook。所有路由都在宿主会话认证之后。

`/stream` 是 `text/event-stream`，帧为 `hello`、`work`、`event` 和 `heartbeat`，带 `x-accel-buffering: no`；`/stop` 接收 `{ room, bot? }`，中止运行中的回合并（按 Bot 或按房间）丢弃其排队工作；`/approvals` 列出账本，`/approval` 接收 `{ room, id, decision }`，decision 为 `approve|deny|allow-session`。`/workspace/file` 在接触文件系统前对房间树外路径返回 403；`/routines` 接受 `op` 作为 `action` 的同义词（`add|update|toggle|delete|run-now`）。

`/events` 接收 `room` 和 `limit`；加 `offset` 从最新记录向后分页并返回 `{events, total, hasMore, start}`。默认一页 50，硬上限 200。下一页可以传 `before=<start>`（索引游标），在轮询间追加事件时仍正确；不带两个参数则保持最新尾部形态。`/export?room=` 返回 `text/markdown` 附件；`format=json` 返回 `dsh-teamkit/transcript@1`，`format=html` 返回自包含、转义的可打印页面，文件名都是 `teamkit-<room>-<date>.<ext>`。`/metrics` 在整个轮转日志上聚合每个 Bot 运行（成功率、p50/p95、工具步数、重置/发送/回复）；`/routines` 增加 `nextRun` 和 `valid`；`/health` 报告 seams、ACP 会话、library 计数、事件字节、上下文重置和每 Bot 上下文比例；`/search?q=` 返回有界片段和对话键；`/pin` 每房间最多持久化 50 个操作者固定项，按消息键幂等。`/status` 包含插件 `version` 和实时 seam 布尔值。`/send` 接收 `{ room, bot?, message, replyTo?, detached? }`；`replyTo` 是 `{ bot, text }`（引用上下文，限 1,000 字符）。`detached: true` 在目标解析后立即返回并让回合在 5 分钟预算下运行，所以面板能立即派给另一个 Bot；迟到的失败显示为 `send-failed` 事件。`/send` 和工具的 `send`/`route` 动作每条消息最多 20,000 字符。生成的子会话没有返回文本、`stopReason: error` 或诊断时报告为 `send-failed`（固定了 provider/model 时带上），并清除存储的子会话 id，下一次发送从头开始而不是恢复死会话。

`/bot` 接收 `{ room, bot, label?, persona?, provider?, model?, contextWindow?, maxOutputTokens?, reasoningEffort?, agent?, acp?, cli?, reset? }`；persona 或路由变化、输出/effort 变化、运行模式/绑定变化或 `reset: true` 会清除该 Bot 的子会话、关闭它的 ACP 进程并返回 `{ ok, room, bot, reset }`。只改预算保留子会话。只有 provider 没有 model 被拒绝。`agent` 是 `native`、`acp` 或 `cli`；`acp` 是 `{ preset?, command, args?, cwd?, env?, permission? }`，`cli` 是 `{ preset?, command, args?, cwd?, env? }`，`env` 是变量**名字**数组（值从宿主环境读取，绝不存储），`cwd` 必须是绝对路径，ACP `permission` 默认 `reject`。`/api/teamkit/agents` 返回内建预设、实时会话数以及宿主机已发现可执行文件的缓存/被动 `discovered` 列表；每行带 `protocol: 'acp'|'cli'`。`POST /api/teamkit/agents/scan` 重走 `PATH` 和常见安装目录，只对已知适配器名探测 `--version`。`/api/teamkit/model?provider=&model=` 读取 `llm.resolveModelInfo` 返回 `contextWindow`、`maxOutputTokens`、`reasoningEfforts` 和默认 effort，或通用失败。`/api/teamkit/acp/test` 接收 `{ acp }` 只执行 initialize + `session/new` 握手。`/member` 对 `op: 'add'` 接收 `{ room, bots: [{ bot|name, label?, persona?, provider?, model? }] }`（或单个 `bot`）；`op: 'lead' | 'duplicate' | 'remove'` 取一个 `bot` 并返回更新后的房间（最后一个成员不能移除）。`/room` 接收 `{ room, instructions?, title?, goal? }`；`{ room, op: 'duplicate' }` 复制房间结构而不复制实时会话或固定项。`/prompt` 接收 `{ room, bot, message? }` 返回确切 `botPrompt` 文本和长度；`/memory?room=&bot=` 返回只读每 Bot 摘要、最近至多 10 个交换、折叠与压缩计数。`/basic-info` GET 取可选 `room`；POST 用 `op: 'add' | 'update' | 'delete' | 'select'` 带 `id`/`title`/`content`/`category`/`ids`，`delete` 要求 `confirm: true`。`/archive` GET 取 `q`/`room`/`offset`/`limit`（默认 50，硬上限 200）；POST 用 `{ op: 'delete', id, confirm: true }`。`/models` 实时列出 `llm.listProviders()` 和每个提供方的 `listModels()`，并行带超时和通用失败文本——目录不可用不阻塞手打模型 id。

### 上下文库边界（插件守卫）

| 旋钮 | 值 | 原因 |
|---|---|---|
| 基础信息条目 | 500 | 保持共享事实库可浏览；最新在前 |
| 基础 title / content / category | 80 / 4,000 / 32 字符 | 卡片大小的事实，不是文档 |
| 注入基础信息块 | 每回合 6,000 字符 | 有界提示词成本；用 `…` 截断 |
| 归档问答对 | 10,000 | 足够历史可搜索而不无限增长 |
| 问答 question / answer | 各 20,000 字符 | 与房间消息同上限 |
| 档案分页 / 硬上限 | 50 / 200 | 与对话记录同页形 |
| 模型目录等待 | 5 s | 一次并行往返，选择器打开保持轻快 |
| 上下文预算 | 1,000–10,000,000（默认 1,000,000） | 1M 匹配实时 DeepSeek V4 目录；下限避免每回合回收子会话 |
| 最大输出 token | 256–1,000,000（默认 110,000） | 超过 110k 用于长交付物；发送时夹到模型自己的 `maxOutputTokens` |
| 推理 effort | `off`、`minimal`、`low`、`medium`、`high`、`max`（默认 medium） | 对照模型目录解析；使用最近支持档位并披露 |
| 上下文压缩点 | ZCode 风格阈值，上限 90% | `min(window − reserve − buffer, window × contextCompactAt)`；reserve 为下一次输出留空间，buffer 为提示词开销留空间，长回复不会被压缩截断 |
| ACP 命令 / 参数 | 500 / 1,000 字符，≤32 参数 | argv 存房间记录；无 shell 所以不需要命令字符串 |
| ACP 继承 env 名字 | 16 | 值留在宿主 env；只持久化名字 |
| ACP 活跃会话 | 8，空闲 30 min | 限制孤儿 agent 进程和内存 |
| ACP 输出 | 200,000 字符 | 对话记录 20,000 字符回复截断前的流式守卫 |
| ACP 握手测试 | 3–30 s（默认 15 s） | 够冷启动 CLI，也够面板点击 |
| CLI 命令 / 参数 | 500 / 1,000 字符，≤32 参数 | 与 ACP 同样的仅 argv 形态；无 shell 且提示词不进 argv |
| CLI 继承 env 名字 | 16 | 值留在宿主 env；只持久化名字 |
| CLI 提示词 / 输出 | 400,000 / 200,000 字符 | 给 persona、事实和记忆留空间；限制失控 CLI |
| CLI 进程 | 每回合一个 | 取消/超时杀进程组；下一回合干净开始 |

## 参数来源

这些值对照同行实现 [OpenMausBot](https://github.com/milind-soni/OpenMausBot) 和公开设计系统，而不是凭感觉挑的（详见英文 README 的表格）：房间 Bot 上限 200；路由全名单截断/警告 20；消息长度 20,000 字符；分页 50 / 硬上限 200；native/ACP 回合超时默认 1 小时、可配 1 分钟–4 小时；toast 5 s；上下文栏 320px；窄布局 768px；栏隐藏阈值 1080px 面板；路由 persona / instruction 上限 200 / 4,000 字符；事件页夹取 200；route floor 0.6 可配置；上下文 sparkline 窗口 12 次压缩；记忆检查器最近行 10；toast 底部偏移 `max(18px, env(safe-area-inset-bottom))`；对话框焦点作用域最顶层 `[role="dialog"]`；forced-colors 边框 1px `CanvasText` / 2px `Highlight`。

Bot 名单对照同行公开团队库……（同英文 README，略）：目录为 135 个 Bot / 11 个分类，由测试审计唯一性、slug、分类覆盖、角色存在和边界句。任务依赖输入保持防御性 50 id 上限并让 chips 可滚动。

## 限制 / 下一步

- Persona 由 spawn 提示词和模型覆盖携带。每 Bot 的工具子集预设需要受管 profile 补丁（预设注册表拒绝运行时写入）；这是有意的 v2，不是静默缺口。
- 模型目录只是建议而非保证：DSH 可以列出上游凭据或路由仍失败的 provider/model。失败会带着固定的路由呈现，原生子会话/检查点暂停等显式恢复；挑另一个 id 或有意清除路由，而不是在超时中丢掉旧会话。
- 用户信息库是对 room/question/answer 的确定性子串搜索，不是 embedding 或语义召回。这保持插件无依赖、档案可检查；房间的提示词只拿到计数和查询指令，绝不拿到整个档案。
- 基础信息选择按房间存储；删除库条目只留下一个解析为空的 id，陈旧选择不会打断回合。
- `sendTimeoutMs`（默认 1 小时，允许 1 分钟–4 小时）端到端约束每个 native/ACP/CLI 回合。`/status` 返回同一有效值并驱动面板的 pending/progress 显示。超时时原生子会话不丢弃：原任务、错误、时间戳和子会话 id 成为 `rooms.json` 中的持久暂停检查点。`POST /api/teamkit/resume`（或成员面板的「继续任务」）显式在那份子会话上排队继续提示词；成功清除检查点。启动从不自动重放暂停的带副作用任务。ACP 取消仍关闭其进程，所以 ACP 恢复意味着新进程带原任务/产物，不承诺加载 agent 自己的对话记录。
- **CLI 模式每回合一个进程，没有协议级恢复。** Bot 的压缩记忆会重新注入，但 CLI 自己的交互历史不复用。只从 argv（不读 stdin）读提示词或打开 TUI 的 CLI 会可见失败；在 `高级：手动绑定` 里改参数，或在它有 ACP 条目时继续用 ACP。ACP `测试连接` 没有 CLI 等价物，因为会花提供方额度。
- **ACP 需要同一台机器上有真实 agent 且宿主服务用户登录可用。** Hermes Agent（`hermes acp`）和其他预设是命令，不是打包的运行时。如果 DSH 以不同于持有 agent 凭据的服务用户运行，那个用户的 `$HOME` 必须带提供方凭据和可用额度（或绑定必须命名 env 变量）。预设只提供 argv；`测试连接` 和 `send-failed` 显示实际握手/退出诊断。
- CLI 绑定也是**进程本地**的，但方向相反：回合后进程退出，所以取消就是杀掉它，下一回合从重新注入的提示词开始。扫描只证明可执行文件存在；第一条真实消息才是兼容性测试。
- ACP 进程/会话是**进程本地**的：跨回合复用，绑定变化、重置、房间移除、空闲驱逐或插件卸载时关闭；DSH 重启后是全新 ACP 会话。恢复/加载是 agent 特定的，不做假设。客户端说 ACP v1（`initialize`、`session/new`、`session/prompt`、`session/cancel`、`session/request_permission`）并流式接收 `agent_message_chunk`/`tool_call` 更新；需要不同扩展握手的 agent 会可见失败而不是静默降级。
- **每 Bot 上下文是宿主预算，不是模型字段。** DSH 把 `contextWindow` 暴露为模型目录元数据；子代理 `agentOptions` 接受 `provider/model/reasoningEffort/maxTokens` 但不接受上下文覆盖。插件因此从房间自己的 send/reply 记录估算子会话对话记录。它在 ZCode 风格阈值（window − 输出 reserve − 13K buffer）和 `contextCompactAt` 上限（默认 0.9）中较早者压缩，把较旧交流折叠成有界的每 Bot 摘要，保留最后两轮，启动新子会话并重新注入记忆块，先发出 `context-reset`（used/budget/threshold/reserve/buffer、folded/kept）。同一策略适用于 40 次交换记忆上限。恢复的子会话只收变化的尾部，保持前缀缓存；新子会话或被压缩的子会话重新收到完整协议。这与 Anthropic 长运行 agent、ZCode 公开 compact 策略和 OpenMausBot 相同；它不能使上游模型接受超过真实窗口，估算按字符（非精确分词器）。
- **Effort 回退会披露，不隐藏。** 实时 DeepSeek V4 家族提供 off/low/high/max，所以产品默认 `medium` 发送为 `high`；面板和发送的 `runDetail` 会说明。选择不支持推理的模型不发 effort 并报告 `effortUnverified`。
- ACP 工具权限默认 **reject**（`session/request_permission` 收到 `cancelled`）；`allow` 在 agent 提供时选 `allow_once`/`allow_always`。v0.22 没有按工具 allowlist；绑定可信 agent 并保持 `reject`，除非工作确实需要工具执行。
- 在 Windows 上 no-shell spawn 不能直接执行 npm `.cmd` shim；把 `command` 指向真实可执行文件（`.exe`）或原生 wrapper。POSIX 上预设命令按安装即可用。这是为了绝不把消息文本插值进 shell 的有意取舍。
- 插件优雅降级：缺少 `sessionController`/`subagents` 时 store、importer、router 和面板仍工作，`status` 报告缺失 seam。ACP 投递本身独立于这些 seam。
- 损坏的 `rooms.json` 绝不被覆盖：启动时移到 `rooms.json.corrupt-<ts>` 并空库启动；运行中损坏的外部编辑保留最后一份好的内存房间，下一次写修复文件。
- 提示词预览（`/prompt`）用你输入的消息渲染同样的 `botPrompt` 输入（默认空）；不是实时模型调用，不显示进行中回合的确切提示词。记忆检查（`/memory`）只读；删除成员会把其记忆文件留在磁盘供审计。
- 复制房间复制 Bot、instructions、routines、playbooks 和选中事实，但不复制固定项、实时子会话/session id 或对话记录。复制成员复制 persona 和运行设置但以全新子会话开始，零上下文用量、不继承 token 用量总计、不继承归因到副本的产物历史。重导入模板刷新计划但保留存活 Bot 的累计用量和产物历史。产物历史按工作区根 + 相对路径键控，切换工作区不会覆盖较早的同名交付物。
- 上下文 sparkline 使用当前事件窗口（最近 12 行 `context-reset`），是近期趋势而不是全时历史图。渲染边界只捕获渲染错误；事件处理器和异步失败由连接横幅和表单错误处理。

## 许可

[MIT](LICENSE)
