import { tr, type Locale } from "@/lib/i18n";
import type { Treatment } from "@/content/types";
import { Icon } from "@/components/ui/Icon";
import { FramedCard } from "./FramedCard";

type TreatmentCardProps = {
  treatment: Treatment;
  locale: Locale;
  index: number;
  sessionsLabel: string;
  /** The treatment's own page (the card links to it). */
  href?: string;
};

export function TreatmentCard({ treatment, locale, index, sessionsLabel, href }: TreatmentCardProps) {
  const title = tr(treatment.title, locale);
  return (
    <FramedCard
      image={treatment.image}
      imageAlt={title}
      title={title}
      description={tr(treatment.summary, locale)}
      icon={treatment.icon}
      iconUrl={treatment.iconUrl}
      index={index}
      href={href}
      footer={
        <p className="session-chip">
          <Icon name="calendar" size={14} />
          <span className="sr-only">{sessionsLabel}: </span>
          {tr(treatment.sessions, locale)}
        </p>
      }
    />
  );
}
