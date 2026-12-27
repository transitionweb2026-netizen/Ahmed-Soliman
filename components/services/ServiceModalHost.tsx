"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { withoutTrailingSlash, tr, type Locale } from "@/lib/i18n";
import { Modal } from "@/components/ui/Modal";
import { ServiceDetailBody, ServiceMedia } from "./ServiceDetail";
import type { ServiceDetailLabels, ServiceEntry } from "./types";

type HostEntry = {
  /** The item's own page, exactly as linked from its card: "/ar/services/<slug>/". */
  href: string;
  entry: ServiceEntry;
};

type ServiceModalHostProps = {
  entries: HostEntry[];
  locale: Locale;
  labels: ServiceDetailLabels;
  closeLabel: string;
  /** This page's own address, restored when the pop-up was not opened from it (see close()). */
  pageHref: string;
};

/** Marks the history entries this pop-up pushed. */
const HISTORY_KEY = "serviceModal";
/** A pointer that moved further than this between press and release was a drag/swipe, not a click. */
const DRAG_PX = 10;

const samePath = (a: string, b: string) => {
  const clean = (path: string) => {
    try {
      return withoutTrailingSlash(decodeURI(path));
    } catch {
      return withoutTrailingSlash(path);
    }
  };
  return clean(a) === clean(b);
};

/**
 * Service and treatment cards open their detail in a pop-up over the page.
 *
 * Cards stay ordinary links (`<a href data-service-modal>`) to the item's own
 * page, so crawlers, new-tab clicks and direct visits get the full standalone
 * page. A plain left click (or Enter) on one opens the pop-up instead and puts
 * the item's own URL in the address bar with history.pushState, which the
 * Next.js router keeps in sync. Back closes the pop-up, Forward opens it
 * again; the close button, Escape and a click outside go back to this page.
 * Works the same in the static export (no intercepting routes needed).
 */
export function ServiceModalHost({ entries, locale, labels, closeLabel, pageHref }: ServiceModalHostProps) {
  const router = useRouter();
  const [openHref, setOpenHref] = useState<string | null>(null);
  const openRef = useRef(openHref);
  useEffect(() => {
    openRef.current = openHref;
  }, [openHref]);
  /** True once this pop-up pushed the current history entry (so closing is history.back()). */
  const pushed = useRef(false);
  /** The card the pop-up was opened from; focus returns to it. */
  const trigger = useRef<HTMLElement | null>(null);
  const pointerStart = useRef<{ x: number; y: number } | null>(null);

  const findEntry = useCallback((pathname: string) => entries.find((e) => samePath(e.href, pathname)), [entries]);

  const cardFor = (href: string) =>
    [...document.querySelectorAll<HTMLAnchorElement>("a[data-service-modal]")].find((a) => samePath(new URL(a.href).pathname, href)) ?? null;

  const restoreFocus = useCallback(() => {
    const element = trigger.current;
    if (element?.isConnected) requestAnimationFrame(() => element.focus({ preventScroll: true }));
  }, []);

  // This page shown at an item's URL: Back after following a link out of an open
  // pop-up. Open the pop-up again, as the visitor left it.
  useEffect(() => {
    const match = findEntry(window.location.pathname);
    if (match && window.history.state?.[HISTORY_KEY]) {
      pushed.current = true;
      trigger.current = cardFor(match.href);
      setOpenHref(match.href);
    }
  }, [findEntry]);

  // Plain left clicks (and Enter) on a card link open the pop-up.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      pointerStart.current = { x: event.clientX, y: event.clientY };
    };
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.<HTMLAnchorElement>("a[data-service-modal]");
      if (!anchor || (anchor.target && anchor.target !== "_self") || anchor.hasAttribute("download")) return;
      const start = pointerStart.current;
      pointerStart.current = null;
      // event.detail is 0 for keyboard activation; only real pointer clicks can be drags.
      if (start && event.detail > 0 && Math.hypot(event.clientX - start.x, event.clientY - start.y) > DRAG_PX) return;
      const url = new URL(anchor.href);
      if (url.origin !== window.location.origin) return;
      const match = findEntry(url.pathname);
      if (!match) return;
      event.preventDefault();
      trigger.current = anchor;
      window.history.pushState({ [HISTORY_KEY]: match.href }, "", match.href);
      pushed.current = true;
      setOpenHref(match.href);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("click", onClick);
    };
  }, [findEntry]);

  // Back closes the pop-up; Forward opens it again.
  useEffect(() => {
    const onPopState = () => {
      const match = findEntry(window.location.pathname);
      if (match) {
        if (openRef.current !== match.href) trigger.current = cardFor(match.href);
        setOpenHref(match.href);
      } else {
        if (openRef.current) restoreFocus();
        setOpenHref(null);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [findEntry, restoreFocus]);

  // Close button, Escape or a click outside (the dialog has already closed itself).
  const close = useCallback(() => {
    setOpenHref(null);
    restoreFocus();
    if (!findEntry(window.location.pathname)) return;
    if (pushed.current) window.history.back();
    else router.replace(pageHref, { scroll: false });
  }, [findEntry, pageHref, restoreFocus, router]);

  const open = openHref ? entries.find((e) => e.href === openHref) : undefined;
  if (!open) return null;
  const title = tr(open.entry.item.title, locale);

  return (
    <Modal
      open
      onClose={close}
      title={title}
      closeLabel={closeLabel}
      size="lg"
      media={<ServiceMedia entry={open.entry} locale={locale} sizes="(min-width: 640px) 880px, 100vw" />}
    >
      <ServiceDetailBody entry={open.entry} locale={locale} labels={labels} />
    </Modal>
  );
}
