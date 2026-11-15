import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Thought } from './api';

function cardStep(scroller: HTMLDivElement) {
  const first = scroller.children[0] as HTMLElement;
  const next = scroller.children[1] as HTMLElement;
  return next.offsetTop - first.offsetTop;
}

export function Feed({ thoughts }: { thoughts: Thought[] }) {
  const [currentId, setCurrentId] = useState(thoughts[0].id);
  const scroller = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const resetting = useRef(false);
  const index = Math.max(0, thoughts.findIndex(t => t.id === currentId));
  const current = thoughts[index];
  const count = thoughts.length;

  const center = () => {
    const el = scroller.current;
    if (!el) return;
    resetting.current = true;
    el.scrollTo({ top: cardStep(el), behavior: 'instant' });
    requestAnimationFrame(() => { resetting.current = false; });
  };
  useLayoutEffect(center, [current.id, count]);
  useEffect(() => {
    const observer = new ResizeObserver(center);
    if (scroller.current) observer.observe(scroller.current);
    return () => { observer.disconnect(); clearTimeout(timer.current); };
  }, []);

  function settle() {
    const el = scroller.current;
    if (!el || resetting.current) return;
    const slot = Math.round(el.scrollTop / cardStep(el));
    if (slot !== 1) {
      const nextIndex = (index + slot - 1 + count) % count;
      if (nextIndex === index) center();
      else setCurrentId(thoughts[nextIndex].id);
    }
  }

  function move(direction: number) {
    const el = scroller.current;
    if (!el) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ top: cardStep(el) * (direction > 0 ? 2 : 0), behavior: reduceMotion ? 'instant' : 'smooth' });
  }

  return <section className="feed-wrap" aria-label="Thought feed">
    <div className="feed" ref={scroller} tabIndex={0} aria-label="Swipe up or use arrow keys for another thought"
      onScroll={() => { if (resetting.current) return; clearTimeout(timer.current); timer.current = setTimeout(settle, 140); }}
      onKeyDown={event => {
        if (event.target !== event.currentTarget) return;
        if (['ArrowDown', 'ArrowUp', ' '].includes(event.key)) { event.preventDefault(); move(event.key === 'ArrowUp' ? -1 : 1); }
      }}>
      {[-1, 0, 1].map(offset => {
        const thought = thoughts[(index + offset + count) % count];
        return <article className="card" key={offset} aria-hidden={offset !== 0}>
          <div className="thought-copy" tabIndex={offset === 0 && thought.text.length > 500 ? 0 : -1}>
            <p>{thought.text}</p>
          </div>
        </article>;
      })}
    </div>
  </section>;
}
