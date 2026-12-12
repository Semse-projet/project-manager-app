/**
 * En pantallas angostas el botón de Prometeo vive abajo a la derecha y tapa
 * el enviar de Cronos. Mientras el compositor está abierto, el botón pasa a
 * la izquierda. En escritorio no se mueve.
 */
export function prometeoFabCorner(options: { cronosComposer: boolean; viewportWidth: number }): "left" | "right" {
  if (options.cronosComposer && options.viewportWidth < 768) return "left";
  return "right";
}
