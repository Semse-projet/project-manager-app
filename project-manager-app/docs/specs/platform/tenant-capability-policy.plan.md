---
type: plan
feature: "Política de capacidades por tenant (T-02)"
domain: "platform"
spec: "docs/specs/platform/tenant-capability-policy.spec.md"
version: "2.0"
status: "APPROVED"
branch: "claude/pilot-t02-capability-policy-spec"
date: "2026-12-11"
---

# Plan T-02 política de capacidades por tenant

Main inspeccionado: `93ca995921de8d8650a6a5eadd30b37a9b4d1cf2`. Producción sirve ese
SHA en los 4 servicios (deploy por el gate, 10-12-2026 14:24 UTC).

## Constitución y análisis

Diseño ratificado por el propietario (Y1-r4, Y1c, Y9; 9-12-2026 15:02 UTC). El
control vive en el servidor; la UI no es control. Sin esquema ni migración. El
patrón de lista por variable de entorno ya existe (`SEMSE_*_CANARY_TENANT_IDS`).
La lista de capacidades va en código para que cambiarla exija revisión.

## Implementación (por fases, cada una en su PR en borrador)

1. **Fase A, API (S1, S2, S5, S6).** Tests rojos primero. Módulo
   `tenant-capability.ts`, decorador y guard global después de `RbacGuard`.
   Decorar las rutas de la tabla 3.2 del spec. Prueba de inventario de rutas.
   Evento `platform.capability.denied` añadido a `EVENT_CATALOG.md`.
2. **Fase B, fuera de HTTP (S7–S10).** Revalidación en el router de disparo de
   agentes, en el worker (colas y cron), en memoria/conocimiento y en el cálculo
   de `aiQualityScore`.
3. **Fase C, regresión.** Suite completa con la variable vacía; recorrido G0 E2E
   con un tenant restringido sintético.

## Riesgos

- Una ruta del piloto olvidada en la tabla rompe el recorrido: lo detecta AC-02 y
  la prueba E2E del recorrido con tenant restringido.
- `field-ops:*` cubre más que horas: por eso la capacidad va por ruta, no por
  permiso.
- El worker es JavaScript (`.mjs`): la tabla se importa compilada desde la API o
  se duplica con prueba de paridad; se decide en la fase B.

## Escalamiento y recuperación

Reversión = vaciar `SEMSE_CAPABILITY_RESTRICTED_TENANT_IDS` y redesplegar por el
workflow Railway Deploy. Sin datos que deshacer.

## Gates

Spec aprobado → PR en borrador por fase con CI verde → fusión con OK → despliegue
por el gate con OK → activación con OK y tenant creado (G6).
