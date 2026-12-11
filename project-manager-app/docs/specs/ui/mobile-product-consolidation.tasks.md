---
type: tasks
feature: "Consolidación del producto SEMSE móvil"
domain: "ui"
plan: "docs/specs/ui/mobile-product-consolidation.plan.md"
version: "2.0"
status: "IN_PROGRESS"
branch: "feat/semse-product-consolidation-20260906"
date: "2026-09-06"
---

# Tareas

- [x] T-001: registrar autorización de consolidar sin borrar y crear integración desde main.
- [x] T-002: inspeccionar fuentes, builds EAS y disponibilidad Railway.
- [x] T-003: crear spec, plan, análisis y checklist.
- [x] T-010: pruebas de URL, sesión, concurrencia y errores — `src/api/client.test.ts`
      (98 líneas: URL histórica/canónica, conflicto, origen inválido, normalización,
      refresh concurrente, timeout, 401, 5xx, logout durante refresh) y
      `src/config/environment.test.ts`. `ad7cb6f1`.
- [x] T-011: configuración y cliente autenticado compartidos — `src/config/environment.ts`
      (nuevo) + `src/api/client.ts` reescrito (una sola conexión, var pública
      histórica + canónica, validación de origen/rutas absolutas, timeout).
      `ad7cb6f1`.
- [x] T-012: restauración, cierre de sesión y separación de cuentas —
      `src/context/AuthContext.tsx` (refresh compartido, logout no restaura
      sesión anterior, expiración → AuthProvider) + `src/navigation/RootNavigator.tsx`
      (estados de restauración/recuperación). `ad7cb6f1`.
