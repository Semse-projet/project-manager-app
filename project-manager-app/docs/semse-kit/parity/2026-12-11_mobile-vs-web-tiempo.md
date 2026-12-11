# Paridad: app móvil (trabajador/cliente) frente a la web — pantalla Tiempo

- Fecha: 2026-12-11 · SHA evaluado: `633d08a5` (main, antes de los arreglos T-080…T-085) · Skill: semse-parity-audit (solo lectura)
- Referencia: web `/worker/tracker` (capturas de producción del dueño, 11-12). SEMSE evaluado: `apps/mobile` (build pilot `93ca9959`).
- Veredicto: **GAPS_BLOCKING** — 25.8 / 100, faltan 2 de 3 imprescindibles.

## Existe
- Reloj con iniciar/pausar/reanudar/detener (`TimerScreen.tsx:88,133`).
- Reloj sin conexión y sincronización segura (`localTimer.ts`, `syncLocalHistory.ts`) — diferenciador.
- Aviso por proximidad con la app cerrada — diferenciador (Gate 5 pendiente en dispositivo).

## Falta (propuesto para el piloto, tamaño S)
1. Iconos de la barra de pestañas (`tabBarIcon` en WorkerTabNavigator/ClientTabNavigator). Dominio UI móvil.
2. Elegir job en la pantalla Reloj reutilizando `JobPickerChips` (ya existe con test, sin uso). Dominio Labor Engine.
3. Nota rápida al iniciar sesión. Dominio Labor Engine (verificar que el contrato `startTimer` acepta nota).

## Mejorar (fuera del piloto salvo orden del dueño)
- Tema oscuro: quitar `userInterfaceStyle: "light"` de `app.json` (S).
- Historial: indicar que la fecha es la de fin, mostrar destino y nota (S).
- Aviso de sesión olvidada (web y móvil) — requiere spec propia (M).
- ES/EN, totales semana/mes, registro manual, proyectos libres en el reloj, ajustes del modo Cliente, CSV, campana (M–L).

## Puntuación (parity.py)
## Parity: 25.8 / 100

features 25.8  (18 counted, must-haves 1 of 3 done)

Not shippable yet: 2 must-have features are not done.

## By area, weakest first
- navegación                     0.0  (1 features)
- notificaciones                 0.0  (1 features)
- registros                     20.0  (3 features)
- resumen                       20.0  (4 features)
- apariencia                    25.0  (2 features)
- cliente                       25.0  (2 features)
- reloj                         40.9  (5 features)

## Missing, in build order
- [must] navegación: Iconos reconocibles en la barra de pestañas, no  (WorkerTabNavigator.tsx y ClientTabNavigator.tsx no definen tabBarIcon; React Navigation pinta un triángulo de relleno. @expo/vector-icons ya está instalado (EmptyState.tsx))
- [must] reloj: Reloj ligado a un job real, partial  (Solo desde Jobs → detalle (worker/JobDetailScreen.tsx:96); la pantalla Reloj solo inicia purpose personal. JobPickerChips.tsx existe con test pero ninguna pantalla lo usa)
- [should] apariencia: Selector de idioma ES/EN, no  (Textos en español fijos)
- [should] cliente: Ajustes del modo Cliente, no  (ClientSettingsScreen.tsx solo tiene Cerrar sesión)
- [should] registros: Registro manual de horas pasadas (fecha/entrada/salida/descanso), no  (createManualEntry solo se usa para sincronizar sesiones locales)
- [should] reloj: Nota rápida en la sesión, no  (TimerScreen no tiene campo de nota)
- [should] reloj: Reloj ligado a un proyecto libre, no  (FreeProjectsScreen solo crea/edita; ninguna pantalla llama startTimer con freeProjectId)
- [should] resumen: Totales semana/mes/días trabajados/liberado, no
- [should] apariencia: Tema oscuro, partial  (theme.ts soporta oscuro pero app.json fuerza userInterfaceStyle light)
- [should] cliente: Modo Cliente: publicar y gestionar jobs, partial  (Lista y detalle de jobs; no publicar)
- [should] registros: Historial con destino/nota/estado, partial  (Memoria del reloj: 5 últimas, solo fecha y duración; la fecha mostrada es la de fin (formatHistoryDate(entry.endedAt)) sin indicarlo)
- [could] notificaciones: Campana de notificaciones, no
- [could] registros: Filtros por días/estado/destino y exportar CSV, no
- [could] reloj: Modo Solo calcular, no
- [could] resumen: Tiempo por día (resumen semanal) y libreta, no
- [could] resumen: Pestañas Reportes y Asistente del tracker, partial  (Prometeo existe en Más (PrometeoScreen.tsx) pero no ligado al reloj)
- [could] resumen: Trabajo conectado: estado del job/escrow/fondeado, partial  (Estado del job en JobDetailScreen; escrow/fondeo no)

## Yours, not in the original (not scored)
- Aviso de sesión olvidada (sesiones de 26-59 h)
- Reloj sin conexión con cola local
- Aviso por proximidad con la app cerrada
