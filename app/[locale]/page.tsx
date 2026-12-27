import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDictionary } from "@/lib/dictionary";
import { isLocale, localePath, resolveHref, tr } from "@/lib/i18n";
import {
  getFaqs,
  getFeaturedVideos,
  getJourney,
  getReasons,
  getReviews,
  getSection,
  getServices,
  getSiteData,
  getStats,
  getTreatments,
} from "@/lib/cms/data";
import { pageMetadata, videoObjectSchema } from "@/lib/seo";
import { sectionVideo } from "@/lib/cms/types";
import { modalEntries, serviceDetailLabels, serviceHref } from "@/lib/services";
import { ServiceModalHost } from "@/components/services/ServiceModalHost";
import { ServiceCard } from "@/components/cards/ServiceCard";
import { TreatmentCard } from "@/components/cards/TreatmentCard";
import { AboutIntro } from "@/components/sections/AboutIntro";
import { CardShowcase } from "@/components/sections/CardShowcase";
import { CmsHero } from "@/components/sections/CmsHero";
import { FeaturedVideos } from "@/components/sections/FeaturedVideos";
import { PatientJourney } from "@/components/sections/PatientJourney";
import { ReviewsFaq } from "@/components/sections/ReviewsFaq";
import { Statistics } from "@/components/sections/Statistics";
import { VideoSection } from "@/components/sections/VideoSection";
import { WhyDoctor } from "@/components/sections/WhyDoctor";
import { JsonLd } from "@/components/seo/JsonLd";

export async function generateMetadata({ params }: PageProps<"/[locale]">): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return pageMetadata(locale, "home");
}

export default async function HomePage({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const dict = getDictionary(locale);

  const [site, stats, services, treatments, journey, reasons, featured, reviews, faqs] = await Promise.all([
    getSiteData(),
    getStats(),
    getServices(),
    getTreatments(),
    getJourney(),
    getReasons(),
    getFeaturedVideos(),
    getReviews(),
    getFaqs(),
  ]);
  const [statsSection, intro, video, servicesSection, treatmentsSection, journeySection, why, featuredSection, reviewsSection, faqSection] =
    await Promise.all(
      ["home.stats", "home.intro", "home.video", "home.services", "home.treatments", "home.journey", "home.why", "home.featured", "home.reviews", "home.faq"].map(
        getSection,
      ),
    );

  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((faq) => ({
      "@type": "Question",
      name: tr(faq.question, locale),
      acceptedAnswer: { "@type": "Answer", text: tr(faq.answer, locale) },
    })),
  };

  // The cards shown below open their detail in a pop-up with the item's own URL.
  const shownServices = services.slice(0, 4);
  const shownTreatments = treatments.slice(0, 4);
  const cardEntries = modalEntries(locale, [
    ...shownServices.map((item) => ({ kind: "service" as const, item })),
    ...shownTreatments.map((item) => ({ kind: "treatment" as const, item })),
  ]);

  // The large cinematic video (section 4) and the featured videos (section 9).
  const videoSchemas = [sectionVideo("home-video", video), ...featured]
    .map((v) => videoObjectSchema(v, locale, site.settings.url))
    .filter((schema) => schema != null);

  return (
    <>
      {/* 1 — Hero */}
      <CmsHero locale={locale} page="home" />

      {/* 2 — Statistics (its own section, below the hero) */}
      {stats.length > 0 && <Statistics locale={locale} stats={stats} label={tr(statsSection.title, locale)} />}

      {/* 3 — About the doctor */}
      <AboutIntro locale={locale} content={intro} doctorName={tr(site.settings.name, locale)} />

      {/* 4 — Large video */}
      <VideoSection locale={locale} content={video} labels={dict.video} />

      {/* 5 — Services preview */}
      {services.length > 0 && (
        <CardShowcase
          id="services-title"
          title={tr(servicesSection.title, locale)}
          subtitle={tr(servicesSection.subtitle, locale)}
          cta={{ label: tr(servicesSection.button.label, locale), href: resolveHref(locale, servicesSection.button.href) }}
        >
          {shownServices.map((service, i) => (
            <ServiceCard key={service.slug} service={service} locale={locale} index={i} href={serviceHref(locale, service.slug)} />
          ))}
        </CardShowcase>
      )}

      {/* 6 — Treatments preview */}
      {treatments.length > 0 && (
        <CardShowcase
          id="treatments-title"
          title={tr(treatmentsSection.title, locale)}
          subtitle={tr(treatmentsSection.subtitle, locale)}
          cta={{ label: tr(treatmentsSection.button.label, locale), href: resolveHref(locale, treatmentsSection.button.href) }}
          auroraSide="start"
        >
          {shownTreatments.map((treatment, i) => (
            <TreatmentCard
              key={treatment.slug}
              treatment={treatment}
              locale={locale}
              index={i}
              sessionsLabel={dict.treatments.sessions}
              href={serviceHref(locale, treatment.slug)}
            />
          ))}
        </CardShowcase>
      )}

      {/* 7 — Patient journey */}
      <PatientJourney locale={locale} steps={journey} content={journeySection} stepLabel={dict.journey.step} />

      {/* 8 — Why Dr. Ahmed Soliman */}
      <WhyDoctor locale={locale} reasons={reasons} badge={stats[0]} content={why} />

      {/* 9 — Featured videos (the "Featured on Home" videos, in display order) */}
      <FeaturedVideos locale={locale} videos={featured} content={featuredSection} videoLabels={dict.video} videosHref={localePath(locale, "/videos")} />

      {/* 10 — Reviews + FAQ */}
      <ReviewsFaq
        locale={locale}
        reviews={reviews}
        faqs={faqs}
        reviewsContent={reviewsSection}
        faqContent={faqSection}
        ratingLabel={dict.reviews.rating}
      />

      {cardEntries.length > 0 && (
        <ServiceModalHost
          entries={cardEntries}
          locale={locale}
          labels={serviceDetailLabels(dict)}
          closeLabel={dict.common.close}
          pageHref={localePath(locale)}
        />
      )}

      {/* 11 — Global CTA is rendered by the layout so it is identical on every page. */}
      {faqs.length > 0 && <JsonLd data={faqSchema} />}
      {videoSchemas.length > 0 && <JsonLd data={videoSchemas} />}
    </>
  );
}
