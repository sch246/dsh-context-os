# DSH ContextOS (`dsh-context-os`)

> 状态：`v0.2.0-alpha`（适用 DeepSeek Harness `0.2.2-rc.5`，已完成 Phase ①–⑤）

面向 DeepSeek Harness (DSH) 的 **Context-First（可变上下文优先）** 外部插件集合。它将「发给模型的活上下文」与「只追加的会话历史 / 运行审计」彻底解耦，让人类与 Agent 都能像操作文件系统和分支树一样，直接编辑、分叉、重排、钉住和可逆折叠上下文。

## 核心能力

- **SQLite v3 + Markdown 双层存储与热路径加速**（`packages/context-store`）
  - 拓扑图、分支游标、视图提交（`ViewCommit`）、折叠记录与索引存入 SQLite v3（含 FTS5 全文检索），节点正文同步落盘为可读的 `nodes/*.md` 文件。
  - 支持 Copy-on-Write 自动隔离分叉、跨分支视图版本继承、乐观并发 CAS 校验；内置可重入只读快照批处理、`O(1)` 轨迹计数与 SQLite `commitCursorOnly` 单行 CAS 快路径，状态读取与分支切换提速 10–21×。
- **手风琴二维分支右轨与中↔右双向联动**（`packages/dsh-context-plugin/src/client`）
  - 延续原生 `TurnNavigator` 极简设计语言，以 `10px` 等距微网格呈现「横线（用户消息）+ 居中圆点行（分支点）」，支持静息视口可视范围高亮、双击右轨黑线快速选中对应区间。
  - 双层滚动上限与内部圆点贴边常显（黑线渐隐出界而分支圆点始终显式可见）；折叠块以不占行高的 0 高度横向金线标注真实提交点，悬停时与中栏双向高亮联动。
- **独立居中分支圆点与无闪回切换体验**
  - 分支点作为独立居中的轻盈标点渲染在对话流分叉处（含折叠块横线下方叠加与展开递归落位，保证全局唯一性）。
  - 统一 `BranchSwitchCoordinator` 与通用 `releaseFollowToken` 滚动控制切口：中栏切换钉住当前屏幕纵坐标（触及顶/底边界时 FLIP 平滑跟随），右轨切换自动记忆并恢复各分支阅读位置，告别动画闪回；辅以内存 LRU + `sessionStorage` 会话瞬时水合。
- **A1 原子化编辑、跨分叉保护与细缝交互**
  - 单条用户消息、助手回复、思考过程、工具调用/结果与上下文注入均可原地 WYSIWYG 编辑、插入、分支、钉住（`pin`）或范围删除；细缝操作按钮置于 `1/3`（`↑`）与 `2/3`（`+`/`↓`）并带 500ms 悬停防误触。
  - 范围删除前执行拓扑规划（`planRemoveRange`）：若选区跨越分叉点或被钉住的共享祖先，弹出三键确认（分叉后删除 / 强制影响旁支删除 / 取消），跨压缩块删除时自动展开覆盖源参与校验。
- **原地两级可逆折叠与 `/compact` 接管**
  - 通过原地 `InlineCompressEditor` 对任意连续区间生成带范围防火墙与二级蒸馏纪律的摘要并折叠为 `fold` 块；一级展开优先展示限高可滚动摘要，二级展开钉住原文并联动右轨黑线，随时可无损还原（`range.unfold`）。
  - 通过上游最小切口避让原厂破坏性截断，并将 `/compact`（及 overflow 场景）路由为可逆的分支尾部折叠（默认保留最近 2 轮对话，可配置 `compactKeepRecentTurns`）。
- **只读执行轨迹 `RunTrace`**（`packages/run-trace`）
  - 独立记录每次真实发给模型的请求快照、前缀哈希、工具清单与 token 用量，供审计和排查而不反向绑架上下文编辑。
- **薄切口独立插件架构**
  - 全部 ContextOS 后端逻辑、SQLite 存储与 Web UI（含 CSS Modules 样式）均封装在本仓库内；上游 DSH 仅需两份不含任何业务命名的通用最小切口补丁。

## 仓库结构

