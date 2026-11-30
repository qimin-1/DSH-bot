# dsh-teamkit 产品化优化台账（0.23.0）

目标：在 0.22.0 基础上至少完成 **60 项**前端/交互/功能迭代。每一项都必须能在源码或真机
浏览器里找到对应证据；未完成项单独留在文末，不混入完成数。

参考对象（只借产品思路，不复制外观）：
- OpenMausBot `DESIGN.md`（calm by default、全状态设计、tokens、可访问性）
- OpenMausBot 组件：`RoomHeader`、`Composer`、`WorkingIndicator`、`ActivityPanel`、
  `UsageBudget`、`CommandPalette`、`HandoffCard`、`TaskPicker`
- LangGraph Studio / AutoGen Studio 的运行轨迹与节点状态表达
- Linear / Notion 的键盘优先、命令面板、空状态与微交互

## 台账

状态说明：`已完成` = 源码位点 + 真浏览器/接口/单测至少一种证据；`部分` = 只完成核心，
次要子项未做；`待做` = 未实现。

| ID | 类别 | 优化项 | 状态 | 证据 |
|---|---|---|---|---|
| P01 | 视觉基础 | 扩展 SVG 图标集（仪表、时钟、层级、图钉、铃铛、闪电、筛选、最大化等 24 个） | 已完成 | `PATHS` 新增 gauge/clock/layers/pin/bell/bolt/filter/maximize/minimize/activity/star/play/pause/checkCircle/xCircle/loader/handoff/task/emoji/more/chevronDown/arrowRight/terminal/brain/shield/chart/calendar 等；顶栏、成员、活动卡均已使用 |
| P02 | 视觉基础 | 按钮系统：primary/secondary/ghost/danger/icon 五态 + loading + 按压/悬停扫光 | 已完成 | `.tk-btn` 与 `.tk2-toolBtn`：base（secondary）/`.primary`/`.ghost`/`.danger`/`.icon`；`:active` 缩放、hover 扫光、`[disabled]`、`.tk-spin` loading；删除确认按钮使用 `.danger`，已在真机确认 |
| P03 | 视觉基础 | 输入框系统：前置图标、清除、字数、错误/成功边框 | 已完成 | `.tk2-field` 焦点光晕、`.tk-topSearch` 前置搜索图标 + `Esc` 提示 + 原生清除、成员筛选 `.tk2-fieldClear`、composer 字数环；`[aria-invalid="true"]` 红色边框已接到成员人设校验 |
| P04 | 视觉基础 | 卡片系统：标题图标、右侧动作槽、悬停抬升 | 已完成 | `.tk2-cardHead/.tk2-cardIcon/.tk2-cardAction`；`.tk-card:hover` 抬升 + 阴影；右栏房间/上下文/任务/分析/例程/活动卡全部使用 |
| P05 | 视觉基础 | 徽章/胶囊系统：live/queued/done/error/acp/lead | 已完成 | `.tk2-badge.ok/.live/.warn/.err` + `.tk-memberAcp` + `.tk-memberLead` + `.tk2-badge.live`；顶栏 2 位在线/队列 1/61ms 实测 |
| P06 | 视觉基础 | 空状态组件：图形、标题、说明、主 CTA | 已完成 | `.tk-empty` + `.tk-emptyOrb/.tk-emptyTitle/.tk-emptyHint`；“让团队开始工作”附「用示例开始」CTA，无命中/无记录也有独立空态 |
| P07 | 视觉基础 | 骨架屏：房间/成员/消息/右栏四种 | 已完成 | `.tk2-skel` 微光；首屏房间条、成员卡、消息气泡、右栏卡片四种骨架同帧渲染 |
| P08 | 视觉基础 | Toast：图标、进度条、可点动作、堆叠上限 | 已完成 | `.tk-toast::after` 5s 进度条；`toast(text, kind, {label, run})` 动作按钮；最多保留 4 条；真机点「从这条消息建任务」→「去任务板」实测切到任务板 |
| P09 | 顶栏 | 吸顶 + 背景模糊 + 渐变分隔线 | 已完成 | `.tk-top{position:sticky;backdrop-filter:blur(16px)}` + `::after` 三色渐变线；1600/900 两档均吸顶 |
| P10 | 顶栏 | 房间标签升级：头像状态环、成员数、活动指示条 | 已完成 | `.tk-roomTabAvatar` + 成员数/主 Bot 副标题 + 当前房间 `.tk2-roomDot` 绿点 + `aria-current` 底部指示条 |
| P11 | 顶栏 | 房间标签悬停预览卡（标题/目标/成员） | 已完成 | `.tk2-roomPreview`：标题、目标、前 6 位成员徽章、+N、Esc 提示；悬停/聚焦触发，真机验过 |
| P12 | 顶栏 | 房间条横向滚动 + 两端渐隐 + 滚轮横滚 | 已完成 | `.tk2-roomWrap::before/::after` 18px 渐隐；`onWheel` 把纵向滚轮转成 `scrollLeft`；滚动条已隐藏（`scrollbar-width:none` + `::-webkit-scrollbar`），900px 截图确认无粗滚动条 |
| P13 | 顶栏 | 折叠态显示当前房间 + 总数，展开动画 | 已完成 | `roomsCollapsed` 时显示 `.tk2-badge live`「N 个房间」并只保留当前标签；标签 `.tk2-tabIn` 淡入/上移 0.18s |
| P14 | 顶栏 | 全局新建菜单（新房间/新任务/导入模板） | 已完成 | `.tk2-quickMenu`：新建任务/导入模板或新房间/添加成员/工作记录；点击外部关闭 |
| P15 | 顶栏 | 搜索框可展开、显示快捷键提示、最近搜索 | 已完成 | `.tk-topSearch:focus-within` 110→210px 展开；空值显示 `Esc` 键帽；Enter 把筛选词写入 `teamkit:roomQHistory`，聚焦显示「最近筛选」chips；真机输入 op + Enter 出现历史 chip，点 chip/ Esc 均正常 |
| P16 | 顶栏 | 运行态状态簇：在线 bot 数、队列数、接口延迟 | 已完成 | `.tk2-statusCluster`：空闲 `N 位在线` / 运行 `N 位在跑`、待认领任务「队列 N」、接口 `apiLatency` ms；真机显示 2 位在线 / 队列 1 / 61ms |
| P17 | 房间 | 房间头：目标胶囊、live 状态、成员/投递摘要 | 已完成 | `.tk2-goalChip` + `.tk2-livePill` + 主 Bot/成员摘要；房间头右侧工具条含信息库/添加/记录/导出/密度/删除 |
| P18 | 成员 | 成员卡重做：模型徽标、上下文用量环、状态点 | 已完成 | `.tk2-modelBadge`、`.tk-memberGauge`（conic 用量环，title 带 used/budget）、`.tk2-presence`；1600 截图可见 |
| P19 | 成员 | 悬停快捷动作：发消息/设置/重置 | 已完成 | `.tk2-memberQuick` 三按钮 send/edit/refresh，重置带 confirm；DOM 实测 3 个 aria-label |
| P20 | 成员 | 成员条折叠与「+N」展开 | 已完成 | 默认最多 4 人 + `.tk2-toolBtn`「+N 位成员」；展开后显示全部并可「收起成员」 |
| P21 | 成员 | 成员搜索/筛选（超过 8 人出现） | 已完成 | `memberQ` + `.tk2-field` 搜索框 + 清空按钮，仅成员数 >8 时出现 |
| P22 | 成员 | 主 Bot 专属皇冠/描边 | 已完成 | `.tk2-crown` 星形皇冠 + `[data-lead="true"]` 暖色描边/渐变；主 Bot 徽章 |
| P23 | 成员 | ACP 成员健康点（在线/未测试/错误） | 已完成 | ACP 成员显示 `ACP` 徽章；presence 由 health/绑定状态决定（ok/work/空），title 给出最近活跃/未测试 |
| P24 | 成员 | 最后活跃相对时间 | 已完成 | `lastActive` 映射 + `relTime`；截图「9 分钟前 / 14 小时前」 |
| P25 | 成员 | 右栏团队构成迷你环图 | 已完成 | `.tk2-ring.split` 原生（绿）/ACP（蓝）conic 双段环，中心总人数；旁列原生/ACP/预算徽章；1600 截图中心「2」 |
| P26 | 成员 | 点击成员后 composer 显示目标彩带 | 已完成 | `.tk2-targetRibbon`：头像 + 「发送给 X」+ 取消；点成员卡或成员快捷 send 触发 |
| P27 | 对话 | 消息悬停工具条图标化 + tooltip（复制/回复/重发/图钉/任务/转交） | 已完成 | `MessageActions` 6 个图标按钮 + aria-label/title；DOM 实测复制原文/引用/图钉/建任务/转交 5 个（重发在失败态出现） |
| P28 | 对话 | 表情回应（本地持久化，可取消） | 已完成 | `teamkit:reactions` localStorage；`.tk2-reaction` 选择器 + `.tk2-reactionChip`，可再次点击取消；真机点选出现 👍 chip |
| P29 | 对话 | 消息图钉（后端持久化，取消/列表） | 已完成 | `store.pinMessage/unpinMessage` + `pins` 持久化 + `/pin` GET/POST；真机钉住/取消，API `pins` 随之变化；重导入保留操作员图钉有单测 |
| P30 | 对话 | 顶部已图钉消息条，点击跳转 | 已完成 | `.tk2-pinBar` chips，点击 `onJump` 定位消息；取消按钮单独 stopPropagation |
| P31 | 对话 | 同作者连续消息分组、紧凑间距 | 已完成 | `grouped` 判定同作者且时间接近；`.tk-msgGrouped` 缩小上间距、收起重复头像 |
| P32 | 对话 | 超长消息折叠/展开 + 渐隐 | 已完成 | `long` + `.tk-msgLong` + `.tk2-longFade` + 「展开全文/收起」；仅对超阈值正文启用 |
| P33 | 对话 | 代码块语言标签、行号、换行开关、复制反馈 | 已完成 | `CodeBlock`：语言标签、`tk2-codeLine` 行号、换行/行号/复制三按钮；真机 `PHASE-023` 代码块显示行号与「复制」 |
| P34 | 对话 | Markdown 表格/引用/任务列表渲染 | 已完成 | `mdBlocks` 增加 blockquote、pipe table、`- [ ]`/`- [x]` 任务列表分支 |
| P35 | 对话 | 搜索上一个/下一个 + Ctrl/Cmd+F + 命中序号 | 已完成 | `Ctrl/Cmd+F` 聚焦 `.tk-searchInput`（真机实测 activeElement）；上下按钮 + `n/total` 序号 + 全库搜索 |
| P36 | 对话 | 新消息分隔线 + 跳最新胶囊 | 已完成 | `.tk2-newDivider`「新消息」+ `.tk-jumpLatest`「回到最新」；900/1600 截图可见 |
| P37 | 对话 | 引用条头像 + 点击跳到原消息 | 已完成 | `.tk2-quote` 带头像与作者，点击 `onJump`；composer 引用条同样可点 |
| P38 | 对话 | 投递状态（发送中/已投递/失败重试） | 已完成 | `.tk2-delivery` 三态：spinner 发送中、已投递、failed + 重试按钮；真机显示「你 · 已投递 · 1 分钟前」 |
| P39 | 输入 | Composer 玻璃层次、聚焦光晕、浮动工具条 | 已完成 | `.tk-composerCard` 玻璃/阴影 + `:focus-within` 光晕；`.tk2-composerTools` 浮动工具条（命令菜单/复位高度） |
| P40 | 输入 | 斜杠命令菜单（/task /summary /handoff /clear /model /export /help） | 已完成 | `SLASH` 7 条；输入 `/` 弹出 `.tk2-slashMenu`，方向键/回车/点击执行；真机验过 7 项 |
| P41 | 输入 | 快捷动作 chips（总结/分工/建任务/查信息/交接） | 已完成 | `QUICK` 5 个 chip：总结进展/建议分工/建任务/查基础信息/交接；空草稿时显示 |
| P42 | 输入 | 草稿状态点 + 按房间持久化 | 已完成 | `teamkit:draft:<room>` 读写；有草稿显示「草稿已保存」徽章；发送/清空时移除 |
| P43 | 输入 | 字数环形进度 + 超限震动提示 | 已完成 | `.tk2-charRing` conic 进度；`.over` 红色 + `tk2-shake` 动画，接近/超过上限触发 |
| P44 | 输入 | 发送键进度环 + 成功勾选形变 | 已完成 | `.tk-send` 内 `.tk2-sendRing`（sending 时旋转）+ `sendDone` 时图标变 `check`；DOM/CSS 在位 |
| P45 | 输入 | 目标选择器头像 chips + 主 Bot 星标 + 搜索 | 已完成 | `TargetPicker`：成员头像 chips、主 Bot 星标、>8 人出现搜索框、ACP 徽章；真机可开合 |
| P46 | 输入 | 输入框拖拽调高 + 双击复位 | 已完成 | `startComposerResize` mousemove 52–340px；真机拖拽 52→122px，双击复位 52px |
| P47 | 实时 | 阶段步骤条：路由→思考→工具→回复 | 已完成 | `.tk2-phase` 四段 + 状态点；真机慢请求实测 路由✓ / 思考● / 工具✓ / 已用 11 秒 |
| P48 | 实时 | 步骤耗时 + 展开工具详情 | 已完成 | 每个 step 显示 `6 秒` 等耗时；点标题展开/收起工具详情；真机 `sleep 6` 步骤显示 6 秒 |
| P49 | 实时 | 实时 token 估算 + 计时器 | 已完成 | `.tk2-liveMeta` 显示已用秒数、完成步数、活跃人数、已生成字数≈token；1.5s 轮询刷新 |
| P50 | 实时 | 团队脉冲缩略图（活跃 bot 与 lead 连线） | 已完成 | `.tk2-teamPulse`：成员节点顺序连线、active 节点发光、lead 节点专属描边；1600 截图可见 2 节点 + 连线 |
| P51 | 实时 | 右栏每 bot 上下文用量条 | 已完成 | `.tk2-contextRow` + `.tk2-contextTrack/.tk2-contextFill` + 百分比；85% 以上 warn 色；截图两人 0% |
| P52 | 实时 | 运行分析：p50/p95/成功率环/工具数 | 已完成 | `metricsCardBody`：成功率 `.tk2-ring`、p50/p95、runs/工具步骤；`/metrics` 聚合全部事件 |
| P53 | 实时 | 活动 ticker + 类型筛选 | 已完成 | `.tk2-ticker` 全部/消息/任务/异常 chips + `.tk2-tickerRow` 图标/文本/时间；真机渲染 |
| P54 | 实时 | 任务环图 + 迷你燃尽 | 已完成 | `.tk2-taskRing` 完成率环 + `.tk2-burndown` 剩余柱；截图 75% + 三色图例 |
| P55 | 后端 | `GET /api/teamkit/metrics` 聚合运行指标 | 已完成 | `lib/analytics.js summarizeRuns`；路由 `/metrics` 读全量事件（含轮转）；单测覆盖 p50/p95/成功率/resets |
| P56 | 后端 | `GET /api/teamkit/routines` 例程与下次执行时间 + 面板 | 已完成 | `nextCronRun` 分钟步进 + 无效表达式返回 null；`/routines` 路由 + 右栏「定时例程」卡；单测覆盖 */15 与 2:30 |
| P57 | 后端 | `GET /api/teamkit/health` 接缝/ACP/上下文回收健康卡 | 已完成 | `/health` 返回 services/store/acp/library/eventBytes/contextResets/每 bot 上下文比；右栏 4 格健康网格（真机 0 / 1 / 71k / 7 分钟前） |
| P58 | 后端 | `GET /api/teamkit/search` 服务端全文检索 + 片段高亮 | 已完成 | `/search` q 1–200，`searchEvents` 返回 key/片段，前端 `<mark>` 高亮 + 定位；单测覆盖键与片段长度 |
| P59 | 后端 | `POST /api/teamkit/pin` 图钉持久化 + `GET` 列表 | 已完成 | `pinMessage/unpinMessage` 幂等、上限 50、重导入保留；`/pin` GET/POST + emit；单测 + 真机 |
| P60 | 后端 | 导出菜单：Markdown / JSON / HTML + 文件名与范围 | 已完成 | `/export?format=md\|json\|html`，正确 content-type + `teamkit-<room>-<date>.<ext>`；`transcriptJson` 格式 `dsh-teamkit/transcript@1`；HTML 转义单测 |

