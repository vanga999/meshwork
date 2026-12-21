import { useEffect, useRef, useState, type PointerEvent, type MouseEvent } from 'react'
import { calendarRange } from '../shared/planner.ts'

export function useCalendarRange(open:(range:{day:string; endDay:string})=>void, locked:boolean) {
  const drag = useRef<{id:number; anchor:string; hover?:string; grid:HTMLElement} | null>(null)
  const suppressClick = useRef(false)
  const [preview,setPreview] = useState<ReturnType<typeof calendarRange>>()

  function cancel() {
    drag.current = null
    setPreview(undefined)
  }
  useEffect(() => {
    function escape(e:KeyboardEvent) {
      if (e.key === 'Escape' && drag.current) {
        suppressClick.current = true
        cancel()
      }
    }
    window.addEventListener('keydown',escape)
    window.addEventListener('blur',cancel)
    return () => {
      window.removeEventListener('keydown',escape)
      window.removeEventListener('blur',cancel)
    }
  },[])

  // Pointer capture keeps the release on the original element, even across rows.
  function hit(e:PointerEvent) {
    const cell = document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>('[data-calendar-day]')
    return cell && cell.parentElement === drag.current?.grid ? cell.dataset.calendarDay : undefined
  }

  return (day:string) => ({
    'data-calendar-day':day,
    'data-in-range':preview && day >= preview.day && day <= preview.endDay,
    onPointerDown(e:PointerEvent<HTMLButtonElement>) {
      if (!e.isPrimary || e.button !== 0 || drag.current) return
      suppressClick.current = false
      if (locked) return
      drag.current = {id:e.pointerId,anchor:day,hover:day,grid:e.currentTarget.parentElement!}
      // Preserve the actual double-click target for editing existing entries.
      const target = e.target as Element
      target.setPointerCapture(e.pointerId)
    },
    onPointerMove(e:PointerEvent) {
      if (drag.current?.id !== e.pointerId) return
      const end = hit(e)
      if (end === drag.current.hover) return
      drag.current.hover = end
      const range = end ? calendarRange(drag.current.anchor,end) : undefined
      if (range) suppressClick.current = true
      setPreview(range)
    },
    onPointerUp(e:PointerEvent) {
      if (drag.current?.id !== e.pointerId) return
      const end = hit(e)
      const range = end && calendarRange(drag.current.anchor,end)
      cancel()
      if (!end || range) suppressClick.current = true
      if (range && !locked) open(range)
    },
    onLostPointerCapture(e:PointerEvent) {
      if (drag.current?.id === e.pointerId) cancel()
    },
    onClickCapture(e:MouseEvent) {
      if (suppressClick.current && e.detail) e.stopPropagation()
    },
  })
}
