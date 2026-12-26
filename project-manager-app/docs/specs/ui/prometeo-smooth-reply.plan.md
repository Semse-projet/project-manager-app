---
type: plan
feature: "Mostrar las respuestas de Prometeo sin el parpadeo del revelado falso"
domain: "ui"
spec: "docs/specs/ui/prometeo-smooth-reply.spec.md"
version: "2.0"
status: "APPROVED"
branch: "cursor/prometeo-smooth-reply-89af"
date: "2026-12-20"
---

# Plan técnico: aparición suave de las respuestas de Prometeo

## 1. Snapshot de verdad

- Base: `cursor/prometeo-reply-actions-1a35` @ `a8f7cc79a181bff5fa22b032ec2517beb56f0e60`
- SHA desplegado API: no consultado (fuera de alcance)
- SHA desplegado Web: no consultado (fuera de alcance)
- Estado de servicios: no consultado
- Estado de migraciones: no aplica
- Flags/allowlists: no aplica
- Drift o deuda previa: revelado falso en `useStreamedReply` y bucle `requestAnimationFrame` de scroll mientras `reveal` está activo

## 2. Constitution check

- [x] Spec aprobado antes de código (elección explícita del propietario)
- [x] Tenant/org/ownership y RBAC definidos (sin cambio de backend)
- [x] Evidence/Payment Governance revisados si aplica (sin cambio)
- [x] Audit/events definidos para cambios críticos (sin cambio)
- [x] Tests preceden implementación
- [x] No se expone secreto ni se agrega backend paralelo
- [x] Código, CI, merge, deploy y activación se medirán por separado

## 3. Arquitectura y autoridad

- Contrato de chat: `POST /v1/ai-models/prometeo/chat` (JSON completo; sin cambio)
- Gateway: `AiModelGatewayService.generate()` es petición/respuesta; Ollama usa `stream: false`; DeepSeek/Kimi/GLM no tienen ruta de stream
- Superficie de pintado: `AssistantReply` y el chat unificado
- Autoscroll: `shouldFollowTranscript` en `@semse/shared`
- Móvil: `apps/mobile/src/api/prometeo.ts` (sin cambio)

### Decisión: no streamear en esta mejora

El streaming real no es seguro de extremo a extremo en el código apilado actual:

1. El controlador arma un envelope (HTML saneado con `presentPrometeoReply`, misión, acciones propuestas, citas, enrutado) después de tener el texto completo. Varias respuestas ni siquiera llaman al modelo (planos, informe operativo, guarda de proyecto, gestión de proyectos).
2. Ningún proveedor del gateway emite tokens. Unificar el streaming exigiría tocar los dos orquestadores de SPEC-GTW-001, aún no implementado, y el BFF JSON.
3. Pintar HTML a medias rompería plantillas, tablas y bloques de código. El saneado corre sobre el documento completo.
4. El móvil y otros clientes esperan el mismo POST JSON.

Por eso se quita el revelado falso y se muestra la respuesta completa con una transición corta.

## 4. Datos y migración

- Cambio Prisma: ninguno

## 5. UI

- Quitar `useStreamedReply` / `StreamingAssistantReply` y el flag `reveal`
- Conservar `ThinkingDots` con «Escribiendo…» / «Writing…»
- Añadir `AppearingAssistantReply`: cuerpo completo + fundido/deslizamiento ~180 ms
- `prefers-reduced-motion: reduce`: sin animación
- Quitar el `useEffect` de scroll por fotograma; el efecto existente sobre `messages` basta
- La fila de acciones espera solo a `pending`, no a un revelado

## 6. Validación

- Tests unitarios de contrato de UI y de no-regresión del autoscroll
- `pnpm typecheck` y `pnpm test:unit`
- CI del PR; merge/deploy fuera de esta sesión
