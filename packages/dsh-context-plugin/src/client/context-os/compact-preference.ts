import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'

export const collapseCompressionPreview = createSnapshotStore<boolean>(true, {
  persist: { name: 'dsh.context-os.collapseCompressionPreview.v1' },
})

export const compactNotices = createSnapshotStore<boolean>(true, {
  persist: { name: 'dsh.context-os.compactNotices.v1' },
})
