import { useState, type ReactNode } from 'react'
import { defaultHostUtils, type ChatExtensionHostKit } from '../../../src/client/context-os/host-kit.tsx'
// Thin adapter harness stubs for isolated plugin client tests.
// Scope boundary: these stubs only satisfy the ChatExtensionHostKit seam so ContextOS
// components can mount in jsdom. Do NOT treat tests against these stubs as host UI
// acceptance (real host seam acceptance lives in the DSH engine test runtime).
export const bindControlledDisclosure = (...args: Parameters<typeof defaultHostUtils.bindControlledDisclosure>) => defaultHostUtils.bindControlledDisclosure(...args)
export function MessageIconActions({text, time, clock, onBranch, branchUnavailable, leadingActions, extraActions, trailingActions, usageAction, t, className}: any) {
  const [copied, setCopied] = useState(false)
  const clockEl = time === undefined ? null : <span>{new Date(time).toLocaleTimeString()}</span>
  const controls = <>{clock === 'start' ? clockEl : null}<button type="button" aria-label={t(copied ? 'copied' : 'copy')} onClick={() => {void navigator.clipboard?.writeText(text); setCopied(true)}} />{extraActions}{onBranch !== undefined && <button type="button" aria-label={t('message.branch')} aria-disabled={branchUnavailable || undefined} onClick={branchUnavailable ? undefined : onBranch} />}{clock === 'end' ? <span>{usageAction}{clockEl}</span> : usageAction}{trailingActions}</>
  const hasLeading = leadingActions !== undefined && leadingActions !== null && leadingActions !== false
  return <div data-clock={clock} className={className} data-has-leading-actions={hasLeading ? '' : undefined}>{hasLeading ? <><span>{leadingActions}</span><span>{controls}</span></> : controls}</div>
}
export function CompactionItem({node, title, t, open: controlled, onOpenChange}: any) {
  const [local, setLocal] = useState(false)
  const open = node.summary !== null && (controlled ?? local)
  return <div><button type="button" aria-expanded={open} disabled={node.summary === null} onClick={() => { if(controlled === undefined) setLocal(!open); onOpenChange?.(!open) }}>{title ?? t('message.compaction')}</button>{open && <div>{node.summary}</div>}</div>
}
export function ContextInjectionRow({content, producer, open: controlled, onOpenChange}: any) {
  const [local, setLocal] = useState(false)
  const open = controlled ?? local
  return <div><button type="button" aria-expanded={open} onClick={() => {if(controlled === undefined) setLocal(!open); onOpenChange?.(!open)}}>{producer.label}</button>{open && content.map((block: any, index: number) => <span key={index}>{block.text}</span>)}</div>
}
export function TurnTailNodeView({node, forkAt, leadingTailActions, extraTailActions, trailingTailActions, fallbackUsageAction, tailActionsReveal, t}: any) {
  const data = node.data
  if (data.closing === null) return null
  return <div data-turn-tail={data.turn} data-actions-reveal={tailActionsReveal ?? 'hover'}><MessageIconActions text={data.closing.blocks.map((block: any) => block.text ?? '').join('')} time={data.closing.time} clock="end" onBranch={data.seq > 0 ? () => forkAt(data.seq) : undefined} branchUnavailable={data.branchUnavailable} leadingActions={leadingTailActions} extraActions={extraTailActions} trailingActions={trailingTailActions} usageAction={fallbackUsageAction} t={t} /></div>
}
export function ChatNodeSeat({nodeKey, filteredNode, readingTurn, useChatNode, renderSlot, renderFactorySlot, ...props}: any) {
  const node = filteredNode ?? useChatNode(nodeKey)
  if (!node) return null
  return <div data-chat-node-key={nodeKey} data-chat-turn={readingTurn ?? (typeof node.location?.turn === 'number' ? node.location.turn : node.location?.turn?.turn)}>{renderSlot('conversation.chat.node', {...props, node, renderSlot, renderFactorySlot}, {entryKey: node.kind})}</div>
}
export function RunningStatus() { return <div data-running-status="true">正在运行</div> }
export function PendingSteeringBubble({input}: any) { return <div>{input?.text}</div> }
export const PendingSubmissionBubble = PendingSteeringBubble
export const testHostKit: ChatExtensionHostKit = {
  components: {ChatNodeSeat, CompactionItem, MessageIconActions, RunningStatus, PendingSteeringBubble, PendingSubmissionBubble},
  utils: defaultHostUtils,
  styles: {messageIconActions: {}, messageItem: {}, turnProcessNodeView: {}},
}
