"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";

/**
 * Error de una acción (aceptar, enviar, publicar...) que NO debe reemplazar la
 * página. A diferencia de `ErrorState` (fallo de carga), este aviso se muestra
 * encima del contenido para que el usuario conserve lo que escribió y pueda
 * corregir o reintentar sin perder el contexto. Al aparecer se desplaza a la
 * vista, porque la acción suele lanzarse desde más abajo en la página.
 */
export function ActionErrorBanner({
  message,
  onDismiss,
}: {
  message: string | null;
  onDismiss: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (message) ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [message]);
  if (!message) return null;
  return (
    <div
      ref={ref}
      role="alert"
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 10,
        // Deja espacio para la barra superior fija al desplazarse hasta el aviso.
        scrollMarginTop: 104,
        padding: "12px 14px",
        borderRadius: 12,
        border: "1px solid color-mix(in srgb, var(--error) 30%, transparent)",
        background: "color-mix(in srgb, var(--error) 8%, transparent)",
        color: "var(--error)",
        fontSize: 13,
        fontWeight: 600,
      }}
    >
      <span style={{ flex: 1, lineHeight: 1.5 }}>{message}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Cerrar aviso"
        style={{
          display: "inline-grid",
          placeItems: "center",
          width: 28,
          height: 28,
          flexShrink: 0,
          borderRadius: 8,
          border: "none",
          background: "transparent",
          color: "inherit",
          cursor: "pointer",
        }}
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

/** Botón "Reintentar" para acompañar a `ErrorState` cuando falla una carga. */
export function RetryButton({ onRetry, label = "Reintentar" }: { onRetry: () => void; label?: string }) {
  return (
    <button
      type="button"
      onClick={onRetry}
      style={{
        marginLeft: "auto",
        padding: "6px 12px",
        borderRadius: 8,
        border: "1px solid currentColor",
        background: "transparent",
        color: "inherit",
        fontSize: 12,
        fontWeight: 700,
        cursor: "pointer",
        whiteSpace: "nowrap",
      }}
    >
      {label}
    </button>
  );
}
