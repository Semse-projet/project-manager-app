---
type: checklist
feature: "Proveedores de clima: NWS principal, Google de respaldo"
spec: "docs/specs/operations/weather-provider-chain.spec.md"
version: "2.0"
date: "2026-12-02"
---

# Checklist: proveedores de clima

## Requisitos

- [x] Cada escenario P1–P3 tiene criterios verificables (AC-W-01 a 12)
- [x] Alcance y no-objetivos explícitos (alertas oficiales en fase 2)
- [x] Sin contratos nuevos de API/UI/agente

## Seguridad

- [x] Permisos y resource scope sin cambios
- [x] La clave de Google no aparece en errores ni logs (test AC-W-07)
- [x] Solo coordenadas del Job salen a terceros, como hoy

## Datos y eventos

- [x] Sin migración ni eventos nuevos
- [x] Ninguna escritura de `WeatherAlert` cuando todos los proveedores fallan (test AC-W-09)

## Producción

- [x] Sin simulado en producción (test AC-W-10)
- [x] Log de proveedores al arrancar (AC-W-11)
- [ ] Activación por pasos con autorización del owner (spec §8)
