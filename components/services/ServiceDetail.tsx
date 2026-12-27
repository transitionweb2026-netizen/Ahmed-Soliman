import Image from "next/image";
import { tr, type Locale } from "@/lib/i18n";
import { paragraphs } from "@/lib/cms/types";
import { GlassCard } from "@/components/ui/GlassCard";
import { Icon } from "@/components/ui/Icon";
import type { ServiceDetailLabels, ServiceEntry } from "./types";

/*
 * The detail view of one service or treatment, shared by its own page
 * (app/[locale]/services/[slug]) and by the pop-up that opens over the Home
 * and Services pages (ServiceModalHost). Only CMS fields are shown; nothing
 * here is new copy. No scroll-reveal attributes: inside the pop-up there is
 * no scrolling page to reveal them.
 */

export function BenefitList({ items }: { items: string[] }) {
  return (
    <ul className="grid gap-3">
      {items.map((item) => (
        <li key={item} className="flex items-start gap-3 text-mist/80">
          <span className="glass-chip mt-0.5 h-6 w-6 shrink-0 rounded-md">
            <Icon name="check" size={13} />
          </span>
          <span className="text-sm sm:text-base">{item}</span>
        </li>
      ))}
    </ul>
  );
}

/** The main photo (plus a service's extra photos). Renders nothing when the CMS has no photo. */
export function ServiceMedia({ entry, locale, sizes, priority = false }: { entry: ServiceEntry; locale: Locale; sizes: string; priority?: boolean }) {
  const { item } = entry;
  if (!item.image) return null;
  const gallery = entry.kind === "service" ? (entry.item.gallery ?? []) : [];
  return (
    <div>
      <div className="frame-inner relative aspect-[16/9]">
        <Image
          src={item.image}
          alt={tr(item.title, locale)}
          fill
          sizes={sizes}
          priority={priority}
          // Anchored to the top so heads are never cut (as on the Services page).
          className="object-cover object-top"
        />
        <div aria-hidden="true" className="absolute inset-0 bg-linear-to-t from-ink-950/50 to-transparent" />
      </div>
      {gallery.length > 0 && (
        <ul className="mt-3 grid grid-cols-4 gap-3">
          {gallery.slice(0, 4).map((photo) => (
            <li key={photo} className="glass relative aspect-square overflow-hidden rounded-2xl p-1">
              <span className="frame-inner relative block h-full rounded-xl">
                <Image src={photo} alt="" fill sizes="140px" className="object-cover" />
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Summary, full description, sessions (treatments) and the highlights / benefits list. */
export function ServiceDetailBody({ entry, locale, labels }: { entry: ServiceEntry; locale: Locale; labels: ServiceDetailLabels }) {
  const { item } = entry;
  const summary = tr(item.summary, locale);
  const benefits = tr(item.benefits, locale);
  const sessions = entry.kind === "treatment" ? tr(entry.item.sessions, locale) : "";
  return (
    <div className="flex flex-col gap-6">
      {summary && <p className="text-lg leading-relaxed text-white/90">{summary}</p>}
      {paragraphs(tr(item.description, locale)).map((paragraph, i) => (
        <p key={i} className="text-base leading-loose text-mist/75 sm:text-lg">
          {paragraph}
        </p>
      ))}
      {sessions && (
        <p className="session-chip self-start">
          <Icon name="calendar" size={14} />
          <span className="sr-only">{labels.sessions}: </span>
          {sessions}
        </p>
      )}
      {benefits.length > 0 && (
        <GlassCard tone="soft" className="w-full rounded-2xl p-6">
          <p className="mb-4 text-xs font-semibold uppercase tracking-[0.16em] text-brand-light rtl:tracking-normal">
            {entry.kind === "service" ? labels.serviceBenefits : labels.treatmentBenefits}
          </p>
          <BenefitList items={benefits} />
        </GlassCard>
      )}
    </div>
  );
}
