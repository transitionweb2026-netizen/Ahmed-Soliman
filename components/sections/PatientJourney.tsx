import { formatNumber, tr, type Locale } from "@/lib/i18n";
import { delay } from "@/lib/motion";
import type { JourneyStep } from "@/content/types";
import type { SectionContent } from "@/lib/cms/types";
import { Aurora } from "@/components/ui/Aurora";
import { CmsIcon } from "@/components/ui/CmsIcon";
import { SectionHeader } from "@/components/ui/SectionHeader";

type PatientJourneyProps = {
  locale: Locale;
  steps: JourneyStep[];
  /** CMS block "home.journey" (title). */
  content: SectionContent;
  stepLabel: string;
};

/**
 * Horizontal timeline of glass points joined by a glowing line. Below `lg`
 * it becomes a vertical timeline running along the start edge.
 */
export function PatientJourney({ locale, steps, content, stepLabel }: PatientJourneyProps) {
  if (!steps.length) return null;
  const stepNumber = (n: number) => formatNumber(n, { minimumIntegerDigits: 2 });

  return (
    <section aria-labelledby="journey-title" className="section-y relative isolate overflow-hidden">
      <Aurora className="-start-40 top-1/4" variant="deep" />
      <div className="container-lux">
        <SectionHeader id="journey-title" title={tr(content.title, locale)} />

        <div className="glass glass-soft relative mt-16 rounded-[2.5rem] px-5 py-10 sm:px-10 lg:px-8 lg:py-14">
          <div className="relative">
            {/* Horizontal connector (desktop): track + drawn glowing line */}
            <span aria-hidden="true" className="absolute inset-x-[8.33%] top-9 hidden h-px bg-white/10 lg:block" />
            <span
              aria-hidden="true"
              data-reveal="line"
              style={delay(200)}
              className="flow-light absolute inset-x-[8.33%] top-[2.2rem] hidden h-[3px] rounded-full shadow-[0_0_18px_rgb(72_164_164/0.8)] lg:block"
            />
            {/* Vertical connector (mobile/tablet) */}
            <span aria-hidden="true" className="absolute bottom-9 start-9 top-9 w-px bg-white/10 lg:hidden" />
            <span
              aria-hidden="true"
              data-reveal="line-y"
              className="flow-light-y absolute bottom-9 start-[2.2rem] top-9 w-[3px] rounded-full shadow-[0_0_18px_rgb(72_164_164/0.8)] lg:hidden"
            />

            <ol className="relative grid gap-10 lg:grid-cols-6 lg:gap-4">
            {steps.map((step, i) => (
              <li
                key={step.id}
                data-reveal=""
                style={delay(250 + i * 140)}
                className="group journey-step"
              >
                {/* journey-* classes: app/globals.css */}
                <span className="journey-point">
                  <span aria-hidden="true" className="journey-glow" />
                  <span className="glass glass-strong journey-disc">
                    <CmsIcon icon={step.icon} url={step.iconUrl} size={26} />
                  </span>
                  <span className="journey-num">{stepNumber(i + 1)}</span>
                </span>
                <div className="flex flex-col gap-2 pt-2 lg:pt-0">
                  <p className="journey-label">
                    {stepLabel} {stepNumber(i + 1)}
                  </p>
                  <h3 className="text-lg text-white xl:text-xl">{tr(step.title, locale)}</h3>
                  <p className="copy-sm">{tr(step.text, locale)}</p>
                </div>
              </li>
            ))}
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
}
