"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import type { Video } from "@/content/types";
import { Icon } from "@/components/ui/Icon";
import { PlayButton } from "./PlayButton";
import { VideoFrame } from "./VideoFrame";

type VideoCardProps = {
  video: Video;
  title: string;
  description?: string;
  labels: { play: string; close: string; unavailable: string };
  style?: CSSProperties;
  /**
   * Where the card links (the Videos page). The card is then a real link for
   * crawlers and new-tab clicks; a plain left click (or Enter) plays the video
   * here in the lightbox instead of navigating. Without it the card is a button.
   */
  href?: string;
};

/** Vertical (9:16) glass video card that opens a lightbox player. */
export function VideoCard({ video, title, description, labels, style, href }: VideoCardProps) {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  // The player takes the video's own shape (landscape or vertical) as soon as the file reports it.
  const [ratio, setRatio] = useState(video.youtubeId ? 16 / 9 : 9 / 16);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (open && dialog && !dialog.open) {
      dialog.showModal();
      document.documentElement.style.overflow = "hidden";
    }
    return () => {
      document.documentElement.style.overflow = "";
    };
  }, [open]);

  return (
    <div data-reveal="" style={style} className="h-full">
      <CardTrigger href={href} onOpen={() => setOpen(true)} label={`${labels.play}: ${title}`}>
        <span className="relative block aspect-[9/16] overflow-hidden rounded-[1.6rem]">
          {video.poster && (
            <Image
              src={video.poster}
              alt=""
              fill
              sizes="(min-width: 1024px) 380px, (min-width: 640px) 33vw, 75vw"
              className="object-cover transition-transform duration-[1.4s] ease-(--ease-lux) group-hover:scale-[1.06]"
            />
          )}
          <span aria-hidden="true" className="absolute inset-0 bg-linear-to-t from-ink-950 via-ink-950/20 to-ink-950/30" />
          {video.duration && (
            <span dir="ltr" className="num-sans glass absolute end-3 top-3 rounded-full px-3 py-1 text-xs tabular-nums text-brand-pale">
              {video.duration}
            </span>
          )}
          <span className="absolute inset-0 grid place-items-center opacity-90 transition-opacity group-hover:opacity-100">
            <PlayButton size="md" />
          </span>
          <span className="absolute inset-x-4 bottom-4 flex flex-col gap-2">
            <span aria-hidden="true" className="h-px w-10 bg-brand-light" />
            <span className="font-display text-[0.95rem] leading-snug text-white sm:text-xl">{title}</span>
          </span>
        </span>
      </CardTrigger>

      {open && (
        <dialog
          ref={dialogRef}
          onClose={() => setOpen(false)}
          onClick={(event) => event.target === dialogRef.current && dialogRef.current?.close()}
          // Implicit for a dialog opened with showModal(); stated for assistive tech that predates it.
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          className="m-auto max-h-none max-w-none bg-transparent p-4 sm:px-16 backdrop:bg-ink-950/80 backdrop:backdrop-blur-lg"
        >
          {/* As wide as the video at its largest size that fits the screen; the title wraps to that width. */}
          <div
            style={{ "--ratio": ratio } as CSSProperties}
            className="relative w-[min(calc(100vw_-_2rem),calc(min(80dvh,46rem)_*_var(--ratio)_+_1rem))] animate-[dialog-in_0.5s_var(--ease-lux)_both] sm:w-[min(calc(100vw_-_9rem),calc(min(80dvh,46rem)_*_var(--ratio)_+_1rem))]"
          >
            <div className="glass rounded-[2rem] p-2">
              <div style={{ aspectRatio: ratio }} className="relative w-full overflow-hidden rounded-[1.6rem] bg-black">
                <VideoFrame video={video} title={title} unavailableLabel={labels.unavailable} sizes="420px" onAspect={setRatio} />
              </div>
            </div>
            <p id={titleId} className="mt-4 text-center font-display text-lg text-white">
              {title}
            </p>
            {description && <p className="mx-auto mt-2 max-w-sm text-center text-sm leading-relaxed text-mist/70">{description}</p>}
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              aria-label={labels.close}
              className="btn btn-glass absolute -end-2 -top-2 h-11 min-h-0 w-11 rounded-full p-0 sm:-end-14 sm:top-0"
            >
              <Icon name="close" size={20} />
            </button>
          </div>
        </dialog>
      )}
    </div>
  );
}

const triggerClass = "group glass glass-interactive block h-full w-full rounded-[2rem] p-2 text-start";

/** The card itself: a link to `href` whose plain left click opens the lightbox, or a plain button. */
function CardTrigger({ href, onOpen, label, children }: { href?: string; onOpen: () => void; label: string; children: ReactNode }) {
  if (!href) {
    return (
      <button type="button" onClick={onOpen} aria-label={label} className={triggerClass} data-tilt>
        {children}
      </button>
    );
  }
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onOpen();
  };
  return (
    <a href={href} onClick={onClick} aria-label={label} className={triggerClass} data-tilt>
      {children}
    </a>
  );
}
