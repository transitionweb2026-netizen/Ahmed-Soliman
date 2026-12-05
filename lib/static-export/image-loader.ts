/*
 * next/image loader for the static export only (next.config.ts sets it when
 * STATIC_EXPORT=1). There is no image server on Hostinger: every width was
 * produced at build time, and this maps each srcset entry to its file.
 * The normal Vercel build keeps the built-in optimizer and never loads this.
 */
import { loaderPath } from "./media-names";

type ImageLoaderProps = { src: string; width: number; quality?: number };

export default function staticImageLoader({ src, width, quality }: ImageLoaderProps): string {
  return loaderPath(src, width, quality);
}
