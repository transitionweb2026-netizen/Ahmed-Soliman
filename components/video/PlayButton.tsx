import { cn } from "@/lib/cn";
import { Icon } from "@/components/ui/Icon";

/**
 * Glass play disc with a soft pulsing halo. Decorative — the parent is the button.
 * play-* classes: app/globals.css.
 */
export function PlayButton({ size = "lg" }: { size?: "md" | "lg" }) {
  const lg = size === "lg";
  const box = lg ? "h-24 w-24" : "h-16 w-16";
  return (
    <span aria-hidden="true" className="relative grid place-items-center">
      <span className={cn("play-ring", box)} />
      <span className={cn("play-ring-late", box)} />
      <span className={cn("play-disc", box)}>
        <Icon name="play" size={lg ? 30 : 22} className="translate-x-0.5" />
      </span>
    </span>
  );
}
