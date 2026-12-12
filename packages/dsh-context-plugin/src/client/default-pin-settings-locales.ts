/** Copy owned by the default pin configuration page. */
export const zh = {
  title: '默认钉住规则',
  description: '按类型钉住新消息。保存后立即生效，不改变已有消息的钉住状态；空列表关闭默认钉住。',
  system: '系统', user: '用户', context: '上下文注入', reasoning: '思考', assistant: '助手', 'tool-pair': '工具调用与结果',
  add: '添加规则', remove: '删除规则', kind: '消息类型', save: '保存规则', saving: '正在保存…', saved: '已保存，新消息将使用这些规则',
  unavailable: '当前插件配置不可编辑', failure: '保存失败，请保留草稿并重试；若配置已被修改，请重新打开此页',
}

export type DefaultPinSettingsKey = keyof typeof zh

/** English copy for the same page. */
export const en: Record<DefaultPinSettingsKey, string> = {
  title: 'Default pin rules',
  description: 'Pin new messages by type. Saved rules apply immediately without changing existing pins. An empty list disables default pins.',
  system: 'System', user: 'User', context: 'Context injection', reasoning: 'Reasoning', assistant: 'Assistant', 'tool-pair': 'Tool call and result',
  add: 'Add rule', remove: 'Remove rule', kind: 'Message type', save: 'Save rules', saving: 'Saving…', saved: 'Saved; new messages will use these rules',
  unavailable: 'This plugin configuration cannot be edited', failure: 'Save failed. Keep your draft and retry; if configuration changed, reopen this page.',
}
