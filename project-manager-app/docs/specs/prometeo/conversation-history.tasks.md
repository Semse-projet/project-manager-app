---
type: tasks
feature: "Historial de conversaciones guardadas de Prometeo"
domain: "prometeo"
plan: "docs/specs/prometeo/conversation-history.plan.md"
version: "2.0"
status: "COMPLETE"
branch: "cursor/prometeo-conversation-history-0ca4"
date: "2026-12-21"
---

# Tareas: historial de conversaciones guardadas

## Fase 0 — SDD y verdad

- [x] [T-001] Confirmar spec `APPROVED` por elección del propietario
- [x] [T-002] Registrar SHA de la base `d079c437`
- [x] [T-003] Completar plan, análisis y checklist
- [x] [T-004] Releer memoria, chat web, chat móvil y tablas existentes

## Fase 1 — Tests y contratos

- [x] [T-010] Tests de título, alcance, búsqueda y recorte
- [x] [T-011] Schema Zod de conversación
- [x] [T-012] Tests de aislamiento tenant/usuario
- [x] [T-013] Contratos de UI web y móvil

## Fase 2 — Datos y dominio

- [x] [T-020] Modelo Prisma y migración aditiva
- [x] [T-021] Servicio de listar, abrir, renombrar, borrar y añadir turno
- [x] [T-022] Persistir e hidratar desde `POST /prometeo/chat`

## Fase 3 — API/BFF/UI

- [x] [T-030] Endpoints NestJS con `agents:run:create` y `prometeo.chat`
- [x] [T-031] Rutas BFF web y clientes web/móvil
- [x] [T-032] Panel de historial web y móvil, ES/EN

## Fase 4 — Entrega

- [x] [T-040] Typecheck y tests unitarios
- [ ] [T-041] PR borrador contra `cursor/prometeo-mobile-chat-da3a`
