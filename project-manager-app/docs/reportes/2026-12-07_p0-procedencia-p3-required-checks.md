# 2026-12-07 — Incidente P0 de procedencia: P3, CI como check requerido en `main`

## Autorización (constancia)
El dueño aprobó P3 y P4 el 2026-12-07 05:42 UTC (tarjeta de decisión «Sí, ambos») e indicó que todo pase por el gate de GitHub y Railway. Por eso P3 se documenta aquí y viaja en el PR #1239: revisión + CI verde + merge antes de tocar el ruleset. Ficha de autorización: `AUT-P12-P3-01` (formato §9 del registro D01–D10).

## Problema
El ruleset «protect main branch» (id 17513024) exige PR, pero no exige checks: un PR puede fusionarse con CI en rojo o sin terminar (BL-07 / C5). Railway Deploy no despliega sin CI verde, pero el código ya queda en `main`.

## Cambio propuesto (lo aplica el dueño desde la UI tras el merge de este PR)
- Regla `required_status_checks` en el ruleset 17513024:
  - `quality-gates`, `unit-coverage`, `e2e` — app GitHub Actions (integration 15368).
  - `strict_required_status_checks_policy: false` (no exigir rama al día; evita CI duplicado, DEC-CI-001).
- No cambia aprobaciones, bypass, deletion ni non_fast_forward.
- Un agente no puede aplicarlo: el proxy de GitHub devuelve 403 en escrituras a rulesets.

## Evidencia previa
- Ruleset actual: `deletion`, `non_fast_forward`, `pull_request` (0 aprobaciones); sin `required_status_checks`.
- `ci.yml` se dispara en todo `pull_request`, sin filtros de ruta; los 3 jobs no tienen `if` (salvo `pr973-authenticated-qa`, excluido).
- Los 3 checks corrieron y pasaron en los PR #1231, #1229 y #1226.

## Verificación posterior
- El ruleset muestra los 3 checks.
- El siguiente PR muestra «Required» en los 3 y no permite merge hasta que pasen.

## Reversión
Quitar la regla en la UI del ruleset; efecto inmediato.
