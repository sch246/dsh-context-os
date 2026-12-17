# 模型交接和压缩占用

这两个补丁分别针对 `dsh-0.2.2-rc.5-contextos-f19e3d0` 的 Agent 与 Web 仪表，可以独立应用。请在匹配版本的 DSH 源码副本中执行以下命令，再构建对应的宿主包和 Web 产物。仅更新 Context OS 插件不会改变宿主的交接判断和底部仪表。

```sh
patchdir=/root/dsh-context-os/patches
git apply --check "$patchdir/dsh-0.2.2-rc.5-model-handoff.patch" "$patchdir/dsh-0.2.2-rc.5-compact-meter.patch"
git apply "$patchdir/dsh-0.2.2-rc.5-model-handoff.patch" "$patchdir/dsh-0.2.2-rc.5-compact-meter.patch"
```

## 模型切换

[模型交接补丁](<dsh-0.2.2-rc.5-model-handoff.patch>) 在宿主 `agent` 配置中增加 `modelSwitchNotice`。默认 `last-request` 保留原行为。设置 `previous-assistant` 会比较当前请求与有效分支上最近一条助手消息的提供方和模型。没有助手回复的失败请求不会改变基准。设置 `off` 可停止生成通知。已有 `agent` 条目时请保留原配置并合并字段。

```yaml
- id: agent
  config:
    modelSwitchNotice: previous-assistant
```

宿主决定是否产生通知。右上角 Context OS 设置里的「上下文注入」决定新通知发往哪里。模型切换、时间提醒、运行环境各自独立。默认沿用宿主行为。仅用户模式显示当前轮的临时提示，不写入模型历史。仅模型模式在 Context OS 对话视图隐藏内容，原始日志仍可用于调试。忽略模式不接收该条新注入。设置不会修改旧历史。

## 上下文占用

[仪表补丁](<dsh-0.2.2-rc.5-compact-meter.patch>) 通过可选的 `contextEstimate` 会话接口读取 Context OS 的有效消息预算，加上宿主工具定义的估算。在摘要尚未包含于最新请求前以 `≈` 标记。实时占用优先，估算不参与计费。没有插件提供估算时沿用原有显示。
