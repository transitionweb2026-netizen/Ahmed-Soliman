import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/cn";

type LogoProps = {
  href: string;
  name: string;
  tagline?: string;
  compact?: boolean;
  className?: string;
  onClick?: () => void;
};

/** Monogram mark in a glass disc + wordmark. */
export function Logo({ href, name, tagline, compact = false, className, onClick }: LogoProps) {
  return (
    <Link href={href} onClick={onClick} className={cn("group flex items-center gap-3 rounded-full", className)}>
      <span className="glass-chip relative h-11 w-11 shrink-0 rounded-full transition-transform duration-700 ease-(--ease-lux) group-hover:rotate-[8deg]">
        {/* The "AS" mark (public/images/logo-mark.webp, 128 × 82); decorative, the name follows. Same file in the header and footer, so loaded once. */}
        <Image src="/images/logo-mark.webp" alt="" width={128} height={82} loading="eager" className="h-auto w-8" />
      </span>
      {!compact && (
        <span className="flex flex-col leading-tight">
          <span className="font-display text-[1.05rem] font-semibold tracking-wide text-white">{name}</span>
          {/* Wraps under the name until there is room for one line, so it never squeezes the menu. */}
          {tagline && <span className="hidden max-w-[11.5rem] text-[0.7rem] leading-snug text-brand-light/80 sm:block min-[1340px]:max-w-none">{tagline}</span>}
        </span>
      )}
    </Link>
  );
}
