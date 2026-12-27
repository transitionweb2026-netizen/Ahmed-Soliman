import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDictionary } from "@/lib/dictionary";
import { defaultLocale, formatDate, formatNumber, isLocale, localePath, locales, ogLocale, otherLocale, tr } from "@/lib/i18n";
import { articleSchema, breadcrumbSchema } from "@/lib/seo";
import { getArticle, getArticles, getHero, getSiteData } from "@/lib/cms/data";
import { ArticleBody } from "@/components/articles/ArticleBody";
import { JsonLd } from "@/components/seo/JsonLd";
import { Aurora } from "@/components/ui/Aurora";
import { GlassButton } from "@/components/ui/GlassButton";
import { Icon } from "@/components/ui/Icon";

/** Every published article, in both languages — the only pages this static-exportable route serves. */
export async function generateStaticParams() {
  const articles = await getArticles();
  return locales.flatMap((locale) => articles.map((article) => ({ locale, slug: article.slug })));
}

export async function generateMetadata({ params }: PageProps<"/[locale]/articles/[slug]">): Promise<Metadata> {
  const { locale, slug } = await params;
  if (!isLocale(locale)) return {};
  const [article, site] = await Promise.all([getArticle(slug), getSiteData()]);
  if (!article) return {};

  const title = tr(article.title, locale);
  const description = tr(article.excerpt, locale);
  const path = `/articles/${slug}`;
  const languages = Object.fromEntries(locales.map((l) => [l, localePath(l, path)]));

  return {
    title,
    description,
    alternates: {
      canonical: localePath(locale, path),
      languages: { ...languages, "x-default": localePath(defaultLocale, path) },
    },
    openGraph: {
      type: "article",
      url: localePath(locale, path),
      siteName: tr(site.settings.name, locale),
      title,
      description,
      locale: ogLocale[locale],
      alternateLocale: ogLocale[otherLocale(locale)],
      publishedTime: article.date,
      images: article.image ? [{ url: article.image, alt: title }] : undefined,
    },
    twitter: { card: "summary_large_image", title, description, images: article.image ? [article.image] : undefined },
  };
}

/**
 * An article's own page: the full body, server-rendered, with its own URL
 * and metadata — rather than only inside the listing page's client modal.
 */
export default async function ArticleDetailPage({ params }: PageProps<"/[locale]/articles/[slug]">) {
  const { locale, slug } = await params;
  if (!isLocale(locale)) notFound();
  const [site, articlesHero, article] = await Promise.all([getSiteData(), getHero("articles"), getArticle(slug)]);
  if (!article) notFound();

  const dict = getDictionary(locale);
  const labels = dict.articlesPage;
  const title = tr(article.title, locale);
  const articlesTitle = tr(articlesHero.title, locale);
  const author = article.author ? tr(article.author, locale) : "";

  return (
    <>
      <section className="section-y relative isolate pt-36 lg:pt-40">
        <Aurora className="-end-60 top-0" />
        <Aurora className="-start-60 bottom-1/4" variant="deep" />
        <div className="container-lux max-w-3xl">
          <nav aria-label={dict.common.breadcrumb} className="mb-8" data-reveal="">
            <ol className="flex flex-wrap items-center gap-2 text-sm text-mist/60">
              <li>
                <Link href={localePath(locale)} className="transition-colors hover:text-white">
                  {dict.common.home}
                </Link>
              </li>
              <li className="flex items-center gap-2">
                <Icon name="chevron" size={14} className="text-brand rtl:-scale-x-100" />
                <Link href={localePath(locale, "/articles")} className="transition-colors hover:text-white">
                  {articlesTitle}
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

          <p data-reveal="" className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-mist/55">
            <span className="glass rounded-full px-3.5 py-1 font-semibold text-brand-pale">{tr(article.category, locale)}</span>
            <span className="inline-flex items-center gap-1.5">
              <Icon name="calendar" size={14} className="text-brand-light" />
              <time dateTime={article.date}>{formatDate(article.date, locale)}</time>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Icon name="clock" size={14} className="text-brand-light" />
              {formatNumber(article.readMinutes)} {labels.minRead}
            </span>
            {author && (
              <span className="inline-flex items-center gap-1.5">
                <Icon name="user" size={14} className="text-brand-light" />
                {labels.by} {author}
              </span>
            )}
          </p>

          <h1 data-reveal="" className="text-gradient mt-5 text-3xl leading-tight sm:text-4xl lg:text-[3.25rem]">
            {title}
          </h1>

          {article.image && (
            <div data-reveal="" className="glass glass-interactive frame-3d mt-8">
              <div className="frame-inner relative aspect-video">
                <Image src={article.image} alt={title} fill sizes="(min-width: 768px) 750px, 95vw" className="object-cover" priority />
              </div>
            </div>
          )}

          <div data-reveal="" className="mt-10">
            <ArticleBody blocks={article.body[locale]} locale={locale} />
          </div>

          <div data-reveal="" className="mt-12">
            <GlassButton href={localePath(locale, "/articles")} variant="glass" arrow>
              {labels.back}
            </GlassButton>
          </div>
        </div>
      </section>

      <JsonLd
        data={[
          articleSchema(article, locale, site, localePath(locale, `/articles/${slug}`)),
          breadcrumbSchema(site.settings.url, [
            { name: dict.common.home, path: localePath(locale) },
            { name: articlesTitle, path: localePath(locale, "/articles") },
            { name: title, path: localePath(locale, `/articles/${slug}`) },
          ]),
        ]}
      />
    </>
  );
}
