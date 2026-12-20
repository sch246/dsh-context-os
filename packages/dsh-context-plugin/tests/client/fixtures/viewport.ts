// Thin adapter harness mimicking the host ChatViewport.readVisibleTurn DOM lookup shape.
// Scope boundary: verifies ContextFlow emits the expected [data-chat-read-anchors] /
// [data-chat-turn] contract in jsdom. Real host viewport behavior is owned by the DSH engine.
export class ChatViewport {
  private column: HTMLElement | null = null
  private turns: readonly {turn: number}[] = []
  attach(_list: HTMLElement, column: HTMLElement) { this.column = column }
  detach() { this.column = null; this.turns = [] }
  updateTurns(turns: readonly {turn: number}[]) { this.turns = turns }
  readVisibleTurn(): number | null {
    const column = this.column
    const first = this.turns[0]
    if (!column || !first) return null
    const line = column.getBoundingClientRect().top + Math.min(96, column.clientHeight * 0.2)
    const flowContainer = column.querySelector(':scope > [data-slot="conversation.chat.flow"]') ?? column
    let readContainer: Element = flowContainer
    if (flowContainer.children.length === 1) {
      const onlyChild = flowContainer.children[0]!
      if (!onlyChild.hasAttribute('data-chat-turn')) readContainer = onlyChild.querySelector(':scope > [data-chat-read-anchors="true"]') ?? onlyChild
    }
    const rows = readContainer.children
    let low = 0, high = rows.length, reading = first.turn
    while (low < high) {
      const middle = (low + high) >>> 1
      const row = rows[middle]!
      if (row.getBoundingClientRect().top > line) high = middle
      else {
        const value = row.getAttribute('data-chat-turn')
        const turn = value === null ? NaN : Number(value)
        if (Number.isSafeInteger(turn)) reading = turn
        low = middle + 1
      }
    }
    for (let index = low - 1; index >= 0; index--) {
      const value = rows[index]!.getAttribute('data-chat-turn')
      const turn = value === null ? NaN : Number(value)
      if (Number.isSafeInteger(turn)) return turn
    }
    return reading
  }
}
