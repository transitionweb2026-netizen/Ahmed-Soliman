import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDictionary } from "@/lib/dictionary";
import { defaultLocale, isLocale, localePath, locales, ogLocale, otherLocale, tr } from "@/lib/i18n";
import { absoluteUrl, breadcrumbSchema } from "@/lib/seo";
import { getSection, getSiteData } from "@/lib/cms/data";
import { getServiceEntries, getServiceEntry, serviceDetailLabels, serviceDetailPath, serviceHref } from "@/lib/services";
import { ServiceDetailBody, ServiceMedia } from "@/components/services/ServiceDetail";
import { JsonLd } from "@/components/seo/JsonLd";
import { Aurora } from "@/components/ui/Aurora";
import { CmsIcon } from "@/components/ui/CmsIcon";
import { GlassButton } from "@/components/ui/GlassButton";
import { Icon } from "@/components/ui/Icon";

/** Every service and treatment, in both languages — the only pages this static-exportable route serves. */
export async function generateStaticParams() {
  const entries = await getServiceEntries();
  return locales.flatMap((locale) => entries.map((entry) => ({ locale, slug: entry.item.slug })));
}

export async function generateMetadata({ params }: PageProps<"/[locale]/services/[slug]">): Promise<Metadata> {
  const { locale, slug } = await params;
  if (!isLocale(locale)) return {};
  const [entry, site] = await Promise.all([getServiceEntry(slug), getSiteData()]);
  if (!entry) return {};

  const title = tr(entry.item.title, locale);
  const description = tr(entry.item.summary, locale) || tr(site.settings.seoDescription, locale);
  const path = serviceDetailPath(slug);
  const languages = Object.fromEntries(locales.map((l) => [l, localePath(l, path)]));
  const image = entry.item.image ? [{ url: entry.item.image, alt: title }] : undefined;

  return {
    title,
    description,
    alternates: {
      canonical: localePath(locale, path),
      languages: { ...languages, "x-default": localePath(defaultLocale, path) },
    },
    openGraph: {
      type: "website",
      url: localePath(locale, path),
      siteName: tr(site.settings.name, locale),
      title,
      description,
      locale: ogLocale[locale],
      alternateLocale: ogLocale[otherLocale(locale)],
      images: image,
    },
    twitter: { card: "summary_large_image", title, description, images: entry.item.image ? [entry.item.image] : undefined },
  };
}

/**
 * A service's or treatment's own page. The Home and Services pages show the
 * same detail in a pop-up (ServiceModalHost) under this page's URL; visiting
 * the URL directly, refreshing or sharing it lands here.
 */
export default async function ServiceDetailPage({ params }: PageProps<"/[locale]/services/[slug]">) {
  const { locale, slug } = await params;
  if (!isLocale(locale)) notFound();
  const [site, entry, servicesSection, treatmentsSection, homeServices] = await Promise.all([
    getSiteData(),
    getServiceEntry(slug),
    getSection("services.services"),
    getSection("services.treatments"),
    getSection("home.services"),
  ]);
  if (!entry) notFound();

  const dict = getDictionary(locale);
  const { item } = entry;
  const title = tr(item.title, locale);
  const servicesLabel = tr(site.nav.find((n) => n.path === "/services")?.label ?? { ar: "", en: "" }, locale) || dict.nav.services;
  const listingHref = localePath(locale, entry.kind === "treatment" ? "/services#treatments" : "/services");
  const eyebrow = tr((entry.kind === "treatment" ? treatmentsSection : servicesSection).eyebrow, locale);
  const backLabel = tr(homeServices.button.label, locale) || servicesLabel;
  const url = `${site.settings.url}${serviceHref(locale, slug)}`;

  const procedureSchema = {
    "@context": "https://schema.org",
    "@type": "MedicalProcedure",
    name: title,
    description: tr(item.description, locale) || tr(item.summary, locale),
    url,
    ...(item.image ? { image: absoluteUrl(site.settings.url, item.image) } : {}),
    inLanguage: locale,
  };

  return (
    <>
      <section className="section-y relative isolate pt-36 lg:pt-40">
        <Aurora className="-end-60 top-0" />
        <Aurora className="-start-60 bottom-1/4" variant="deep" />
        <div className="container-lux max-w-4xl">
          <nav aria-label={dict.common.breadcrumb} className="mb-8" data-reveal="">
            <ol className="flex flex-wrap items-center gap-2 text-sm text-mist/60">
              <li>
                <Link href={localePath(locale)} className="transition-colors hover:text-white">
                  {dict.common.home}
                </Link>
              </li>
              <li className="flex items-center gap-2">
                <Icon name="chevron" size={14} className="text-brand rtl:-scale-x-100" />
                <Link href={localePath(locale, "/services")} className="transition-colors hover:text-white">
                  {servicesLabel}
                </Link>
              </li>
              <li className="flex items-center gap-2">
                <Icon name="chevron" size={14} className="text-brand rtl:-scale-x-100" />
                <span aria-current="page" className="text-brand-light">
                  {title}
                </span>
              </li>
            </ol>
          </nav>

          <div data-reveal="" className="flex items-center gap-4">
            <span className="glass-chip h-14 w-14 shrink-0 rounded-2xl">
              <CmsIcon icon={item.icon} url={item.iconUrl} size={26} />
            </span>
            {eyebrow && <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-light rtl:tracking-normal">{eyebrow}</p>}
          </div>

          <h1 data-reveal="" className="text-gradient mt-6 text-3xl leading-tight sm:text-4xl lg:text-[3.25rem]">
            {title}
          </h1>

          {item.image && (
            <div data-reveal="" className="glass glass-interactive frame-3d mt-10">
              <ServiceMedia entry={entry} locale={locale} sizes="(min-width: 1024px) 880px, 95vw" priority />
            </div>
          )}

          <div data-reveal="" className="mt-10">
            <ServiceDetailBody entry={entry} locale={locale} labels={serviceDetailLabels(dict)} />
          </div>

          <div data-reveal="" className="mt-12">
            <GlassButton href={listingHref} variant="glass" arrow>
              {backLabel}
            </GlassButton>
          </div>
        </div>
      </section>

      <JsonLd
        data={[
          procedureSchema,
          breadcrumbSchema(site.settings.url, [
            { name: dict.common.home, path: localePath(locale) },
            { name: servicesLabel, path: localePath(locale, "/services") },
            { name: title, path: serviceHref(locale, slug) },
          ]),
        ]}
      />
    </>
  );
}
