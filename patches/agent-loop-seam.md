# 上游 DSH 最小切口说明（`dsh-0.2.2-rc.5`）

`dsh-context-os` 采用**薄切口 + 外部插件**架构：全部 ContextOS 存储、编译、可逆折叠与 Web 交互 UI 都收敛在本仓库内，上游 DeepSeek Harness（`0.2.2-rc.5`）仅需应用两份通用最小 Seam 补丁。未挂载本插件时，上游行为 100% 保持原厂逻辑，零业务命名耦合。

## 两份最小补丁

| 补丁文件 | 覆盖包 | 职责 |
|---|---|---|
| [`dsh-0.2.2-rc.5-agent-loop.patch`](./dsh-0.2.2-rc.5-agent-loop.patch) | `packages/core/agent-loop`<br>`packages/compaction/{compaction,compaction-basic,command-compact}` | 新增可选 Cordis 服务 `ctx.contextProvider`（`handlesSession` / `materialize` / `onStepCommitted` / `compactSession`），以及 `compaction-basic` 在接管会话上的避让与 `/compact` 委派。 |
| [`dsh-0.2.2-rc.5-ui-chat.patch`](./dsh-0.2.2-rc.5-ui-chat.patch) | `packages/client/ui-chat` | 新增纯通用 Cordis 服务 `ctx.uiChatExtensions`（`ChatExtensionRegistry` + `ChatExtensionHostKit` + `ChatViewExtension`），允许外部插件以 render-prop Wrapper 形式挂载顶部浮动控制栏、自定义上下文流、自定义右侧导航轨（`renderNavigator`）、原始视图过滤与尾随滚动释放（`releaseFollowToken`）。 |

## 1. 后端切口（`agent-loop` + `compaction-basic`）

- **喂料接管**：当 `ctx.get('contextProvider')?.handlesSession(sessionId)` 为真时，模型请求前的消息列表由 `contextProvider.materialize(...)` 编译产出，不再受限于只追加线性会话日志。
- **步级提交**：每一步模型输出与工具结果结算后，回调 `contextProvider.onStepCommitted(...)`，将新内容追加到当前活跃光标并写入只读 `RunTrace`；宿主会话仍保留流式推送、权限审批、子代理与工具调度能力。
- **压缩分流**。宿主按本次选定的模型调用 `contextProvider.resolveCompaction(sessionId, provider, manual)`。旧插件缺少这个方法时沿用 `handlesSession`。
  - `provider` 由插件处理手动压缩和溢出恢复，`native` 沿用宿主摘要。
  - `external` 跳过宿主自动压缩和裁剪。手动命令只在模型未变且队列空闲时提交一条 `/compact`，由代理回复执行结果。
  - `unsupported` 和 `unavailable` 分别提示命令不支持和能力无法确认。ACP 明确给出非空命令列表时检查其中的 `compact`，列表缺失或为空时沿用适配器的默认命令识别。查询失败时停止。

## 2. 前端切口（`ui-chat` 通用扩展注册表）

- `packages/client/ui-chat/src/client/contract/chat-extension.ts` 提供通用的 `uiChatExtensions` Cordis 服务与稳定排序注册表。
- `ChatView` 仅向扩展暴露只读输入与稳定的 `ChatExtensionHostKit`（通用节点容器、折叠/压缩条、消息操作图标、运行态与样式表），不含任何特定业务插件逻辑。
- `@dsh-external/dsh-context-os/client` 在浏览器端通过 `ctx.uiChatExtensions.register(...)` 挂载活上下文视图、原始记录过滤与顶部浮动切换栏。

## 3. 应用与验证步骤

请先在独立 worktree 或隔离引擎副本上操作，不要直接改动正在运行的生产实例：

```bash
cd /path/to/dsh-0.2.2-rc.5

# 1. 应用两份最小补丁
git apply /path/to/dsh-context-os/patches/dsh-0.2.2-rc.5-agent-loop.patch
git apply /path/to/dsh-context-os/patches/dsh-0.2.2-rc.5-ui-chat.patch

# 2. 编译对应 Host 与 Client 包
./node_modules/.bin/tsc -b \
  packages/core/agent-loop/tsconfig.json \
  packages/compaction/command-compact/tsconfig.json \
  packages/compaction/compaction-basic/tsconfig.json \
  packages/client/ui-chat/tsconfig.client.json
pnpm exec tsdown --config-loader native \
  --filter @deepseek-ai/dsh-agent-loop \
  --filter @deepseek-ai/dsh-command-compact \
  --filter @deepseek-ai/dsh-compaction-basic
pnpm --filter @deepseek-ai/dsh-client-ui-chat run bundle
```