## 结果

- **完成 60 / 60，无待做项。**
- 相对 0.22.0：**11 个文件，+2,360 / −194 行**（`client.js` 一次增加约 1.8k 行 UI 层）。
- 本地 `npm test`：**64/64 通过**；<host> 远端同版本 **64/64 通过**。
- 双端 md5 一致：`client.js 3677b51c…`、`index.js a948eafb…`、
  `store.js 5d6be0db…`、`package.json e902a38c…`。
- 真浏览器：1600 浅色、900 浅色、900 深色三档截图；实时阶段条/步骤耗时、Toast 进度条与动作、
  搜索历史、Ctrl+F、输入框拖拽、图钉/回应、代码块行号、导出菜单、健康/任务/分析卡均已实测。
- 深色对比度抽查 8–12:1；900px 下右栏按容器宽度隐藏、顶栏标签只留图标、房间条横滚。

## 本轮修复记录（C7）

| 问题 | 根因 | 修复 | 类型 |
|---|---|---|---|
| 房间条出现粗横向滚动条 | `.tk-roomStrip` 用 `scrollbar-width:thin`，溢出时 Chromium 仍绘制轨道 | 改为 `scrollbar-width:none` + `::-webkit-scrollbar{display:none}`，保留滚轮横滚 | 根治 |
| 右栏「N 位 · X ACP」用了全房间 ACP 总数 | `acpTotal` 是跨房间汇总 | 新增 `roomAcp` 只统计当前房间并替换 | 根治 |
| 顶栏新增在线人数后整页白屏 | 首帧 `room` 为 null，直接读 `room.bots` 抛 TypeError | 改为 `((room && room.bots) \|\| []).length`；重新部署后复验 | 根治（真机复现后修复） |
| 图钉/任务 Toast 不可撤销 | Toast 只有文本 | `toast()` 增加 action，图钉支持撤销、建任务支持「去任务板」 | 增强 |

## 未完成/边界

- 无功能项未完成。
- P02 的 ghost/danger 主要在确认删除与次级动作使用；不是全站强制替换旧按钮，旧 `.tk-btn`
  继续承载表单类操作。
- P25 的「构成环」是原生/ACP 双段环 + 徽章，不是按角色类别的多段环。
- P50 的脉冲是顺序节点连线，不是放射状力导向图。