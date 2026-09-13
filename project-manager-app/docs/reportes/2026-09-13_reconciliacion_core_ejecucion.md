# Reconciliación Core: ejecución y estado de entrega

Fecha de corte: 2026-09-13 UTC. Rama: `codex/reconcile-core-20260911`.

Se implementaron los controles acordados tras la auditoría del 11 de septiembre. La rama incorpora `main` hasta `68f27f8aac2a8c7f73e4a38e12da7e3e3db506a9`. Esta entrega no acredita que sus cambios adicionales estén desplegados ni que todas las capacidades del ecosistema estén terminadas.

## Base productiva comprobada

Durante el trabajo, otras ramas incorporaron correcciones P0 (#609), procedencia (#610), dependencias y lockfile (#611–612), y los dos errores de arranque de API (#613). Se conservaron al reconciliar esta rama; no se atribuyen como cambios nuevos de esta entrega.

Railway identifica los cuatro despliegues siguientes como `SUCCESS`, rama `main`, commit completo `68f27f8aac2a8c7f73e4a38e12da7e3e3db506a9`:

| Servicio | Deployment | Creado UTC |
|---|---|---|
| API | `1f55963c-daae-4c3c-871e-f9edea46fcb0` | 2026-09-13 02:39:59 |
| Web | `bc9c3fb2-db1a-4da4-90c5-7a27a93654e5` | 2026-09-13 02:39:59 |
| Worker | `2b850e6b-4e39-4994-a680-b255cf113c73` | 2026-09-13 02:39:58 |
| Vision | `a1087440-f313-4210-89ff-7ac0824ffee3` | 2026-09-13 02:40:00 |

Fuentes: `railway_list_deployments`, proyecto `95ad1b14-d1d9-467d-82d8-5354619ba873`, entorno `d682210a-956a-4508-9c5b-4ca5959278f9`; [commit de main](https://github.com/Semse-projet/project-manager-app/commit/68f27f8aac2a8c7f73e4a38e12da7e3e3db506a9), [CI de main](https://github.com/Semse-projet/project-manager-app/actions/runs/34733205843), [API Integration de main](https://github.com/Semse-projet/project-manager-app/actions/runs/34733205851), [Railway Deploy](https://github.com/Semse-projet/project-manager-app/actions/runs/34733594057), [Production Health Gate](https://github.com/Semse-projet/project-manager-app/actions/runs/34733763611), todos observados como completados con éxito.

Esto resuelve la falta de procedencia GitHub→Railway para esos despliegues actuales. El reporte F01 del 11 de septiembre conserva su valor histórico. No se inspeccionaron el contenido de la DB productiva, sus checksums de migraciones ni un restore de backup. R0 completo sigue abierto por esa evidencia pendiente. Los despliegues de esta tabla fueron realizados por otra vía, no por esta rama.

## Cambios y autoridad de escritura

| Capacidad | Entradas reconciliadas | Autoridad resultante en la rama | Límite pendiente |
|---|---|---|---|
| Liberación de pagos | Payments, payment-governance y auto-release de milestones | `PaymentsService.release` y su repositorio transaccional | Aceptación PostgreSQL, Stripe real y reconciliación de pendientes |
| Evidencia | Evidence, evidence-gateway y adjuntos del browser-agent | `EvidenceService.register`, scope canónico y outbox existente | Canary del almacenamiento, SSE y navegador completos |
| Tiempo | Labor, compatibilidad FieldOps y sus consumidores | `LaborEngineService` mediante `LaborTimeModule`, modelo `TimeEntry` | Aceptación concurrente SQL, recuperación de cola antigua y tiempos offline |
| Identidad | Revisión y verificación | Firma previa; decisión, atestación y usuario dentro de una transacción | PostgreSQL y entrega durable de eventos posteriores al commit |
| Sesiones API | Emisión y autenticación JWT | Sesión persistida activa y roles intersectados con membresía vigente | Revocación extremo a extremo de cookie Web y caché BFF |
| IA restringida | Router, gateway y orquestador | Política común que impide cloud en solicitudes restringidas | Canary con proveedores configurados |
| Live | Sesiones, sweep y webhook | Flag global más tenant explícito; firma sobre bytes originales | Media nativa, permisos de dispositivo y canary real |

No existe una tabla activa `TrackerSession` que esta rama esté migrando: FieldOps ya usaba `TimeEntry`. Se retiraron escritores de negocio duplicados y se mantuvieron las lecturas compatibles y los IDs. El cambio de módulo evita introducir un ciclo Labor→IA→FieldOps.

### Pagos

- La autorización financiera se aplica al actor y a la organización cliente del recurso; otro CLIENT del mismo tenant y un PRO asignado no adquieren ese acceso. OPS_ADMIN conserva su alcance de tenant.
- Contrato firmado, aprobación, evaluación de governance, disputas, escrow, saldo y destinatario preceden al proveedor. Las fachadas dejan de escribir `PaymentTxn` por su cuenta y dejan de inventar un score global de salud.
- El comando persiste una reserva PENDING con clave idempotente estable antes de Stripe. Reutilizar una clave con otro importe o milestone produce conflicto. El saldo reserva pendientes y confirmados, con transacción serializable.
- Un resultado ambiguo del proveedor conserva la reserva. Solo una transacción SUCCEEDED confirma liberación; una liberación parcial no marca el milestone PAID. Los webhooks correlacionan el tipo de operación y no permiten usar una confirmación de depósito para confirmar una liberación.
- No se implementó un ledger contable F5, un outbox financiero completo ni la reconciliación automática de todas las respuestas ambiguas. Parte de la evaluación de governance ocurre antes de la transacción de reserva; su concurrencia con cambios de elegibilidad aún requiere aceptación específica.

### Identidad, privacidad y acceso

La revisión de identidad utiliza compare-and-set sobre la decisión pendiente y una transacción para decisión, firma y usuario. Se impide el bypass directo de `id_document`. Se preservan los casos de fallo de persistencia agregados en main. Los eventos posteriores al commit todavía no tienen entrega durable y las claves históricas de solicitudes de verificación no se migraron para resolver posibles colisiones entre tenants.

Las pruebas de privacidad invocan el gateway y el orquestador reales con adaptadores controlados y comprueban que no se llama a cloud. Las protecciones Agro ya incorporadas por main se conservaron con sus regresiones. La autenticación API comprueba sesión activa y membresía actual; esto no demuestra por sí solo la revocación de una cookie Web que puede volver a obtener un token a través del BFF.

### Evidencia, tiempo y Live

Evidence autoriza el recurso y la relación proyecto/milestone antes de escribir. El browser-agent autoriza antes de subir y adjunta un objeto real; el gateway deja de usar porcentajes heurísticos como prueba de readiness. El SSE autoriza antes de enviar headers y tiene cierre/limpieza. La calidad de imágenes todavía incluye heurísticas; no se presenta como medición validada.

Labor protege el inicio simultáneo y las transiciones con control de concurrencia. La cola Web queda separada por tenant/organización/usuario y las escrituras llevan ese contexto esperado al BFF, que rechaza un cambio de cuenta. Los datos antiguos sin propietario se conservan, no se sincronizan en otra cuenta y muestran un aviso genérico de recuperación. Falta un procedimiento operativo de recuperación supervisada y completar las garantías de duración durante una desconexión prolongada.

Live exige flag global y tenant incluido expresamente; no admite comodín. Se limita el TTL a la vida restante de la sesión. La regresión HTTP usa Nest/Fastify real con `application/json` y `application/webhook+json`, conserva el cuerpo original y rechaza manipulación/firma inválida. No se activó Live ni se implementó el cliente nativo de media.

## Entrega y arranque

Los dos disparadores del workflow de Railway exigen CI exitoso del SHA candidato sobre main y comprueban que sigue siendo main. Se conserva el despliegue por SHA y la comprobación de procedencia incorporados previamente.

El arranque propuesto reemplaza la reparación automática de DB por una verificación de solo lectura: historial completo de migraciones, checksums e introspección de schema. También reemplaza el antiguo `pre-migrate.mjs` para cubrir overrides que sigan invocándolo. No ejecuta baseline, borrados, reapertura de registros, `db push` ni migraciones al arrancar.

**Gate antes de integrar/desplegar:** demostrar que el historial y schema productivos satisfacen ese verificador y que existe recuperación probada. Sin ello la nueva API puede bloquear su arranque. Un CI con una base limpia no demuestra el estado de la DB productiva. No se ejecutó este verificador contra producción durante esta entrega.

Docker Web expone el argumento público de Stripe al build y el CSP admite los orígenes requeridos de Stripe. No se estableció una clave real ni se modificaron variables productivas. Una compilación correcta no demuestra un cobro real.

## Validación reproducible

Entorno local: Node 24.19.0; instalación con Corepack/pnpm 10.33.0 y lockfile congelado. El entorno canónico de CI/Docker es Node 22; no se confunden esos resultados.

| Comprobación | Resultado observado |
|---|---|
| Instalación congelada de API/Web/Worker y dependencias | PASS tras incorporar #612 |
| Build de paquetes y generación Prisma | PASS |
| Build de API | PASS |
| Suite API completa | 2.273 tests: 2.257 PASS, 8 FAIL por `dns_resolution_failed` en SAT-007, 8 SKIP |
| Suite raíz completa | 1.060 tests: 1.045 PASS, 1 FAIL en resolución de `google.com`, 5 SKIP y 9 TODO |
| Build Web Next 15.5.24 | PASS, compilación, tipos y generación de páginas |
| Regresiones enfocadas Core y compatibilidad | 151 tests, 151 PASS, sin fallos ni skips |
| Contrato Prisma estático | PASS: 154 modelos, 129 accessors, sin drift código/schema/migraciones detectado; no es inspección de DB |
| Taxonomía de módulos, Dockerfiles y toolchain | PASS |
| Workflows YAML y sintaxis shell | PASS |
| SDD estricto | PASS: 121 specs, 0 errores y 0 warnings |
| `git diff --check` | PASS |
| PostgreSQL de reconciliación | Pendiente en CI; no ejecutado con SQL local |

Comandos desde `project-manager-app`: `corepack pnpm --filter @semse/api build`, `node apps/api/scripts/run-tests.mjs`, `node --experimental-strip-types --test tests/unit/*.test.mjs tests/unit/*.test.ts`, `corepack pnpm --filter @semse/web build`, `node scripts/verify-prisma-runtime-contract.mjs`, `node scripts/verify-ecosystem-modules.mjs`, `node scripts/spec-validate.mjs --strict`.

CI agrega `SEMSE_RECONCILIATION_DB_TESTS=true node --experimental-strip-types --test apps/api/test/core-reconciliation-integration.test.ts` después de `verify:workspace`. El test solo acepta localhost y las bases de prueba previstas, crea un schema único y lo elimina al finalizar. Verifica reservas de pago simultáneas, un solo timer activo y rollback/competencia de revisiones de identidad con PostgreSQL real. No usa la DB productiva.

## Arquitectura target y pendientes priorizados

Core posee identidad/sesiones y autorización por recurso, pagos, evidencia, tiempo, auditoría/eventos, privacidad IA y controles de entrega. BuildOps y Agro conservan sus reglas de dominio y consumen esos comandos Core. Las futuras herramientas eléctricas deben seguir ese mismo contrato; no se crea otra base de pagos, evidencias o tiempo por vertical.

| Prioridad | Cierre requerido | Evidencia de aceptación |
|---|---|---|
| P0 | Aceptar esta rama con PostgreSQL y CI propios | Checks exitosos del SHA de la rama; no reutilizar CI de main como prueba |
| P0 | Validar DB y recuperación antes del nuevo arranque | Historial/checksums/schema alineados y restore probado, sin reparación automática al boot |
| P0 | Probar pagos reales en entorno controlado | Reintento, concurrencia, respuesta ambigua, webhook, saldo y destinatario sin doble efecto |
| P1 | Cerrar revocación Web/BFF | Cookie/caché/token tras revocación y cambio de membresía |
| P1 | Completar continuidad offline | Recuperación de colas anteriores y duración/replay tras desconexión y cambio de cuenta |
| P1 | Cerrar eventos y claves de identidad | Outbox posterior al commit y tratamiento de claves históricas entre tenants |
| P1 | Canary de Evidence y Live | Objeto real, scope/SSE y dispositivo/media/token/webhook observados |
| P2 | Expandir verticales y ledger F5 | Contratos propios y aceptación de negocio; no declararlos implementados por esta reconciliación |

## Estados independientes

Código del alcance: implementado y comprometido en la rama local. Validación local: ejecutada con los límites anteriores. Publicación de rama/PR: bloqueada por acceso. CI de esta rama: no ejecutado. Merge: no realizado. Deploy de esta rama: no realizado. Activación: no realizada. Cambios de schema: ninguno.

El intento de `git push` terminó sin credenciales de escritura disponibles. La creación del tree mediante la conexión GitHub devolvió HTTP 403, `Resource not accessible by integration`. No se creó rama remota ni PR y no se intentaron vías para eludir esa restricción. El paquete de entrega permite aplicar el mismo contenido sobre la base indicada desde una cuenta con escritura. Después de publicarlo se deben ejecutar los checks propios de la rama, incluido PostgreSQL; el resultado de main no sustituye esa aceptación.

Rollback propuesto: revertir el lote de código revisado y volver a un artefacto previamente comprobado; no ejecutar migraciones inversas ni limpiar datos automáticamente. Los efectos económicos externos y los datos ya comprometidos requieren su propia reconciliación. Conservar siempre las colas antiguas mientras se determina su propietario.

---

## Revisión y correcciones — 2026-09-13, segunda pasada (Claude)

Continuación explícitamente solicitada por el propietario sobre el paquete de entrega de arriba, importado vía `reconciliacion.bundle` en un worktree aislado (`codex/reconcile-core-review`), sin repetir el diagnóstico desde cero. Se revisó el diff completo (`68f27f8a..HEAD`, 83 archivos) con el skill `code-review` en nivel `high`, verificado independientemente leyendo el código real. Se encontraron y corrigieron 10 problemas — dos de ellos revertían incidentes de producción ya cerrados. Cada uno se corrigió, se le agregó una prueba de regresión, y se validó con PostgreSQL real (no solo mocks).

### Hallazgos, causa, corrección y evidencia

1. **`AuthService.currentRoles()` bloqueaba permanentemente la identidad de sistema `usr_worker_system`.** Causa: la nueva comprobación de membresía (`apps/api/src/modules/auth/auth.repository.ts` `currentRoles()`) exige una fila `Membership` real; `usr_worker_system` nunca tiene una por diseño (`packages/db/prisma/seed.ts`), reproduciendo exactamente el incidente de `docs/reportes/2026-07-31_worker_bloqueado_por_hardening_demo_accounts.md`. Corrección: `auth-demo-mode.ts` agrega `isSystemIdentity()`, un allowlist explícito (mismo patrón que `LEGACY_DEMO_ACCOUNTS`); `AuthService.checkSessionAndRoles()`/`refreshSession()` saltan la consulta de membresía para esas identidades y confían en `session.roles` (ya validados por el bootstrap token al emitir la sesión — un límite de confianza más fuerte que una membresía típica). Evidencia: `apps/api/test/auth-session-reconciliation.test.ts` — nuevo test reproduce el bloqueo con `currentRoles` vacío y confirma que ya no bloquea; un segundo test confirma que un usuario normal con el mismo resultado vacío SÍ sigue siendo rechazado (el bypass no es un agujero general).

2. **La misma comprobación reintrodujo el colgado de 15s bajo Postgres lento.** Causa: se borró el comentario/diseño que evitaba la consulta a DB en cada request autenticado por ese motivo exacto ("DB lookup was causing 15s hangs when Postgres is slow"), sin agregar ningún timeout. Corrección: `withTimeout()` + `sessionCheckTimeoutMs()` (configurable vía `SEMSE_AUTH_SESSION_CHECK_TIMEOUT_MS`, 3s por defecto) — ante un timeout, cae de vuelta a confiar en los claims del JWT firmado (el mismo trade-off que ya existía antes, ahora acotado solo a la ventana en que la DB está realmente degradada). Evidencia: nuevo test simula una consulta que nunca resuelve y confirma que `authenticateRequest` responde en <1s con los claims del JWT; otro test confirma que un rechazo real (sesión revocada) sigue respondiendo de inmediato, sin esperar el timeout.

3. **Un rechazo del proveedor de pago antes de intentar transferir dejaba la reserva PENDING para siempre.** Causa: `payments.service.ts`'s `release()` trataba todo error del proveedor como ambiguo (mismo manejo que un timeout real), pero `stripe.provider.ts` puede lanzar de forma síncrona, sin llamar a Stripe, cuando el destinatario no tiene cuenta Connect activa — no es ambiguo, no se intentó nada. Corrección: nueva clase `PaymentProviderRejectedError` (`payment-provider.port.ts`) para que los providers distingan "rechazado antes de intentar" de "resultado ambiguo"; `release()` la captura específicamente y finaliza la reserva como FAILED (liberando el milestone para un reintento corregido) en vez de dejarla PENDING para siempre. Evidencia: nuevo test confirma `status: "failed"`, no `"pending"`, tras el rechazo.

4. **Un fallo al escribir en workspace memory después de una liberación exitosa podía devolver 500 con el dinero ya movido.** Causa: ese `await this.workspaceMemory.append(...)` no tenía `.catch()`, a diferencia de los otros dos sitios del mismo archivo. Corrección: se cambió a `void ... .catch(() => undefined)` (más seguro que el propio patrón hermano, que tampoco tenía catch — se corrigieron los tres sitios del archivo). Evidencia: nuevo test con un stub que hace fallar el append confirma que `release()` igual resuelve con éxito y el SSE se emite.

5. *(Mismo hallazgo que el punto 2 — auth.service.ts.)*

6. **`verify-release-schema.mjs` no comprobaba si `_prisma_migrations` existía antes de consultarla.** Causa: en una DB nueva o recién restaurada, la tabla puede no existir todavía, y el error crudo de Postgres oscurecía la causa real. Corrección: comprobación explícita `EXISTS` con mensaje claro ("scripts/release-migrate.mjs (preDeployCommand) did not run or did not complete"). Evidencia: `node scripts/verify-release-schema.mjs` corrido contra Postgres local real, tras aplicar las 87 migraciones — pasa limpio.

   **Hallazgo relacionado, no numerado por el revisor pero es la causa raíz real:** el propio arranque de solo lectura nunca tuvo un paso que aplicara migraciones — `Dockerfile.api`/`infra/railway/api.railway.json` solo corrían `verify-release-schema.mjs && node dist/main.js`, y ningún workflow/Dockerfile invocaba `prisma migrate deploy` en ningún lado. Una migración nueva pasaría el CI pero bloquearía el arranque para siempre. Corrección: `scripts/release-migrate.mjs` (nuevo) — solo aplica `prisma migrate deploy`, sin baseline/dedup/reparación automática, tal como pidió el propietario — cableado como `preDeployCommand` en `infra/railway/api.railway.json`. Evidencia: corrido contra Postgres local real — aplicó las 5 migraciones pendientes limpiamente la primera vez, y confirmó "no pending migrations" en una segunda corrida (idempotente).

7. **`EscrowReleaseService.tryAutoRelease` perdió la notificación al profesional pagado y el motivo específico de bloqueo de governance.** Causa: la nueva versión delega todo a `PaymentsService.release()` (correcto — es el comando canónico único, cierra F03) pero `release()` no notificaba, y cualquier `ConflictException` con `blockers` se perdía en un `.catch((err) => log(err.message))` genérico en `milestones.service.ts`. Corrección: la notificación se movió al comando canónico (`payments.service.ts`, una sola vez, para ambas rutas manual y automática); `tryAutoRelease` ahora captura cualquier excepción y extrae su `blockers` estructurado (o el mensaje) en vez de dejarla propagar. Evidencia: dos tests nuevos confirman la notificación y la extracción de blockers.

8. **`PaymentGovernanceDiagnosticsService.getDiagnostics` reportaba conteos reales pero arrays vacíos para los IDs/tipos específicos.** Causa: la nueva implementación usa `governance.evaluate()` (correcto, comando único canónico) pero ese resultado nunca expuso los IDs de evidencia rechazada ni los tipos de señales críticas — solo conteos. Corrección: se enriqueció `PaymentGovernanceResult` (`payments/payment-governance.service.ts`) con `rejectedEvidenceIds`, `missingEvidenceTypes`, `criticalSignalTypes` — campos nuevos, no rompen ningún consumidor existente — y diagnostics.service.ts ahora los pasa a través en vez de hardcodear `[]`. Evidencia: nuevo test confirma que la respuesta lleva los IDs/tipos reales, no arrays vacíos.

9. **El sweep de Live Sessions del worker solo barría su propio tenant fijo.** Causa: `sweepForActor` siempre acota a `actor.tenantId`; el cron del worker se autentica contra un único tenant fijo (`SEMSE_TENANT_ID`), así que las sesiones vencidas de cualquier otro tenant nunca se cerraban. Corrección: cuando el actor es una identidad de sistema, `sweepForActor` barre todos los tenants (`sweepExpired` sin filtro) — el chequeo por fila `liveSessionsEnabledFor(row.tenantId)` que ya existía sigue acotando cada cierre al tenant correcto. Evidencia: dos tests nuevos — la identidad de sistema cierra sesiones vencidas en dos tenants distintos; un OPS_ADMIN normal solo cierra las de su propio tenant.

10. **`requireMilestone` con `milestoneId` omitido devolvía un milestone arbitrario del proyecto en vez de rechazar.** Causa: `where: { ...(milestoneId ? { id: milestoneId } : {}), projectId }` — un valor falsy (`undefined`, `""`) degradaba a "cualquier milestone del proyecto" en vez de fallar. Alcanzable desde `GET /v1/payments/escrow/:escrowId/score` con el query param opcional omitido. Corrección: `milestoneId` ahora requerido, con `BadRequestException` explícito si falta — tanto en el repositorio como en el servicio. Evidencia: nuevo test confirma el rechazo con `milestoneId` omitido/vacío, y que la resolución correcta sigue funcionando con un ID real.

### Validación actualizada (reemplaza la tabla de la primera entrega para estos puntos)

| Comprobación | Resultado |
|---|---|
| Build de API | PASS |
| Build de Web (Next 15.5.24) | PASS |
| `pnpm typecheck` (workspace completo) | PASS |
| `pnpm lint` | PASS, 0 errores (39 warnings preexistentes, no relacionados) |
| Suite API completa, **con PostgreSQL real** (antes: `postgres_acceptance: NOT_RUN`) | 2.286 tests: **2.285 PASS, 0 FAIL**, 1 skip |
| Suite raíz completa | 1.060 tests: **1.047 PASS, 0 FAIL**, 4 skip |
| `apps/api/test/core-reconciliation-integration.test.ts` contra Postgres real | **PASS** — las 4 pruebas de concurrencia (reservas simultáneas, timer único, rollback/competencia de identidad) corridas de verdad, no solo preparadas |
| `scripts/release-migrate.mjs` contra Postgres real | Aplicó 5 migraciones pendientes limpio; segunda corrida confirma idempotencia |
| `scripts/verify-release-schema.mjs` contra Postgres real, post-migración | PASS — 87 checksums verificados |
| Regresiones nuevas de esta pasada (los 10 hallazgos) | 17 tests nuevos, todos PASS, ninguno mockeado más allá de lo necesario para aislar cada causa |

Las 9 fallas DNS que reportaba la entrega original (`dns_resolution_failed` en SAT-007 y en resolución de `google.com`) no se reprodujeron en este entorno — este worktree corre con acceso real a internet, a diferencia del sandbox donde se preparó la entrega original. No se investigó más a fondo por no ser parte del alcance de esta pasada.

### Pendiente, marcado explícitamente (no resuelto en esta pasada)

Por instrucción explícita del propietario, no se integra ni se despliega mientras esto siga abierto:

- **Validar historial/checksums/schema de la DB productiva real y una recuperación probada** — esta pasada corrió todo contra Postgres local limpio, no contra producción. Ver `docs/reportes/2026-09-13_f06_revision_pre_migrate.md` y `docs/reportes/2026-09-13_f07_revision_backups.md` para el estado real de producción (incidente P3018 ya ocurrido una vez; backups ad-hoc, sin PITR).
- **Probar pagos reales (Stripe) en un entorno controlado** — todo lo de arriba se validó con providers stub; ningún cobro/transferencia real se ejecutó.
- Los P1/P2 de la tabla de arriba (revocación Web/BFF, continuidad offline, ledger F5, etc.) siguen sin tocar — fuera del alcance de esta pasada de corrección de los 10 hallazgos.
