import type { CSSProperties } from "react";

/**
 * Paleta fija de las páginas públicas del dueño (/owner-review, /owner-invitation).
 *
 * INC-C8-MAIL-001: el tema global de la app es oscuro (`--ink` casi blanco), pero estas páginas
 * pintan sus tarjetas con `var(--panel, #fff)` y `--panel` no existe en el tema: el resultado era
 * texto casi blanco sobre fondo blanco. El dueño abre estas páginas desde un correo, sin cuenta ni
 * preferencia de tema, así que se fija una paleta clara con contraste AA y el azul del correo.
 */
export const OWNER_PAGE_PALETTE: CSSProperties & Record<`--${string}`, string> = {
  "--bg": "#f3f4f6",
  "--panel": "#ffffff",
  "--ink": "#111827",
  "--muted": "#4b5563",
  "--line": "#d1d5db",
  "--accent": "#1f4e79",
  "--soft": "#eef2f7",
  "--warn": "#92400e",
  colorScheme: "light",
  minHeight: "100vh",
  background: "#f3f4f6",
  color: "#111827",
};