- [~] T-020: integrar navegación y funciones existentes de todas las fuentes —
      Prometeo (`PrometeoScreen` + `api/prometeo.ts` → `POST /v1/ai-models/prometeo/chat`,
      `ad7cb6f1`) y pull-to-refresh del dashboard Admin (`50045d9e`, portado de
      `Desktop/project-manager-app`) integrados. **Pagos: sin gap** — la superficie
      Worker (`screens/worker/PaymentsScreen`, `PayoutMethodScreen`, `api/payments.ts`,
      `api/payoutMethod.ts`, `config/stripe.ts`) ya vino en `main@88171003` (PRs
      #550/#558). El único otro `PaymentsScreen` está en el spike retirado
      (`project-manager-app-main`, PR #439) con `Authorization: 'Bearer token'`
      hardcodeado — **no se recupera**. `Desktop/project-manager-app`:
      `AdminTabNavigator`/`RoleGate` de ese clon son swaps de placeholder ya
      superados por la Fase 7 completa en `main` — no se portaron.
- [x] T-021: reconciliar temporizador y datos pendientes — `src/timer/localTimer.ts`
      (nuevo), `src/screens/TimerScreen.tsx`, `src/api/labor.ts` (pausa/reanudar/
      entrada manual). Modo local solo ante fallo de red; no acepta sesiones
      remotas imposibles; no da stop por sincronizado sin respuesta. `ad7cb6f1`.
- [~] T-022: verificar sesiones en vivo y límites de Expo Go — **LiveSession
      fuera de alcance de esta pasada**: su modelo vive en `project-manager-app-main`
      (árbol sin Git, 1 GB, marcado como duplicado obsoleto) y el spec §2/§6/§7
      exige contrato propio + migración SQL aditiva + tests de ownership antes
      de suscribir SSE — no se auto-importa. Gate queda abierto; ver
      `docs/consolidation/LIVESESSION_RECOVERY_CONTRACT.md`. Límites Expo Go:
      LiveKit/nativos no se fuerzan dentro de Expo Go (spec §7).
- [~] T-030: trazabilidad iOS/Android y diagnóstico local — IDs de build y
      proyectos EAS registrados en `MOBILE_SOURCE_REGISTER.md`. **Bloqueo externo
      confirmado 2026-09-07:** los commits `2deefd26…`/`cd534762…` de los builds
      EAS recientes están en **otra máquina del propietario, sin pushear**. Se
      recuperan trayendo esa rama a `origin` (o a este clon como remoto) antes
      de poder afirmar paridad con esos builds. Hasta entonces la consolidación
      parte de `main@88171003` + lo verificable en los clones locales de esta
      máquina.
- [x] T-040: suite móvil, TypeScript, exportaciones y SDD — `tsc --noEmit` limpio;
      `spec:validate:strict` 119 specs 0 errores; **suite móvil 45/45 · 213/213**
      (dos corridas) tras `jest.config.js testTimeout 15000` que estabilizó los
      timeouts flaky de `TravelScreen`/`TimerScreen` bajo carga (`50045d9e`);
      **export Metro OK ambos targets** — Android 1233 módulos, iOS 1236 módulos,
      44 assets, bundles `.hbc` 3.3 MB c/u (`expo export --platform android --platform ios`).
- [x] T-041: actualizar fuentes canónicas, roadmap y registro de entrega —
      este archivo + `reportes/MOBILE_CONSOLIDATION_2026-09-07.md` +
      `MOBILE_SOURCE_REGISTER.md` + `LIVESESSION_RECOVERY_CONTRACT.md`;
      **`ROADMAP.md`** nueva sección "Programa transversal — Consolidación del
      producto móvil"; **`IMPLEMENTATION_STATUS_MATRIX.md`** fila "Cliente móvil
      (`apps/mobile`)" + hallazgo §10; `docs/SPEC_INDEX.md` regenerado (119 specs).
- [~] T-050: CI, revisión e integración de GitHub — rama pusheada
      (`feat/semse-product-consolidation-20260906`), **PR draft #598** abierto
      2026-09-07. Falta CI terminal + review.
- [~] T-060: builds desde la misma revisión, instalación y canary en dispositivos.
      **Android**: build `preview` `680386ee-ee03-47f3-b18a-52a4827ddb08` desde
      `22ce0a06` — **`finished` 2026-09-07 15:06**. APK:
      `https://expo.dev/artifacts/eas/NNT-3wR2Ub_IW02zqTbBn20Kb9dRdmPAEk6i4RKX8uo.apk`
      **iOS**: **bloqueado** — la cuota de builds
      iOS del plan Free de EAS se agotó este mes (resetea 2026-10-01); los builds
      iOS `preview` del 2026-09-06 (`2deefd26…`) la consumieron. Opciones: esperar
      al reset, subir de plan, o probar iOS con el build `2deefd26…` existente
      (no es esta revisión). Instalación + canary autenticado por rol: pendiente
      del propietario en device.

Cada marca corresponde a evidencia observada; compilar no cierra T-060.

> **Actualización 2026-09-07 (sesión de continuación).** `ad7cb6f1` cerró
> T-010/T-011/T-012/T-021. Esta sesión añadió `50045d9e` (pull-to-refresh Admin
> + estabilidad de suite), verificó que **pagos no es un gap real** y que
> **LiveSession queda gateado** (contrato aparte). Pendiente para AAAA:
> export Metro, docs canónicas, push/PR/CI, y builds EAS + canary autenticado
> desde esta revisión. Ninguna fuente borrada; ningún cambio pisado.

## Corrección 2026-12-09 — sesiones locales rechazadas (piloto Gate 5, staging)

Hallazgo en el iPhone del piloto contra `semse-api-qa` (staging): `POST /v1/labor/entries/manual` devolvía 400 en
cada carga del reloj. Causa: una sesión local de menos de un minuto se enviaba con `startTime == endTime` (HH:MM) y
el servidor la rechaza (`endTime must be after startTime`); `syncLocalHistory` ignoraba el error y la reintentaba
para siempre, sin avisar. Contradice el contrato §API («el cliente no convierte un rechazo del backend en éxito
local») y §FSM («los datos locales pendientes requieren confirmación antes de considerarlos sincronizados»).

- [x] T-070: `apps/mobile/src/timer/syncLocalHistory.ts` — 400/404/422 se registran en la sesión
      (`localSyncRejectedAt`/`localSyncRejectReason`) y no se reintentan; 401/403/408/409/429/5xx/red quedan
      pendientes y se reintentan. Las sesiones de menos de un minuto y las que cruzan de día no se envían y quedan
      marcadas (antes las segundas se saltaban en silencio). Solo el registro devuelto por el servidor reemplaza a la
      sesión local.
- [x] T-071: `TimerScreen` muestra «No sincronizada» en la memoria del reloj y un aviso; la sesión nunca se borra.
- [x] T-072: `LoginScreen` — contraseña sin mayúsculas automáticas ni autocorrección.
- [x] T-073: tests `syncLocalHistory.test.ts` (clasificación, < 1 min, cruce de día, 400 sin reintento,
      red/5xx/401 con reintento, reemplazo solo con el registro remoto), `TimerScreen.test.tsx` y
      `LoginScreen.test.tsx`. Suite móvil completa 291/291 y `tsc --noEmit` en verde.
- [x] T-074: build `pilot` nuevo y verificación en dispositivo (Gate 5). Evidencia: build iOS `79e28e96` desde
      `93ca9959`; el 2026-12-11 el dueño vio en el iPhone la sesión del 05-sep marcada «No sincronizada» con el aviso;
      los registros HTTP de `semse-api-qa` (staging) no muestran ningún `POST /v1/labor/entries/manual` desde la
      instalación (2026-12-10 14:20 UTC → 2026-12-11). Solo iPhone; no cubre Motorola ni el segundo iPhone.

## Ampliación 2026-12-11 — paridad mínima del reloj para el piloto (Gate 5)

Origen: auditoría de paridad móvil ↔ web del 2026-12-11 (`docs/semse-kit/parity/2026-12-11_mobile-vs-web-tiempo.md`,
25.8/100, `GAPS_BLOCKING`). El dueño autorizó en sesión solo los tres arreglos del piloto; el resto de brechas
(tema oscuro, ES/EN, totales, registro manual, ajustes de Cliente, aviso de sesión olvidada) queda fuera de este
bloque. Sin cambios de API, de esquema ni de permisos: el contrato `startTimerSchema` ya acepta `jobId` y `notes`.

- [x] T-080: iconos en todas las pestañas de Worker, Client y Admin (`src/navigation/tabIcons.tsx`); sin
      `tabBarIcon` React Navigation pintaba un triángulo gris.
- [x] T-081: selector opcional de job en Reloj, reutilizando `JobPickerChips` (ahora con origen configurable) sobre
      `fetchTrackerJobs` → `GET /v1/time-tracker/jobs`. Tocar el job elegido lo deselecciona.
- [x] T-082: nota rápida (≤ 500) enviada en `startTimer`; la sesión en curso muestra job y nota.
- [x] T-083: `startLocalTimer` guarda job y nota y `syncLocalHistory` envía `jobId`/`freeProjectId`, para que una
      sesión con job iniciada sin red no llegue al servidor como `job_linked` sin job.
- [x] T-084: un inicio rechazado por el servidor (400/403/404/409/422) descarta la copia local y muestra el motivo.
- [x] T-085: tests `tabIcons.test.tsx`, `TimerScreen.test.tsx` (3 nuevos) y `syncLocalHistory.test.ts` (1 nuevo).
      Suite móvil 56/56 suites, 298/298 tests; `tsc --noEmit` limpio; `expo export` iOS y Android correctos.
- [ ] T-086: build `pilot` nuevo y verificación en dispositivo (iconos visibles, fichaje con job y nota en staging).

