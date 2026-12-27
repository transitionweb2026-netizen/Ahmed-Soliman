import Image from "next/image";
import { useId, type ReactNode } from "react";
import { delay } from "@/lib/motion";
import { CmsIcon } from "@/components/ui/CmsIcon";
import type { IconName } from "@/components/ui/Icon";

type FramedCardProps = {
  image: string;
  imageAlt: string;
  title: string;
  description: string;
  icon: IconName;
  iconUrl?: string;
  index: number;
  footer?: ReactNode;
  /**
   * The item's own page. The whole card becomes a link to it; on the Home page
   * a plain click opens the same detail in a pop-up instead (ServiceModalHost).
   */
  href?: string;
};

/**
 * A glass outer frame holding a raised inner panel — the shared 3D object
 * behind ServiceCard and TreatmentCard. card-* classes: app/globals.css.
 */
export function FramedCard({ image, imageAlt, title, description, icon, iconUrl, index, footer, href }: FramedCardProps) {
  const titleId = useId();
  const card = (
    <div data-tilt className="group glass glass-interactive frame-3d h-full">
      <div className="frame-inner flex h-full flex-col">
        <div className="relative aspect-[4/3] overflow-hidden">
          {image && (
            <Image
              src={image}
              alt={imageAlt}
              fill
              sizes="(min-width: 1280px) 300px, (min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw"
              className="card-zoom"
            />
          )}
          <div aria-hidden="true" className="card-shade" />
          <span aria-hidden="true" className="glass card-num font-display">
            {String(index + 1).padStart(2, "0")}
          </span>
        </div>

        <div className="card-body">
          <span className="glass-chip card-chip">
            <CmsIcon icon={icon} url={iconUrl} size={22} />
          </span>
          <h3 id={titleId} className="text-xl text-white sm:text-[1.35rem]">
            {title}
          </h3>
          <p className="copy-sm">{description}</p>
          {footer && <div className="mt-auto pt-3">{footer}</div>}
        </div>

        <span aria-hidden="true" className="card-line" />
      </div>
    </div>
  );
  return (
    <article data-reveal="" style={delay(index * 110)} className="h-full">
      {href ? (
        // The link is named by the card's title alone; the rest of the card is its visible preview.
        <a href={href} data-service-modal="" aria-labelledby={titleId} className="block h-full rounded-[2rem]">
          {card}
        </a>
      ) : (
        card
      )}
    </article>
  );
}
