import "server-only";
import { cache } from "react";
import { getServices, getTreatments } from "@/lib/cms/data";
import type { Dictionary } from "@/lib/dictionary";
import { localePath, type Locale } from "@/lib/i18n";
import type { ServiceDetailLabels, ServiceEntry } from "@/components/services/types";

/** A service's or treatment's own page, without the language: "/services/<slug>". */
export function serviceDetailPath(slug: string): string {
  return `/services/${slug}`;
}

/**
 * Every service, then every treatment, as one list: each has its own page at
 * /<locale>/services/<slug>/ (app/[locale]/services/[slug]). Services and
 * treatments share that URL space, so a slug used twice is an error rather
 * than one page silently hiding the other.
 */
export const getServiceEntries = cache(async (): Promise<ServiceEntry[]> => {
  const [services, treatments] = await Promise.all([getServices(), getTreatments()]);
  const entries: ServiceEntry[] = [
    ...services.map((item): ServiceEntry => ({ kind: "service", item })),
    ...treatments.map((item): ServiceEntry => ({ kind: "treatment", item })),
  ].filter((entry) => entry.item.slug);
  const seen = new Set<string>();
  for (const { item } of entries) {
    if (seen.has(item.slug)) {
      throw new Error(`[cms] The URL anchor "${item.slug}" is used by more than one service/treatment. Give each one its own URL anchor in the CMS.`);
    }
    seen.add(item.slug);
  }
  return entries;
});

export async function getServiceEntry(slug: string): Promise<ServiceEntry | undefined> {
  return (await getServiceEntries()).find((entry) => entry.item.slug === slug);
}

/** The item's own page in one language, as cards link to it ("/ar/services/<slug>/" in the static export). */
export function serviceHref(locale: Locale, slug: string): string {
  return localePath(locale, serviceDetailPath(slug));
}

/** What ServiceModalHost needs for the cards on a page: each item with its page URL. */
export function modalEntries(locale: Locale, entries: ServiceEntry[]) {
  return entries.map((entry) => ({ href: serviceHref(locale, entry.item.slug), entry }));
}

/** The interface labels of the detail view, from lib/dictionary.ts. */
export function serviceDetailLabels(dict: Dictionary): ServiceDetailLabels {
  return { serviceBenefits: dict.services.benefits, treatmentBenefits: dict.treatments.benefits, sessions: dict.treatments.sessions };
}
