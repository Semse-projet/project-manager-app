# Reconciliación del script local de respaldo y restore

Fecha de revisión: 2026-10-29. Base: `origin/main` en `a7620f24`.
Alcance: lectura de código, comparación de copias y pruebas sintéticas locales.

## Resultado de la comparación

La copia sin seguimiento del checkout antiguo de usabilidad no es una mejora
pendiente de integrar. `main` ya contiene una versión posterior de
`scripts/backup/pg-restore-drill.sh` y su prueba estática; su historial incluye
el PR #879 (`9ec87a72`). Reincorporar la copia antigua eliminaría controles.

| Control | Copia local antigua | Versión revisada de main |
| --- | --- | --- |
| Imagen de restauración | PostgreSQL 16 fijo | `DRILL_PG_IMAGE`, default PostgreSQL 18 |
| Validación del dump | Sin firma/tamaño mínimo | Firma `PGDMP` y tamaño mínimo |
| Red del destino | Red Docker predeterminada | `--network none` |
| Disponibilidad del destino | Bucle sin fallo explícito final | Abortado si no está listo |
| Error de restauración | Sin `--exit-on-error` | `--exit-on-error` |
| Tablas comparadas | 6 | 8, incluyendo Job y Bid |
| Migraciones | Penaliza cualquier rollback histórico | Considera aplicaciones exitosas posteriores |
| Medición temporal | Presentada como RTO real | Declara que no es RTO integral |

Los archivos locales `tests/usability/client-tasks.mjs` y
`tests/usability/client-walkthrough.mjs` coinciden byte a byte con la base
revisada. Tampoco requieren una nueva entrega de código.

No se movió ni eliminó la copia antigua ni los artefactos del checkout original.

## Validación ejecutada

```powershell
node --test tests/unit/pg-restore-drill-static.test.mjs tests/unit/field-memory-originals-restore-drill.test.mjs
& 'C:\Program Files\Git\bin\bash.exe' -n scripts/backup/pg-restore-drill.sh
node scripts/field-memory-originals-restore-drill.mjs --fixture
```

- Suite: 13 casos, 12 PASS, 0 FAIL, 1 SKIP. El caso omitido es `bash -n` por
  Windows; la misma sintaxis se comprobó por separado con Git Bash: exit 0.
- El fixture de originales devuelve `mode: SYNTHETIC_ONLY`, copia íntegra PASS,
  corrupción detectada y `actualRailwayBackupVerified: false`.
- Los casos negativos verifican alteraciones de igual tamaño, archivos ausentes
  y adicionales, symlinks, traversal, duplicados, rutas `/data` y manifiestos
  vacíos. La prueba de PostgreSQL comprueba texto del script y sintaxis;
  no ejecuta `pg_dump` ni `pg_restore`.

## Límites y cierre

No se realizó exportación ni restauración de datos reales. Esta revisión no
acredita backups gestionados de Railway, recuperación integral de PostgreSQL,
Redis u originales reales, ni RPO/RTO de servicio.

La entrega funcional de UI permanece separada en el PR #1072, en borrador,
con CI SUCCESS sobre `db08bd7c5bb70e107dc1953f614a8196fb27d0eb`.
No hace falta un PR operativo que vuelva a añadir el script antiguo: ese
candidato queda SUPERSEDIDO por main. Este informe conserva la evidencia de
la decisión en una rama documental independiente.

Para un ensayo real posterior se requiere un backup identificado, destino
aislado, custodia de los datos y autorización del alcance concreto, conforme
a `docs/runbooks/BACKUP_RESTORE.md` y
`docs/runbooks/FIELD_MEMORY_STORAGE_PREFLIGHT.md`.
