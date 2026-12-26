# Análisis: chat móvil nativo de Prometeo

- Spec, plan y tareas cubren layout, historial, i18n, copia, tablas y adjuntos de imagen.
- El contrato de chat ya acepta `threadId`, `history` y `attachments`; no hace falta un endpoint nuevo.
- El selector de PDF/Office queda fuera porque `expo-document-picker` no está en la app y exigiría un módulo nativo nuevo.
- Streaming SSE sigue fuera, igual que en las mejoras web recientes.
