# Análisis: aparición suave de las respuestas de Prometeo

- Spec, plan y tasks coinciden: quitar el revelado falso, mostrar el cuerpo completo, transición corta, autoscroll sin bucle por fotograma, API/móvil intactos.
- Constitución: no toca pagos, tenant ni Prisma.
- Fuera de alcance explícito: streaming SSE, fidelidad PDF/copia, chat móvil nativo.
- Gap inicial: `useStreamedReply` recorta el cuerpo ya recibido a 48–180 caracteres por `requestAnimationFrame`, y el panel hace `scrollTop` en cada fotograma mientras `reveal` está activo.
- Streaming real descartado en este corte: el envelope se arma después del texto completo, los proveedores no streamean, `presentPrometeoReply` sanea el documento entero y el móvil espera JSON.
