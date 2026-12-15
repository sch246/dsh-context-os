/** Copy owned by the default pin configuration page. */
export const zh = {
  title: '默认钉住规则', advanced: '高级设置', turns: '手动压缩保留的最近轮数', directory: '工作区目录',
  conflict: '检测到 billion-context 时拒绝启用', defaultDirectory: '默认目录', loading: '正在读取配置…',
  directoryHint: '切换目录不会迁移已有会话。',
  handles: '始终显示把手', handlesHint: '关闭后悬停显示。仅在此浏览器立即生效。',
  deleteSkipsPinned: '删除时跳过已钉住的内容',
  description: '自动钉住勾选类型的新消息，已有消息不受影响。',
  system: '系统', user: '用户', context: '上下文注入', reasoning: '思考', assistant: '助手', 'tool-pair': '工具调用与结果',
  save: '保存设置', saving: '正在保存…', saved: '已保存',
  unavailable: '当前插件配置不可编辑', failure: '保存失败，请保留草稿并重试；若配置已被修改，请重新打开此页',
}

export type DefaultPinSettingsKey = keyof typeof zh

/** English copy for the same page. */
export const en: Record<DefaultPinSettingsKey, string> = {
  title: 'Default pin rules', advanced: 'Advanced', turns: 'Recent turns kept after manual compaction', directory: 'Workspace directory',
  conflict: 'Refuse activation alongside billion-context', defaultDirectory: 'Default directory', loading: 'Loading settings…',
  directoryHint: 'Changing the directory does not migrate existing sessions.',
  handles: 'Always show handles', handlesHint: 'Turn off to show on hover. Applies immediately in this browser.',
  deleteSkipsPinned: 'Skip pinned items when deleting',
  description: 'Automatically pin new messages of the selected types. Existing pins are unchanged.',
  system: 'System', user: 'User', context: 'Context injection', reasoning: 'Reasoning', assistant: 'Assistant', 'tool-pair': 'Tool call and result',
  save: 'Save settings', saving: 'Saving…', saved: 'Saved',
  unavailable: 'This plugin configuration cannot be edited', failure: 'Save failed. Keep your draft and retry; if configuration changed, reopen this page.',
}
