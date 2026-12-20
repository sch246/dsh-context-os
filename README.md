# DSH ContextOS (`dsh-context-os`)

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](https://github.com/the-shop/mitnc/blob/main/LICENSE)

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
  - ContextOS 管理的会话用 `/compact` 创建可逆压缩组，默认保留最近 2 轮对话，可配置 `compactKeepRecentTurns`。外部 ACP 会话将命令交给代理，完成状态以代理回复为准。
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
  agent-loop-seam.md                        # 上游最小切口架构说明
  dsh-0.2.2-rc.5-agent-loop.patch           # 后端切口：agent-loop ContextProvider + compaction-basic 避让/委派
  dsh-0.2.2-rc.5-ui-chat.patch              # 前端切口：ui-chat 通用 uiChatExtensions 注册表、HostKit 与 leadingHandle 透传
  dsh-0.2.2-rc.5-ui-leading-handle.patch    # 前端切口：ui-primitives LeadingHandle 与 ui-tool 根调用 leadingHandle
DESIGN.md               # 核心数据模型与接口设计
DESIGN-UI.md            # UI 交互设计说明
```

## 快速开始（接入 DSH `0.2.2-rc.5`）

### 1. 为上游 DSH 应用三份最小补丁

建议在独立 worktree 或隔离副本中操作（详见 [patches/agent-loop-seam.md](patches/agent-loop-seam.md)）：

```bash
cd /path/to/dsh-0.2.2-rc.5

git apply /path/to/dsh-context-os/patches/dsh-0.2.2-rc.5-agent-loop.patch
git apply /path/to/dsh-context-os/patches/dsh-0.2.2-rc.5-ui-chat.patch
git apply /path/to/dsh-context-os/patches/dsh-0.2.2-rc.5-ui-leading-handle.patch

./node_modules/.bin/tsc -b \
  packages/core/agent-loop/tsconfig.json \
  packages/compaction/command-compact/tsconfig.json \
  packages/compaction/compaction-basic/tsconfig.json \
  packages/client/ui-primitives/tsconfig.json \
  packages/client/ui-chat/tsconfig.client.json \
  packages/client/ui-tool/tsconfig.client.json
pnpm exec tsdown --config-loader native \
  --filter @deepseek-ai/dsh-agent-loop \
  --filter @deepseek-ai/dsh-command-compact \
  --filter @deepseek-ai/dsh-compaction-basic \
  --filter @deepseek-ai/dsh-client-ui-primitives
pnpm --filter @deepseek-ai/dsh-client-ui-chat run bundle
pnpm --filter @deepseek-ai/dsh-client-ui-tool run bundle
pnpm --filter ./apps/web run build   # ui-primitives 是 Web shell 静态库，必须重建 shell
```

> 三份补丁需一起应用：插件在支持 `leadingHandle` 的宿主上不再绘制自己的外轨，只装插件而宿主未打补丁会丢失部分把手。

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

## 按范围压缩上下文

已知首尾短 ID 时可直接调用 `context_fold`，也可用 `context_map` 查找方括号里的短 ID。两端须同为顶层项或同一组的直接子项。按当前分支的顺序取闭区间，包含两端和中间全部成员。`minTokens` 和 `tail` 只影响地图显示，筛掉的中间项仍在选区内。压缩单项时两端填相同的 ID。

```json
{"start":"c12","end":"c18","summaryTitle":"讨论结论","summaryText":"保留决定和未解决的问题。"}
```

新接口不再接受 ID 数组。查图后选区发生变化、跨组或穿过用 `context_omit` 隐藏的消息时会拒绝操作。遇到过期或重复的短 ID，请重新查图确认选区。会话末尾追加工具记录不会使原选区失效。可用返回的 `target` 调用 `context_read_frozen` 阅读原文，或用 `context_unfold` 还原。

## 默认钉住规则

默认钉住新建的系统消息、用户消息和压缩组。选区压缩、`context_fold` 和 `/compact` 都遵循这条规则。再次压缩时，钉住的组会保留摘要和仍在上下文中的成员。取消组的钉住后，后续压缩可能冻结整个组，组内钉住的消息也会暂时退出上下文。

未设置 `defaultPinRules` 时，插件使用 `[{ kind: 'system' }, { kind: 'user' }, { kind: 'compression-group' }]`。明确配置的列表保持原样，`[]` 关闭全部默认钉住。已有自定义列表的用户可勾选「压缩组」或加入 `{ kind: 'compression-group' }`。其余可选类型为 `context`（上下文注入）、`reasoning`（思考）、`assistant`、`tool-pair`（同一节点中的工具调用与结果）。钉住助手或工具内容会增加压缩后保留的原文 token。

规则只在创建消息或压缩组时应用，包括首次将历史消息导入新工作区。更改配置不影响已有节点。将鼠标移到会话左上角的小三角，点击纵向菜单底部的齿轮进入 ContextOS 设置。触屏可点按三角展开。插件管理里的同名组件也会打开这份设置。勾选要自动钉住的类型，按需开启「删除时跳过已钉住的内容」，再点击「保存设置」。高级设置仅显示宿主向客户端开放的参数。保存后立即作用于后续新节点，无需重启实例；配置也可在插件 Cordis 条目的 `config` 中指定。

## 把手显示偏好

在 ContextOS 设置中关闭「始终显示把手」后，悬停时才显示把手。默认开启，切换后立即生效。这是浏览器全局 UI 偏好，保存在本地，不写入会话图；仅作用于助手、用户与组的补充把手。隐藏只改变透明度，热区、sticky bridge、点击与菜单仍然可用；触屏设备始终显示。钉住不再让这类把手额外常显。

System Prompt、runtime-context、file-ref 与 note 使用原类型图标作为常显外轨把手，以颜色表示钉住，标题内不重复图标。宿主支持 `leadingHandle` 接口时，思考、上下文/通知和工具根调用通过该接口复用宿主原图标，插件不再叠加外轨；点击折叠展开、Shift 选区、菜单、拖拽和焦点宽限继续由 ContextOS 管理。左外轨菜单优先向左，空间不足时向右回退并限制在视口内；其他菜单维持原方向。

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
- [x] **Phase ⑤-R3 收口**：内联压缩 SSE 流式摘要、显示摘要所用模型/推理等级、钉住项整体单行切换、退役死代码
- [x] **Phase ⑤-R4 去噪**：文案统一「压缩 / 解压 / 钉住」、悬浮 toast、宿主 `leadingHandle` 复用原类型图标作把手、把手显示偏好、默认钉住规则可配置
- [x] **Phase ⑤-R5 压缩即组**：压缩组保留冻结原文，展开只供阅读，不改变模型上下文；解压恢复成员并保留组，普通组可解散。跨分支点时禁止强制压缩。
- [ ] **Phase ⑥**：Agent 平权上下文压缩工具、Barrier 延迟发布与基于上下文压力的预算 nudge

## License

[MITNC-1.0](./LICENSE) (MIT + NO CLAUDE)
