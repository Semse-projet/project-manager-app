---
type: tasks
feature: "Política de capacidades por tenant (T-02)"
domain: "platform"
plan: "docs/specs/platform/tenant-capability-policy.plan.md"
version: "2.0"
status: "IN_PROGRESS"
branch: "claude/pilot-t02-capability-policy-spec"
date: "2026-12-11"
---

# Tareas T-02 política de capacidades por tenant

- [x] T-001 Verdad actual en main 93ca9959, spec, plan y tareas en borrador.
- [x] T-002 Aprobación del spec por el propietario (11-12-2026 03:03 UTC).
- [x] T-010 Tests fase A: unitarias del guard, inventario exacto de 61 rutas e integración con Postgres (AC-01, AC-03, AC-06, AC-11, AC-12). AC-02 y AC-05 de extremo a extremo quedan para la fase C.
- [x] T-020 Fase A: módulo, decorador, guard, rutas decoradas, evento en catálogo.
- [x] T-030 Fase B: AgentsRepository (create y recordObservedRun), AgentTriggerRouter (omite sin reintentos), worker antes de ejecutar, 6 entradas de memoria y aiQualityScore (servicio y repositorio). AC-07 con Postgres; AC-08/09/10 con dobles. Los bucles de autonomía usan rutas /v1/ops/loops/* que el guard ya deniega a un tenant restringido.
- [ ] T-040 Fase C: regresión con variable vacía y E2E del recorrido con tenant restringido.
- [ ] T-050 PRs en borrador con CI terminal verde.
- [ ] T-060 Fusión y despliegue (OK aparte).
- [ ] T-070 Activación: crear tenant del piloto y dar valor a la variable (OK aparte, G6).
