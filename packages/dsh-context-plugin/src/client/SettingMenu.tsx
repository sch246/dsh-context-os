import { useState } from 'react'
import { Button, IconChevronDownOutlineRegular, Menu } from '@deepseek-ai/dsh-client-ui-primitives'

export function SettingMenu<T extends string>({ label, value, items, onChange, disabled = false }: {
  label: string
  value: T
  items: readonly { id: T; label: string }[]
  onChange: (value: T) => void
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const selected = items.find(item => item.id === value)?.label ?? value
  return <Menu portal compact autoFocus open={open && !disabled} items={items} selectedId={value}
    onClose={() => setOpen(false)} onSelect={id => {
      setOpen(false)
      const item = items.find(item => item.id === id)
      if (item && item.id !== value) onChange(item.id)
    }}
    anchor={<Button size="sm" variant="outline" disabled={disabled} aria-haspopup="menu"
      aria-label={`${label} · ${selected}`} aria-expanded={open && !disabled} onClick={() => setOpen(!open)}>
      {selected}<IconChevronDownOutlineRegular size={14} />
    </Button>} />
}
