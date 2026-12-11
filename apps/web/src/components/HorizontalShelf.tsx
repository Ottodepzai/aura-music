import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { AppLanguage } from '../utils/i18n';
import { tx } from '../utils/i18n';

export function HorizontalShelf({ title, language, actions, children, className = '', testId, expandable = false }: {
  title: string;
  language: AppLanguage;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  testId?: string;
  expandable?: boolean;
}) {
  const id = useId();
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [limit, setLimit] = useState(0);
  const [position, setPosition] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const canScroll = limit > 1;

  useEffect(() => {
    const scroller = viewport.current;
    const rail = content.current;
    if (!scroller || !rail) return;
    const measure = () => {
      setLimit(Math.max(0, scroller.scrollWidth - scroller.clientWidth));
      setPosition(Math.round(scroller.scrollLeft));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    observer.observe(rail);
    measure();
    return () => observer.disconnect();
  }, []);

  function step(direction: 1 | -1) {
    const scroller = viewport.current;
    if (!scroller) return;
    scroller.scrollBy({
      left: direction * Math.max(180, scroller.clientWidth * 0.85),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }

  const buttonClass = 'grid size-8 place-items-center rounded-full border border-white/12 bg-white/[0.04] text-zinc-200 hover:bg-white/10 disabled:cursor-default disabled:opacity-35 disabled:hover:bg-white/[0.04]';

  return (
    <section className={`group/shelf ${className}`} data-expanded={expanded} data-testid={testId} aria-labelledby={id}>
      <div className="mb-3 flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h3 id={id} className="font-display text-lg leading-tight font-bold text-white sm:text-xl">{title}</h3>
        <div className="flex flex-wrap items-center gap-1.5">
          {actions}
          {expandable && (canScroll || expanded) && (
            <button type="button" aria-expanded={expanded} aria-controls={`${id}-rail`}
              className="rounded-lg px-2 py-1.5 text-xs font-semibold text-zinc-300 hover:bg-white/10 hover:text-white"
              onClick={() => setExpanded(!expanded)}>
              {expanded ? tx(language, 'Thu gọn', 'Show less') : tx(language, 'Xem tất cả', 'Show all')}
            </button>
          )}
          {canScroll && !expanded && (
            <>
              <button type="button" aria-label={tx(language, `Xem trước · ${title}`, `Previous · ${title}`)}
                aria-controls={`${id}-rail`} className={buttonClass} disabled={position <= 1} onClick={() => step(-1)}>
                <ChevronLeft size={16} aria-hidden />
              </button>
              <button type="button" aria-label={tx(language, `Xem thêm · ${title}`, `Next · ${title}`)}
                aria-controls={`${id}-rail`} className={buttonClass} disabled={position >= limit - 1} onClick={() => step(1)}>
                <ChevronRight size={16} aria-hidden />
              </button>
            </>
          )}
        </div>
      </div>
      <div id={`${id}-rail`} ref={viewport} onScroll={(event) => setPosition(Math.round(event.currentTarget.scrollLeft))}
        className="no-scrollbar overflow-x-auto overscroll-x-contain">
        <div ref={content} className={expanded ? 'w-full pb-1' : 'w-max min-w-full pb-1'}>{children}</div>
      </div>
      {canScroll && !expanded && (
        <input type="range" min={0} max={limit} step={1} value={Math.min(position, limit)}
          className="mt-2 block h-4 w-full cursor-ew-resize accent-teal-300"
          aria-label={tx(language, `Cuộn ngang · ${title}`, `Scroll · ${title}`)}
          aria-controls={`${id}-rail`}
          onChange={(event) => { if (viewport.current) viewport.current.scrollLeft = event.currentTarget.valueAsNumber; }} />
      )}
    </section>
  );
}
