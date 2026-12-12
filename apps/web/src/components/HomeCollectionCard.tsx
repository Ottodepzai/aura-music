import { Disc3, Play } from 'lucide-react';
import type { AppLanguage } from '../utils/i18n';
import { tx } from '../utils/i18n';
import './HomeCollections.css';

export function HomeCollectionCard({ title, subtitle, signal, cover, language, onOpen, onPlay, href, wide = false, busy = false }: {
  title: string;
  subtitle: string;
  signal?: string;
  cover?: string;
  language: AppLanguage;
  onOpen?: () => void;
  onPlay?: () => void;
  href?: string;
  wide?: boolean;
  busy?: boolean;
}) {
  const artwork = (
    <>
      <span className={`relative grid w-full place-items-center overflow-hidden rounded-lg bg-[#202025] text-zinc-500 ${wide ? 'aspect-video' : 'aspect-square'}`}>
        {cover ? <img src={cover} alt="" loading="lazy" decoding="async"
          className="size-full object-cover motion-safe:transition-transform motion-safe:duration-200 motion-safe:group-hover/card:scale-[1.035]" />
          : <Disc3 size={34} aria-hidden />}
        {signal && <span className="absolute bottom-2 left-2 rounded-md bg-black/85 px-1.5 py-1 text-[10px] leading-none font-bold text-white">{signal}</span>}
      </span>
      <span className="mt-2 block truncate text-sm font-semibold leading-tight text-white" title={title}>{title}</span>
      {subtitle && <span className="mt-1 block truncate text-xs text-zinc-400">{subtitle}</span>}
    </>
  );
  const buttonClass = 'block w-full rounded-lg text-left focus-visible:outline focus-visible:outline-teal-200';
  return (
    <li className={`group/card relative shrink-0 rounded-xl p-1.5 hover:bg-white/6 sm:p-2 ${wide
      ? 'w-[min(72vw,17.5rem)] group-data-[expanded=true]/shelf:w-auto'
      : 'w-[8.3rem] sm:w-[10.25rem] group-data-[expanded=true]/shelf:w-auto'}`}>
      {href ? <a className={buttonClass} href={href} target="_blank" rel="noreferrer">{artwork}</a>
        : <button type="button" className={buttonClass} disabled={busy} onClick={onOpen ?? onPlay}>{artwork}</button>}
      {onPlay && (onOpen || href) && (
        <button type="button" disabled={busy} onClick={onPlay}
          aria-label={tx(language, `Phát ${title}`, `Play ${title}`)}
          className="absolute right-3 top-3 grid size-9 place-items-center rounded-full bg-white text-black shadow-lg hover:bg-teal-100 focus-visible:outline focus-visible:outline-teal-200 sm:opacity-0 sm:group-hover/card:opacity-100 sm:group-focus-within/card:opacity-100 motion-safe:transition-opacity">
          <Play size={15} fill="currentColor" aria-hidden />
        </button>
      )}
    </li>
  );
}
