"use client";

import { useEffect } from "react";
import { restoreCotizadorAnchor } from "../../lib/cotizador-anchor";

export function CotizadorAnchor() {
  useEffect(() => restoreCotizadorAnchor(window, document), []);
  return null;
}
