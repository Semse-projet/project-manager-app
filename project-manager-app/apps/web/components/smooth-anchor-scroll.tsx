"use client";

import { useEffect } from "react";

/**
 * Turns smooth scrolling on only after the initial load. With it set in the
 * markup, opening an anchor URL animated the whole page down to the section.
 */
export function SmoothAnchorScroll() {
  useEffect(() => {
    let timer: number | undefined;
    const enable = () => {
      // Next tick: the browser has already done its initial jump to the anchor.
      timer = window.setTimeout(() => {
        document.documentElement.dataset.smoothScroll = "";
      }, 0);
    };

    if (document.readyState === "complete") enable();
    else window.addEventListener("load", enable, { once: true });

    return () => {
      window.removeEventListener("load", enable);
      window.clearTimeout(timer);
    };
  }, []);

  return null;
}
