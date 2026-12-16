import { useEffect, type RefObject } from 'react';

/**
 * Lets a mouse scroll an element by click-and-drag (touch already swipes natively).
 * A drag of more than a few pixels swallows the click that follows, so dragging over
 * a menu card does not add it. With `horizontal`, the mouse wheel also scrolls sideways.
 */
export function useDragScroll(ref: RefObject<HTMLElement | null>, { horizontal = false } = {}) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let startX = 0, startY = 0, left = 0, top = 0, down = false, moved = false;

    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select')) return;
      down = true; moved = false;
      startX = e.clientX; startY = e.clientY; left = el.scrollLeft; top = el.scrollTop;
    };
    const onMove = (e: PointerEvent) => {
      if (!down) return;
      const dx = e.clientX - startX, dy = e.clientY - startY;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 6) return;
      if (!moved) { moved = true; el.classList.add('dragging'); }
      if (horizontal) el.scrollLeft = left - dx;
      else el.scrollTop = top - dy;
    };
    const onUp = () => {
      if (!down) return;
      down = false;
      el.classList.remove('dragging');
    };
    const onClick = (e: MouseEvent) => {
      if (moved) { e.preventDefault(); e.stopPropagation(); moved = false; }
    };
    const onWheel = (e: WheelEvent) => {
      if (!horizontal || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      if (el.scrollWidth <= el.clientWidth) return;
      el.scrollLeft += e.deltaY;
      e.preventDefault();
    };
    el.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    el.addEventListener('click', onClick, true);
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      el.removeEventListener('click', onClick, true);
      el.removeEventListener('wheel', onWheel);
    };
  }, [ref, horizontal]);
}
