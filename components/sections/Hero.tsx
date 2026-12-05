import Image, { getImageProps } from "next/image";
import Link from "next/link";
import { cn } from "@/lib/cn";
import type { Dictionary } from "@/lib/dictionary";
import { isExternalHref, localePath, resolveHref, tr, type Locale } from "@/lib/i18n";
import { delay } from "@/lib/motion";
import type { HeroContent, SocialLink } from "@/lib/cms/types";
import { GlassButton } from "@/components/ui/GlassButton";
import { Icon } from "@/components/ui/Icon";
import { SocialContactBar } from "@/components/ui/SocialContactBar";

type HeroProps = {
  locale: Locale;
  /** Interface labels for the contact bar and scroll cue. */
  labels: Dictionary["hero"];
  /** The page's hero from the CMS (image, texts, buttons, visibility). */
  content: HeroContent;
  socials: SocialLink[];
  phone: { display: string; href: string };
  /** "full" = full-screen (Home, About); "page" = shorter, for inner pages. */
  size?: "full" | "page";
  /** Inner pages show a breadcrumb above the title line. */
  breadcrumb?: { label: string; homeLabel: string; current: string };
};

const COVER_CLASS =
  "object-cover object-center motion-safe:animate-[hero-zoom_18s_var(--ease-lux)_both] md:object-[30%_center] md:rtl:object-[70%_center]";

/**
 * Cover with a separate phone image: the browser downloads only the image for
 * its screen size (art direction with <picture>, sizes from next/image).
 */
function ArtDirectedCover({ desktop, mobile }: { desktop: string; mobile: string }) {
  const common = { alt: "", fill: true, quality: 85, sizes: "100vw" } as const;
  const { srcSet: mobileSrcSet } = getImageProps({ ...common, src: mobile }).props;
  const { srcSet: desktopSrcSet, ...img } = getImageProps({ ...common, src: desktop, loading: "eager", fetchPriority: "high" }).props;
  return (
    <picture>
      <source media="(max-width: 767px)" srcSet={mobileSrcSet} />
      <source media="(min-width: 768px)" srcSet={desktopSrcSet} />
      {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- decorative cover; alt="" comes from getImageProps */}
      <img {...img} className={COVER_CLASS} />
    </picture>
  );
}

/**
 * The single hero used by every page. Only the text (and optionally the cover
 * image and height) changes from page to page.
 */
export function Hero({ locale, labels, content, socials, phone, size = "full", breadcrumb }: HeroProps) {
  if (!content.visible) return null;
  const full = size === "full";
  const buttons = [
    { ...content.primary, variant: "primary" as const },
    { ...content.secondary, variant: "glass" as const },
  ].filter((b) => tr(b.label, locale));

  return (
    <section
      aria-labelledby="hero-title"
      className={cn(
        "relative isolate flex items-center overflow-hidden",
        full ? "min-h-[100svh]" : "min-h-[80svh] lg:min-h-[86svh]",
      )}
    >
      {/* Full-bleed cover, edge to edge. On phones it stays one screen tall (the text continues below it),
          so the photo is not enlarged when the hero grows. */}
      <div aria-hidden="true" className="absolute inset-0 -z-30 overflow-hidden [mask-image:linear-gradient(to_bottom,black_60%,transparent)] max-md:bottom-auto max-md:h-[100svh]">
        {content.mobileImage ? (
          <ArtDirectedCover desktop={content.image} mobile={content.mobileImage} />
        ) : (
          <Image src={content.image} alt="" fill preload quality={85} sizes="100vw" className={COVER_CLASS} />
        )}
      </div>

      {/* Readability + brand light: dark behind the text only, so the photo stays visible.
          Phones: the text sits in the lower part, so only that part is darkened. */}
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-20 bg-linear-to-b from-transparent from-30% via-ink-950/45 to-ink-950/85 [mask-image:linear-gradient(to_bottom,black_60%,transparent)] max-md:bottom-auto max-md:h-[100svh] md:bg-none md:bg-ink-950/15"
      />
      <div aria-hidden="true" className="absolute inset-0 -z-20 hidden [mask-image:linear-gradient(to_bottom,black_60%,transparent)] bg-linear-to-r from-ink-950/85 via-ink-900/30 to-transparent md:block rtl:bg-linear-to-l" />
      <div aria-hidden="true" className="absolute -bottom-40 -start-40 -z-20 h-[36rem] w-[36rem] rounded-full bg-brand/25 blur-3xl" />

      <div
        className={cn(
          // Phones: the text starts below the upper part of the photo, so the doctor's face stays clear.
          "container-lux grid grid-cols-1 gap-10 pt-[40svh] md:pt-36 xl:grid-cols-[minmax(0,1fr)_auto] xl:items-end xl:gap-12",
          full ? "pb-28 lg:pb-32" : "pb-20 lg:pb-24",
        )}
      >
        <div className="flex max-w-xl flex-col items-start gap-6">
          {breadcrumb && (
            <nav aria-label={breadcrumb.label} className="rise" style={delay(40)}>
              <ol className="flex flex-wrap items-center gap-2 text-sm text-mist/60">
                <li>
                  <Link href={localePath(locale)} className="transition-colors hover:text-white">
                    {breadcrumb.homeLabel}
                  </Link>
                </li>
                <li className="flex items-center gap-2">
                  <Icon name="chevron" size={14} className="text-brand rtl:-scale-x-100" />
                  <span aria-current="page" className="text-brand-light">
                    {breadcrumb.current}
                  </span>
                </li>
              </ol>
            </nav>
          )}

          {/* Plain text line (the doctor's title on Home), no pill. */}
          <p className="rise text-sm font-medium text-brand-light sm:text-base" style={delay(100)}>
            {tr(content.eyebrow, locale)}
          </p>

          <h1 id="hero-title" className="flex flex-col gap-4">
            <span style={delay(220)} className="rise hero-name text-gradient text-[2.25rem] leading-[1.05] sm:text-[2.75rem] lg:text-[3.25rem] xl:text-[3.5rem]">
              {tr(content.title, locale)}
            </span>
            <span style={delay(360)} className="rise hero-lead max-w-2xl text-base leading-snug text-mist/85 sm:text-lg lg:text-xl">
              {tr(content.subtitle, locale)}
            </span>
          </h1>

          <div style={delay(500)} className="rise mt-2 flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            {buttons.map((button) => (
              <GlassButton
                key={button.variant}
                href={resolveHref(locale, button.href)}
                external={isExternalHref(button.href)}
                variant={button.variant}
                size="lg"
                icon={button.variant === "primary" ? "calendar" : undefined}
                arrow={button.variant === "glass"}
              >
                {tr(button.label, locale)}
              </GlassButton>
            ))}
          </div>
        </div>

        {/* Social + contact bar on the opposite side */}
        {content.showContactPanel && (
          <div className="rise xl:pb-1.5" style={delay(650)}>
            <SocialContactBar label={labels.panelTitle} callLabel={labels.callUs} socials={socials} phone={phone} />
          </div>
        )}
      </div>

      {full && (
        <div aria-hidden="true" className="absolute bottom-8 start-1/2 hidden -translate-x-1/2 flex-col items-center gap-2 text-[0.65rem] uppercase tracking-[0.3em] text-mist/50 lg:flex rtl:translate-x-1/2">
          <span className="flex h-9 w-5 justify-center rounded-full border border-white/25 pt-1.5">
            <span className="h-1.5 w-1 rounded-full bg-brand-light motion-safe:animate-[scroll-cue_2s_ease-in-out_infinite]" />
          </span>
          {labels.scroll}
        </div>
      )}
    </section>
  );
}
