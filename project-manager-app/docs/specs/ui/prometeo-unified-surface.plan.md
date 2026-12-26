---
type: plan
feature: "Unificar el panel y el Copilot en un solo Prometeo"
domain: "ui"
spec: "docs/specs/ui/prometeo-unified-surface.spec.md"
version: "2.0"
status: "APPROVED"
branch: "cursor/unify-prometeo-chat-8a25"
date: "2026-12-20"
---

# Plan técnico: un solo Prometeo

## 1. Snapshot de verdad

- `origin/main` SHA: `0eb883603a17bf8463c91afe6bd519c4bfcd721c`
- SHA desplegado API: no consultado (fuera de alcance)
- SHA desplegado Web: no consultado (fuera de alcance)
- Estado de servicios: no consultado
- Estado de migraciones: no aplica
- Flags/allowlists: no aplica
- Drift o deuda previa: `layout.tsx` monta `AgentChatPanel` y `PrometeoCopilot`

## 2. Constitution check

- [x] Spec aprobado antes de código (elección explícita del propietario)
- [x] Tenant/org/ownership y RBAC definidos (sin cambio de backend)
- [x] Evidence/Payment Governance revisados si aplica (acciones mutantes siguen confirmación)
- [x] Audit/events definidos para cambios críticos (sin cambio)
- [x] Tests preceden implementación
- [x] No se expone secreto ni se agrega backend paralelo
- [x] Código, CI, merge, deploy y activación se medirán por separado

## 3. Arquitectura y autoridad

- Fuente de verdad de escritura: sin cambio (API/BFF existentes)
- Superficie canónica: `AgentChatPanel` (tiene el conjunto más amplio de funciones)
- Entrada canónica: mascota de `PrometeoCopilot`, montada por el panel unificado
- `PrometeoCopilot` deja de montarse en el layout; su lógica de contexto, acciones rápidas, misión, timeout y mascota pasa al panel
- Tema: tokens `--bg`, `--surface`, `--raised`, `--ink`, `--muted`, `--border`, `--brand`, `--ok`, `--warn`, `--error`

## 4. Enfoque

1. Tests de fuente que fallen mientras existan dos montajes o el fondo fijo oscuro.
2. Integrar en `AgentChatPanel` la mascota, el contexto del Copilot, las acciones rápidas, la sugerencia de misión, el timeout y el reintento degradado.
3. Sustituir colores fijos del panel y de los subcomponentes del Copilot por tokens.
4. Ocultar Detalles en viewport &lt; 768 px.
5. Catalogar textos de UI es/en.
6. Desmontar `PrometeoCopilot` del layout.
7. Verificar typecheck, tests unitarios de Prometeo y, si el entorno lo permite, el navegador.

## 5. Riesgos

- Tests de fuente que leen `PrometeoCopilot.tsx` hay que redirigirlos al panel unificado sin perder aserciones de comportamiento.
- `agent.color` a veces es `var(--brand)`: no concatenar sufijos hex.
- No tocar plantillas HTML de respuestas salvo lo estrictamente necesario.
