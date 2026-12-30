import { useEffect, useRef, useState, type ReactNode } from 'react'

/** Minimal dismissible popover anchored to its trigger. Closes on outside click or Escape. */
export function Popover({
  trigger,
  children,
  align = 'right',
  title,
}: {
  trigger: (open: boolean, toggle: () => void) => ReactNode
  children: (close: () => void) => ReactNode
  align?: 'left' | 'right'
  title?: string
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="popover-wrap" ref={ref}>
      {trigger(open, () => setOpen((o) => !o))}
      {open && (
        <div className={`popover popover--${align}`} role="dialog">
          {title && <div className="popover__title label-caps">{title}</div>}
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}
