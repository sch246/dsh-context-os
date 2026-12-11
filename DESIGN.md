# DSH ContextOS Phase 1 架构与接口设计

## 1. 设计目标与反目标

**目标：**
- 将 DSH 的「工作上下文」从 `session.v4.jsonl` 的 append-only 事件重放模型中解放出来，建立独立、可变、人机同权的上下文工作区。
- 让 **Agent 自己能直接读取、搜索、编辑和整理上下文文件**，同时不破坏 LLM 协议约束（`tool_call` / `tool_result` 配对、Thinking Signature 有效性）。
- 保留独立只读的执行审计日志（`RunTrace`），用于查证、账单、调试与 KV Cache 前缀比对。
- 将对 DSH 上游代码的改动压缩到 1 处可选 `ContextProvider` Seam，确保能平滑跟进上游版本演进。

**反目标（Phase 1 不做）：**
- 不修改 DSH `session.v4` 持久化格式，不触碰 `session-format-v0..v4` 迁移链。
- 不在 Phase 1 强做 2D 画布拖拽与上下文元件求值（归 Phase 3）。
- 不破坏未启用插件时的默认 DSH 行为。

---

## 2. 磁盘文件树布局（Agent 友好持久化）

每个上下文工作区（通常按 DSH `sessionId` 或用户工作区目录映射）对应磁盘上一个可读目录：

```text
<contextRoot>/<workspaceId>/
├── graph.yaml                # 轻量拓扑骨架：nodes 元数据、placements 分叉树、slices、activeCursor
├── nodes/
│   ├── n_<id>.md             # 文本类节点正文（user / assistant / system / summary / note）
│   └── n_<id>.tool.json      # 原子工具交互节点（assistant tool_calls + 对应 tool_results）
└── traces/
    └── run_<id>.json         # 只读执行审计快照（exactRequest、rawStream、usage、contentHashes）
```

### 为什么拆分 `graph.yaml` 与 `nodes/*`？

1. **防上下文爆炸**：`graph.yaml` 保持小而清爽（只存标题、角色、关系、状态、摘要与相对文件路径），Agent 一眼 `read` 完即可掌握全局拓扑，不会被 50KB 的工具输出淹没。
2. **原生文件工具可用**：Agent 可直接对 `nodes/*.md` 执行 `grep`、`read`、`edit` 精简某段长日志或修正一条早期指令，无需发明专用编辑器协议。
3. **热重载 + 强校验防破坏**：每次 `materialize()` 或显式 `reload()` 前检测文件 `mtime` 与内容哈希；重新解析后执行 `validateWorkspace()`：
   - 校验通过 → 平滑更新内存状态；
   - 若手改破坏了 YAML 语法、制造环或引用失联 → **拒绝提交并抛出明确诊断错误，内存保留上一版已知有效快照**，绝不静默丢数据。

---

## 3. 核心数据模型（`packages/context-store`）

### 3.1 内容实体 `ContextNode`（身份独立于位置）

```ts
export type ContextNodeKind =
  | 'system'         // 系统提示词（可设 managed: true 自动跟随 DSH 刷新，或锁定为手工正文）
  | 'runtime-context'// 运行时注入上下文（时间/环境/skill 目录，可透视、可锁定）
  | 'user'           // 用户输入
  | 'assistant'      // 模型纯回复（文本 + 可选 reasoning + 可选 replayState）
  | 'tool-exchange'  // 原子工具调用对：一次 assistant(tool_calls) + 全部对应 tool_results
  | 'summary'        // 总结/折叠节点，通过 sources 指向被替换的原节点 ID
  | 'container'      // 显式容器，按顺序容纳子 placement 或子 node
  | 'file-ref'       // 外部文件活引用（live: 每次 materialize 读磁盘最新；snapshot: 冻结正文）
  | 'note'           // 纯上下文备注/共识片段
```

关键字段：
- `id`: 稳定内容身份，更改标题、文件位置或分支排序不改变 `id`。
- `bodyFile?`: 指向 `nodes/<id>.md` 或 `nodes/<id>.tool.json` 的相对路径；支持短文本直接内联或独立文件。
- `pinned?: boolean`: 钉住高价值节点，自动防爆窗策略优先绕过。
- `sources?: string[]`: 衍生/总结溯源列表（查看来源与可逆展开的依据）。
- `managed?: 'auto' | 'locked'`: 仅用于 `system` / `runtime-context`，`auto` 跟随宿主最新渲染，`locked` 尊重用户/Agent 手改。
- `replayState?` + `replayStateContentHash?`: 记录生成 `replayState`（如 Gemini/Claude thought signature）时的正文哈希；**一旦正文被改（无论经 API 还是直接改磁盘文件），哈希不匹配时物化阶段自动剥离过期签名，防止上游 API 400**。

### 3.2 路线与位置 `Placement`（多根分叉树）

```ts
export interface Placement {
  id: string
  nodeId: string                 // 指向 ContextNode.id（支持多位置引用同一内容）
  parentId: string | null        // 唯一前驱；同一 parentId 下多个子节点自然形成兄弟分支
  omitted?: boolean              // 在当前路线上被屏蔽，不进入模型输入，可一键恢复
  label?: string                 // 可选分支标签
  createdAt: number
}
```

