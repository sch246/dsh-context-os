# 工作区节点树设计说明（DESIGN · v3 实时树状跳转标尺）

> 本文件记录 `dsh-workspace-node-tree` v3 的定位、核心能力与反方案墓碑。

## 一、定位：超大号、树状化的实时右侧聊天跳转标尺

- **实时单向归属**：节点树只服务当前左侧活跃工作区与当前左侧活跃会话（移除了右侧工作区切换器），左侧切会话时右侧即时清空旧焦点并跟随切换。
- **双向实时联动**：
  - **右 → 左跳转**：点击任意上下文刻度条或容器微块，立即按 `[data-placement-id]` → `[data-context-node]` → `[data-chat-turn]`（含角色匹配）→ 文本预览顺序定位左侧聊天 DOM，平滑 `scrollIntoView({ behavior: 'smooth', block: 'center' })` 并触发 1.2s 柔和呼吸高亮框；点击子代理条目直接切换打开该子会话。
  - **左 → 右追踪**：监听左侧聊天滚动容器与 DOM 变更（`MutationObserver` 防抖 600ms），实时高亮视口中心对应的刻度条，并在新消息流出时立刻投影临时 DOM 刻度 + 后台静默刷新。
- **绝对只读红线**：所有 SQLite 强制 `{ readOnly: true }`；前端展开分组/冻结原件或点击跳转绝不写入底层数据库。

## 二、v3 核心升级

1. **单根竖直总线（Subagent Bus）+ 无滚动条渐隐子代理列表**
   - 当某会话挂载 `>= 2` 个派生子代理/Fork 会话时，不再在画布上画出 20 根重叠橙色虚线，而是收敛为 1 根干净单总线挂件（LR 模式下从主节点右侧/下方挂出，不与横向刻度轨打架；TB 模式下从主节点下方干净缩进挂出）。
   - 项数超出容器最大高度（~218px）时，彻底隐藏原生滚动条（`scrollbar-width: none` / `::-webkit-scrollbar { display: none }`），阻断滚轮冒泡防止误拖画布，并随滚动位置动态应用上下末端渐隐遮罩（`mask-image: linear-gradient(...)`）；顶部 `子代理 · N` 计数标支持一键折叠/展开。
2. **`agy-acp` / 无 SQLite 会话全覆盖（后端 fallback + 前端即时 DOM 投影）**
   - 后端 `src/graph.js` 在找不到 `context.sqlite`（或 `placements` 为空）时，自动只读解压 `session.v4.jsonl.zstd` / `session.jsonl.zstd`，过滤 `<system-reminder>` / `[INTENT-TREE-CONTEXT` 等宿主注入，按真实 `turn` 生成 `user` → 可选 `auto-group`（工具过程组）→ `assistant` 链路，并基于 `mtimeMs + size` 增量缓存，同时支持 `?refresh=1`。
   - 前端在后端未重启或新轮次尚未落盘前，直接投影左侧聊天 DOM 为实时刻度条，零空窗且支持即时双向跳转。
3. **严格区分「折叠 / 分组（仍在上下文）」与「压缩（冻结已移出上下文）」**
   - 后端为每个节点输出明确 `semanticKind`（`'compression'` | `'auto-group'` | `'fold-group'` | `'node'`）、`inActiveModelView`、`frozenCount`、`memberCount`、`turn`、`messageId`。
   - 前端视觉与文案严格分离：
     - **折叠 / 分组**：青蓝实心折角微块（dog-ear 折角），绿色活跃上下文实线贯通，提示「折叠/分组 · 仍在模型上下文」；
     - **压缩组**：紫色双杠胶囊 + 展开后的淡紫虚线冻结原件串，提示「压缩 · 摘要替代，N 条冻结已退出上下文」。
4. **严格跟随左侧会话切换 + 去除工作区切换器**
   - 修正旧版 `fixedSessionId` 优先导致 `keepMounted` 标签页死锁在初始 `tab.sourceSessionId` 的问题，优先订阅实时 `retainedBy.mainView > 0`（叠加 `ctx.sessions` 与 URL 变动监听）；
   - 顶部工具栏用极简只读工作区徽章取代工作区 `<select>` 下拉框。

## 三、局部反方案墓碑

1. **❌ 不在画布上把 20+ 子代理画成 20 条发散虚线分支** — 视觉糊成粗柱子且撑爆画布，统一由单根竖总线 + 无滚动条渐隐列表承载。
2. **❌ 不允许右侧栏切换工作区或死锁初始 `sourceSessionId`** — 右侧栏本质是左侧会话的实时跳转标尺，必须 100% 跟随左侧。
3. **❌ 不混淆「折叠/分组」与「压缩」** — 折叠/分组的成员仍在模型上下文中；只有压缩组的冻结原件已退出模型上下文。
