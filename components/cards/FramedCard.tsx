import Image from "next/image";
import type { ReactNode } from "react";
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
};

/**
 * A glass outer frame holding a raised inner panel — the shared 3D object
 * behind ServiceCard and TreatmentCard. card-* classes: app/globals.css.
 */
export function FramedCard({ image, imageAlt, title, description, icon, iconUrl, index, footer }: FramedCardProps) {
  return (
    <article data-reveal="" style={delay(index * 110)} className="h-full">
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
            <h3 className="text-xl text-white sm:text-[1.35rem]">{title}</h3>
            <p className="copy-sm">{description}</p>
            {footer && <div className="mt-auto pt-3">{footer}</div>}
          </div>

          <span aria-hidden="true" className="card-line" />
        </div>
      </div>
    </article>
  );
}