- **任意位置分叉**：在任意 `placementId` 下创建新子 `Placement`，已有后继保留不动，零历史复制。
- **沿前驱链物化**：给定 `cursor = { kind: 'placement', placementId }`，沿 `parentId` 回溯到根再反转，即为当前路线的有序上下文。
- **显式切片 `Slice`**：给定 `cursor = { kind: 'slice', sliceId }`，按 `slice.nodeIds` 显式顺序物化，支持跨分支/跨文件自由拼装无根上下文。

### 3.3 原子工具交换 `ToolExchange`（防协议破坏）

LLM 协议严格要求 `assistant(tool_call)` 与 `tool_result` 一一对应。`tool-exchange` 节点把同一步的：
- `assistantText` / `reasoning` / `replayState`
- `calls: [{ callId, name, arguments }]`
- `results: [{ callId, name, content, isError }]`

绑为单一节点：
- 删/屏蔽节点时整组一起移出，绝不会留下悬空 `tool_call` 或孤立 `tool_result`；
- 瘦身单条大输出时，只替换该 `callId` 的 `result.content`（同时可保留原输出或标记 `pruned`），协议配对始终合法。

### 3.4 人机共享变更原语 `ContextOp`

前端 UI 和 Agent 工具共用同一入口 `store.applyOp(op)`，并自动记录可逆 Undo/Redo 栈：

- `node.create` / `node.edit` / `node.setPinned` / `node.delete`（仅当无引用时允许删除）
- `placement.append` / `placement.branch` / `placement.omit` / `placement.restore` / `placement.move`
- `tool.rewriteResult`（瘦身或重写单条工具结果正文，保持 `callId` 配对）
- `range.fold`（将一段连续 `Placement` 折叠为带 `sources` 的 `summary` 节点，支持 `range.unfold` 可逆展开）
- `slice.create` / `slice.setItems` / `slice.delete`
- `cursor.set`（切换当前活跃游标到任意 `Placement` 或 `Slice`）

---

## 4. 物化输出与 KV Cache 感知（`materialize`）

```ts
export interface MaterializedItem {
  placementId?: string
  nodeId: string
  kind: ContextNodeKind
  contentHash: string           // 稳定 SHA-256，用于 KV 前缀比对
  estimatedTokens: number       // 轻量逐节点估算，供前端 Budget Bar 与 Agent context_map 使用
  messages: CanonicalMessage[]  // 该节点展开出的 0..N 条标准 LLM 消息
  signatureStripped?: boolean   // 是否因人工/Agent 修改正文自动剥离了过期思考签名
}

export interface MaterializedContext {
  cursor: ContextCursor
  items: MaterializedItem[]
  messages: CanonicalMessage[]
  totalEstimatedTokens: number
  prefixHashes: string[]        // 按消息顺序的累积前缀哈希
}
```

结合 `RunTraceStore.latestHashesFor(workspaceId)`，计算 `diffKvPrefix(previousHashes, currentHashes)`：
- `reusableMessages`: 可复用前缀消息数
- `reusableTokens`: 可复用 token 估算
- `invalidatedFromIndex`: 首个分叉/变动的消息下标（`null` 表示完全追加命中）
- `invalidatedTokens`: 失效后缀 token 估算

---

## 5. 只读执行审计库（`packages/run-trace`）

每次真实发起模型调用落一条不可变记录 `traces/run_<timestamp>_<id>.json`：
- `runId`, `workspaceId`, `cursor`, `startedAt`, `finishedAt`
- `provider`, `model`, `reasoningEffort?`
- `request`: 物化后的精确 `messages`、`tools` 名称清单、`prefixHashes`
- `response`: 最终 `assistant` 内容、原始流事件（可选精简）、`usage`、`finishReason`、`error?`
- `producedNodeIds`: 本次运行在 `ContextStore` 中新创建的节点 ID

---

## 6. 分期落地与验收

| 阶段 | 交付范围 | 验收标准 |
|---|---|---|
| **Phase 1A（当前）** | `packages/context-store` + `packages/run-trace` + 核心机械校验测试 | ① 文件树读写与热重载校验全通；② 任意节点分叉/屏蔽/编辑/折叠展开/Undo 全通；③ 手改磁盘 `.md` 触发思考签名自动剥离；④ 损坏 YAML 拒绝提交且保留旧态；⑤ KV Prefix Diff 精确计算 |
| **Phase 1B** | DSH `agent-loop` 极薄 `ContextProvider` Seam + `dsh-context-plugin` Host 接入（`ctx.remote.context` + `context_*` 工具）+ 独立私有 Home 探针验证 | 在独立探针端口上跑真实对话：改早期 prompt 分叉、删中间报错、手改 `nodes/*.md` 后下一轮模型真实只见新上下文，旧 `RunTrace` 仍可查 |
| **Phase 1C** | `dsh-ui-context` 前端活节点聊天视图（注册到 `conversation.view`） | 真浏览器验证：就地编辑、屏蔽、同屏 `< 1/3 >` 分支切换、Context Budget Bar、KV 失效提示与 RunTrace 抽屉 |
| **Phase 2 / 3** | 智能上下文治理策略 + 右侧栏 2D Context Graph & 切片联动 | 拖拽子树、跨分支活引用、无根切片组装与模型自主折叠闭环 |
