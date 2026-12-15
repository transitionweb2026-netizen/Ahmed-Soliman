import Image from "next/image";
import { tr, type Locale } from "@/lib/i18n";
import { delay } from "@/lib/motion";
import type { DetailItem } from "@/content/types";
import { CmsIcon } from "@/components/ui/CmsIcon";
import { Icon } from "@/components/ui/Icon";

type DetailCardProps = {
  item: DetailItem;
  locale: Locale;
  index: number;
  labels: { learnMore: string; highlights: string };
};

/**
 * Framed 3D glass card (technologies, key specialties). Its full detail text
 * is a native <details>/<summary> disclosure, not a client-only modal: the
 * paragraphs and highlights are real server-rendered HTML from the first
 * load, open or not, so they are indexable — only the expand/collapse
 * interaction is deferred to the browser's own, JS-free behaviour.
 */
export function DetailCard({ item, locale, index, labels }: DetailCardProps) {
  const title = tr(item.title, locale);

  return (
    <details id={item.id} data-reveal="" style={delay(index * 110)} className="group/card">
      <summary
        data-tilt
        className="group glass glass-interactive frame-3d block h-full w-full cursor-pointer list-none text-start [&::-webkit-details-marker]:hidden"
      >
        <span className="frame-inner flex h-full flex-col">
          <span className="relative block aspect-[4/3] overflow-hidden">
            {item.image && <Image
              src={item.image}
              alt=""
              fill
              sizes="(min-width: 1280px) 300px, (min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw"
              className="card-zoom"
            />}
            <span aria-hidden="true" className="card-shade" />
          </span>
          {/* card-* classes: app/globals.css */}
          <span className="card-body">
            <span className="glass-chip card-chip">
              <CmsIcon icon={item.icon} url={item.iconUrl} size={22} />
            </span>
            <span className="font-display text-xl text-white sm:text-[1.3rem]">{title}</span>
            <span className="copy-sm">{tr(item.summary, locale)}</span>
            <span className="mt-auto inline-flex items-center gap-2 pt-2 text-sm font-semibold text-brand-light transition-colors group-hover:text-white">
              {labels.learnMore}
              <Icon name="plus" size={15} className="transition-transform duration-500 group-hover:rotate-90 group-open/card:rotate-45" />
            </span>
          </span>
        </span>
      </summary>

      <div className="glass mt-4 flex flex-col gap-4 rounded-[2rem] p-6 text-base leading-loose text-mist/80 sm:p-8">
        {tr(item.details, locale).map((paragraph, i) => (
          <p key={i}>{paragraph}</p>
        ))}
        <div className="mt-2 rounded-2xl bg-white/[0.03] p-5 shadow-[inset_0_0_0_1px_rgb(72_164_164/0.25)]">
          <p className="mb-4 text-xs font-semibold uppercase tracking-[0.16em] text-brand-light rtl:tracking-normal">{labels.highlights}</p>
          <ul className="grid gap-3 sm:grid-cols-2">
            {tr(item.highlights, locale).map((highlight) => (
              <li key={highlight} className="flex items-start gap-3 text-sm text-mist/85">
                <span className="glass-chip mt-0.5 h-6 w-6 shrink-0 rounded-md">
                  <Icon name="check" size={13} />
                </span>
                {highlight}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </details>
  );
}