```text
packages/
  context-store/        # SQLite v3 + nodes/*.md 存储、拓扑、活跃视图编译、折叠/删除规划
  run-trace/            # 只读执行轨迹记录与查询
  dsh-context-plugin/   # DSH Cordis 插件（Host 后端 + HTTP API + Tools + Web Client UI）
patches/
  agent-loop-seam.md                # 上游双最小切口架构说明
  dsh-0.2.2-rc.5-agent-loop.patch   # 后端切口：agent-loop ContextProvider + compaction-basic 避让/委派
  dsh-0.2.2-rc.5-ui-chat.patch      # 前端切口：ui-chat 通用 uiChatExtensions 注册表与 HostKit
DESIGN.md               # 核心数据模型与接口设计
DESIGN-UI.md            # UI 交互设计说明
```

## 快速开始（接入 DSH `0.2.2-rc.5`）

### 1. 为上游 DSH 应用两份最小补丁

建议在独立 worktree 或隔离副本中操作（详见 [patches/agent-loop-seam.md](patches/agent-loop-seam.md)）：

```bash
cd /path/to/dsh-0.2.2-rc.5

git apply /path/to/dsh-context-os/patches/dsh-0.2.2-rc.5-agent-loop.patch
git apply /path/to/dsh-context-os/patches/dsh-0.2.2-rc.5-ui-chat.patch

./node_modules/.bin/tsc -b \
  packages/core/agent-loop/tsconfig.json \
  packages/compaction/compaction-basic/tsconfig.json \
  packages/client/ui-chat/tsconfig.client.json
pnpm exec tsdown --config-loader native \
  --filter @deepseek-ai/dsh-agent-loop \
  --filter @deepseek-ai/dsh-compaction-basic
pnpm --filter @deepseek-ai/dsh-client-ui-chat run bundle
```

### 2. 构建本插件仓库

```bash
cd /path/to/dsh-context-os
pnpm install
pnpm build
```

### 3. 挂载到 DSH Web Profile

在目标 DSH 实例的 `profiles/web/package.json` 中链接本插件并将其加入 `dsh.profile.bundles`：

```json
{
  "dependencies": {
    "@dsh-external/dsh-context-os": "link:/path/to/dsh-context-os/packages/dsh-context-plugin"
  },
  "dsh": {
    "profile": {
      "bundles": [
        "@dsh-external/dsh-context-os"
      ]
    }
  }
}
```

随后在该 profile 目录下执行 `pnpm install` 并重启 DSH Web 实例即可。未挂载该插件时，已打补丁的 DSH 引擎 100% 保持原厂行为。

## 本地开发与测试

```bash
pnpm typecheck     # 全仓 TypeScript 严格类型检查（含 Node 后端与浏览器端）
pnpm build         # 编译 context-store / run-trace 并打包插件 Host + Client 产物
pnpm test          # 后端与存储单元测试（Node test runner）
pnpm test:client   # 前端交互与投影测试（Vitest + jsdom）
```

> 注：部分与真实宿主集成/旧工作区等价性相关的跳过型测试，在未设置 `DSH_ENGINE_ROOT` 或 `DSH_CONTEXT_OS_LEGACY_FIXTURES_DIR` 时会自动 `skip`，不影响离线测试全绿。

## Roadmap

- [x] **Phase ①–③**：SQLite v3 + Markdown 双层存储、FTS5、A1 原子化操作、WYSIWYG 活上下文流与全局上下文树面板
- [x] **Phase ④**：跨分叉删除规划与弹窗、可逆 `fold` / `unfold` / 原文 peek、钉住项保全、流式三态无缝交接、`/compact` 接管与原厂压缩避让
- [x] **架构插件化（Option B）**：全部 ContextOS 前端 UI 迁回 `@dsh-external/dsh-context-os`，引擎收敛为通用 `uiChatExtensions` Seam
- [x] **Phase ⑤**：手风琴二维分支右轨、独立居中分支圆点与递归落位、原地内联压缩与两级折叠、零闪回切换动画及热路径 10–21× 加速
- [ ] **Phase ⑤-R3 收口**：内联压缩 SSE 流式摘要、复用对话框模型/推理等级选择、钉住项整体单行切换
- [ ] **Phase ⑥**：Agent 平权上下文压缩工具、Barrier 延迟发布与基于上下文压力的预算 nudge

## License

[MIT](./LICENSE)
