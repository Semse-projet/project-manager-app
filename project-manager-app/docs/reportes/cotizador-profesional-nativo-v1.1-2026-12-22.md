# Cotizador profesional nativo v1.1 — reporte del 22-dic-2026

Spec: `docs/specs/ui/professional-quote-native.spec.md` v1.1 (REVIEW). Rama local `feat/pro-quote-native`, creada desde `main` `30c2af00`. Subida el 24-dic como PR en borrador; sin fusionar ni desplegar. Datos ficticios en todas las pruebas.

## 1. Resumen no técnico

**El error del zócalo está corregido.** El plan ponía el zócalo el día 1 mientras las paredes se seguían pintando el día 2. Ahora cada zona sigue el orden real de obra y el zócalo espera a que la pared esté pintada y seca.

| Antes | Ahora |
| --- | --- |
| El zócalo se instalaba antes de terminar la pintura | Orden completo por zona: protección, aislamiento, drywall, lijado y textura, imprimación, pintura, secado, zócalo, pintura del zócalo, retoques |
| Si faltaba un tiempo de secado, se suponía cero | El trabajo se detiene ahí y dice qué falta. Los días se muestran como mínimo |
| Todo era una sola zona | Se conservan las habitaciones que nombra el documento. Si solo hay totales, no se inventan |
| Todo se cobraba como si faltara completo | Cada partida puede marcarse como hecha, «falta lijado y textura» o «falta una mano» |
| Se comparaba solo el número de personas | Además, por habitación, por función y mixto |
| Un resultado incompleto decía «Precio para el cliente» | Dice «Subtotal parcial: no es el precio para el cliente» |
| «Días aprobados» para el tope | «Tope propuesto». La aprobación aparece aparte: «Sin aprobar» |
| El trabajo que no cabía en tu plan no se veía | Se ve qué queda fuera y cuántas horas |
| Una partida importada se podía borrar | Se excluye, no se borra. Si la editas, muestra lo que decía el documento |

Tu ejemplo se cumple: con costo de $710, cobro de $910 y tope de 4 jornadas, 4 días dejan $800, 5 dejan $90 y 6 pierden $620. La estimación de SEMSE no cambia al mover el plan.

**Otros fallos reales encontrados y corregidos**

1. **Privacidad:** otra empresa del mismo tenant que tuviera la clave de un PDF podía leerlo o adjuntarlo a su plan.
2. **Celular:** la barra de navegación tapaba el botón «Calcular», y no se podía tocar.
3. **iPhone:** los campos eran más pequeños de lo debido y la página se ampliaba al tocarlos.
4. Las partidas «por confirmar» sumaban horas, aunque la pantalla decía que no.
5. El menú lateral se dibujaba con el rol equivocado y se rehacía al cargar.
6. El plan guardaba cualquier dato que llegara en la petición; ahora solo los campos conocidos.
7. Un alcance absurdo podía dejar colgado el servidor; ahora responde con un mensaje claro.

**Sigue apagado.** Nada se envía, publica ni aprueba. Guardar crea solo un borrador, sin tus costos.

## 2. Separación del código

| | Rama original | Rama de entrega |
| --- | --- | --- |
| Nombre | `feat/restoration-estimator-local` | `feat/pro-quote-native` |
| Archivos frente a `main` | 137 | 69 |
| Base | `0eb88360` | `main` actual, `30c2af00` |

La original no cambió: sigue en `d588b684`, igual que el respaldo en Drive.

Dependencias comprobadas por los `import` reales:

- **#1314 y #1315 no son necesarios.** Ningún archivo del cotizador los usa. Siguen abiertos y sin cambios.
- **#1330** (documentación de los dos cotizadores) debe fusionarse antes o a la vez. Esta entrega lo cita, no lo copia.
- **#1326, #1327 y #1329** (Prometeo) avanzan en paralelo. No se editó ninguno de sus archivos.
- Sin migraciones ni dependencias nuevas. El Dockerfile de la API añade Tesseract, el lector de PDF.

Quedan solo en la rama original: contrato de horas-persona, demo HTML, iframe y puente de laboratorio, borrador de prueba y panel de lectura de campo.

### Commits

| SHA | Mensaje |
| --- | --- |
| `59d994b1` | feat(tools): restoration estimate evaluator (reconciliation, verified yields, budget control) |
| `d284abea` | feat(tools): three-mode restoration estimator, referential yield catalog, learning-loop docs |
| `a6008916` | fix(tools): partial-scope estimates never expose a recommended price |
| `87876683` | feat(tools): crew schedule simulation (person-hours vs paid days vs elapsed days) |
| `5d68f5c3` | feat(tools): per-worker daily plan, pricing-mode comparison, dynamic questionnaire, tenant-scoped yield learning |
| `d3fc3853` | fix(tools): cap authorized daily billing, validate questionnaire answers, dedupe yield observations |
| `6054d73c` | feat(tools): restoration estimate service (single calculation entry point) |
| `ce6981bc` | refactor(tools): share scope decisions, provisional rates and waits in one function |
| `f0bbcec1` | feat(api): restoration estimate and save-as-plan routes (local preview, off by default) |
| `017dcc11` | feat(api): keep source PDFs on a BuildOps plan and register them as Evidence at promotion |
| `90c98f1f` | feat(web): restoration estimate screen for professionals (local preview, flag off) |
| `3b395652` | feat(api): read scanned scope PDFs on the server (POST v1/tools/restoration/scan) |
| `e1bddedb` | build(api): install Tesseract OCR in the API image for scope PDF reading |
| `7f2b6592` | feat(pro-quote): native professional quote in BuildOps with chosen plan, fixed price and crew comparison |
| `ff1f416c` | fix(pro-quote): relative entry redirect, keep answers across recalculation, focus first error |
| `a9ffb72d` | docs(pro-quote): record the passing production web build |
| `da910c54` | docs(pro-quote): correct the browser step count to 16 and record the main trial merge |
| `156b5c50` | docs(pro-quote): spec 1.1 - sequence by zone, finished work, blocks, crew methods, figure labels |
| `d2bb6a29` | fix(tools): work order by room, finished work, blocks and crew methods in the restoration estimate |
| `81693a08` | feat(api): rooms from the document, clean plan lines and a partial mark on the saved quote |
| `120091e7` | fix(api): a scope document belongs to one organization, proven against a real database |
| `0a2d72b8` | feat(web): professional quote screen with labelled figures, holds, crew methods and traceable lines |

## 3. Pruebas

Entorno de la sesión del 22-dic (no repetido hoy): Postgres 16 desechable en Docker con las 145 migraciones aplicadas por el script de producción, API compilada como proceso real, sesiones reales, almacenamiento en carpeta temporal y web compilada para producción, sobre `main` `30c2af00`. Los resultados del 23 y 24-dic están justo debajo.

**Verificado el 23-dic-2026 sobre `0a2d72b8ee00596a5db3a8ce100bce7029895354`, sin Docker ni compilación de producción (ver bloqueos).**

| Prueba | Resultado |
| --- | --- |
| Herramientas, todo (`pnpm --filter @semse/tools test`) | 199 de 199 |
| Herramientas, solo las previas a esta rama (sin `restoration-*`) | 97 de 97: es la línea base |
| Web (`apps/web/test/*.test.mjs`) | 33 de 33 |
| Entrada del recorrido cliente (`tests/unit/cotizador-anchor.test.ts`) | 4 de 4 |
| API sin base de datos (6 archivos de restauración, alcance y documentos) | 56 de 56 |
| API, promoción heredada (único test previo que esta rama modificó) | 7 de 7 |
| Typecheck de la web (`tsc --noEmit`) | 0 errores |
| Typecheck de la API (`tsc --noEmit`) | 0 errores |
| Lint de la web | 0 errores, 41 avisos; ninguno en archivos de esta rama |
| Lint de la API en `restoration-estimate` y `buildops` | 0 errores |
| Pruebas generales de la raíz (`tests/unit`) | 2.140 pasan, 27 fallan, 10 omitidas |

**Los 27 fallos de la raíz no vienen de esta rama.** Están en 6 archivos (verificación de despliegue C-02, cuarentena del almacén de campo, inventario de la biblioteca, contrato OEWS, kit de diseño y PDF de Prometeo). Ninguno importa un archivo que esta rama cambió, y la rama no toca `scripts/` ni `tests/unit/`. **Actualización del 24-dic:** la misma suite pasa sin fallos en el CI de Linux sobre el `main` actual (PR #1333, `c4024599`, dos commits por delante de `0307513f`: 2.197 pruebas, 0 fallos). Eso apunta al entorno Windows. El CI de esta rama sigue pendiente porque no se ha subido. Los fallos de enlaces simbólicos y de la ruta `/tmp` son esperables en Windows.

**Verificado el 24-dic-2026: integración con base de datos real aislada, 3 de 3.** `restoration-quote-integration.test.ts` sobre el código `0a2d72b8` (el commit `f3dfd36e` solo cambia documentos), con Postgres 16 desechable, las 145 migraciones aplicadas por `scripts/pre-migrate.mjs` y la API compilada como proceso real. Cubre permisos por rol, separación entre organizaciones y tenants, interruptores apagados y documentos en Evidencias, con datos ficticios.

- Primer intento: 1 de 3. La API agotó los 90 s de arranque en un caso y en otro respondió 503 en vez de 404. El único 503 que encaja en esa ruta es el límite de 1 s de la consulta de sesión (`auth.service.ts`), con el equipo cargado; es una deducción, no quedó registro del servidor.
- Segundo intento: 3 de 3, sin cambiar código, pruebas ni límites. Solo se usó la caché de compilación de Node (`NODE_COMPILE_CACHE`) para acelerar el arranque.

**Bloqueado en este equipo (6 GB de RAM, menos de 0,5 GB libres con Docker abierto). No se da por aprobado:**

| Prueba | Por qué no se corrió | Cómo correrla |
| --- | --- | --- |
| Compilación de producción de la web | Se cayó por memoria en la fase de revisión de Next | Un equipo con 8 GB o más, o CI |
| Navegador: roles, ES/EN, 375 px y escritorio, capturas | Depende de la compilación y de la API | `restoration-screen-browser.local.mjs` |
| OCR con PDF real y Tesseract | Solo existe en la imagen de la API | Imagen de la API |

Los 16 de 16 pasos de navegador y la compilación de producción del 22-dic vienen de la sesión anterior y **no se han repetido**. El OCR con Tesseract y un PDF real no se ha ejecutado nunca. Hay que repetirlos antes de pedir revisión de producción.

**Integración con `main`:** `main` ahora está en `0307513f` (dos commits de Prometeo, #1326 y #1327). Ningún archivo coincide con los de esta rama y una fusión de prueba (`git merge-tree`) sale limpia, sin conflictos. La rama sigue basada en `30c2af00` y no se fusionó nada.

Las pruebas nuevas se escribieron primero. Contra el código anterior fallaron 24 de 25 en el motor, con el mensaje «baseboard on day 1, paint still on day 2». La que pasó fue el ejemplo de $710/$910, que ya era correcto. Seis roturas deliberadas del motor fueron detectadas 6 de 6.

Las horas-persona de los casos congelados son idénticas a las de antes. Solo cambian orden y días:

| Caso ficticio | Días antes (opt./prob./cons.) | Ahora |
| --- | --- | --- |
| Sin respuestas | 1 / 1 / 2 | 1 / 2 / 2 |
| Todo respondido | 2 / 2 / 3 | 2 / 3 / 4 |
| Dos personas | 3 / 3 / 5 | 3 / 3 / 4 |
| Excluye decisiones | 2 / 2 / 3 | 2 / 3 / 4 |

El caso «dos personas» baja un día porque el simulador anterior redondeaba cada tarea a cuartos de hora.

### Lo pedido en la fase 4

| Punto | Dónde se prueba |
| --- | --- |
| 1. Secuencia, secados, bloqueos, paralelismo | `packages/tools/test/restoration-sequence.test.ts` y navegador |
| 2. Cuadrillas sin duplicar cantidades | `packages/tools/test/restoration-crew.test.ts` |
| 3. Jornada planificada frente a estimada | `restoration-plan-outcome.test.ts`, `restoration-crew.test.ts` |
| 4. Roles, organizaciones y tenants | `apps/api/test/restoration-quote-integration.test.ts` |
| 5. BuildOps y Evidence reales, sin costos internos | la misma, con el PDF hasta Evidencias al promover |
| 6. Consulta y escritura por separado; nada automático | la misma y navegador |
| 7. Hidratación | `apps/web/test/app-role.test.mjs` y navegador sin errores de página |
| 8. Cliente, ES/EN, móvil, escritorio, teclado, compilación | navegador |
| 9. Versión integrada con `main` | todo lo anterior |

### Repetir las pruebas (desde `project-manager-app/`)

```bash
pnpm install --frozen-lockfile && pnpm db:generate && pnpm build:packages
export TEST_DB_PASSWORD="$(openssl rand -hex 12)"   # desechable, solo para esta prueba
docker run -d --rm --name semse-pro-quote-test -e POSTGRES_USER=semse -e POSTGRES_PASSWORD="$TEST_DB_PASSWORD" -e POSTGRES_DB=semse_pro_quote_test -p 127.0.0.1:15499:5432 postgres:16
export DATABASE_URL="postgresql://semse:$TEST_DB_PASSWORD@127.0.0.1:15499/semse_pro_quote_test?schema=public"
node scripts/pre-migrate.mjs
pnpm --filter @semse/tools test
pnpm --filter @semse/api build && pnpm --filter @semse/web build
cd apps/api && node --experimental-strip-types --test test/restoration-*.test.* test/scope-scan.test.mjs test/buildops-source-documents*.test.*
cd ../.. && node --experimental-strip-types --test apps/web/test/*.test.mjs
node apps/web/test/restoration-screen-browser.local.mjs capturas
```

La prueba con base de datos termina en `-integration.test.ts`, así que CI la ejecuta sola con `test:integration`.

## 4. Seguridad e historial

Revisado todo el historial de las dos ramas, commit por commit: sin claves, direcciones, teléfonos, archivos binarios ni nombres de clientes. Lo único parecido a una contraseña es la clave pública de las cuentas de demostración, que ya está en `main`; en la rama de entrega solo queda en commits intermedios de la prueba. Este reporte no contiene ninguna credencial: la base de la prueba usa una clave aleatoria desechable.

Fuera de esta entrega: `apps/api/email.html` y `email.txt`, ya publicados en `main` desde el 14-dic, contienen el nombre de una persona y de su empresa. El repositorio es público. No se tocó.

## 5. Límites conocidos

- Un PDF subido y todavía no adjuntado no tiene dueño registrado. Su clave es aleatoria y solo la recibe quien lo subió.
- El lector probado aquí es el de Windows. Tesseract, el de producción, tiene pruebas de formato pero no se ha ejecutado con un PDF real.
- En Windows el almacén no puede confirmar la escritura (`fsync`), así que el arnés ignora ese error concreto. En Linux no ocurre.
- Con las variables apagadas, `/buildops/restoration` muestra «no encontrado» con código 200, porque Next envía antes el armazón. La entrada pública y la API sí responden 404.
- Los rendimientos siguen siendo referencias publicadas, no mediciones de tu cuadrilla.
- El desmontaje inicial de puertas y electrodomésticos no se modela por separado.

## 6. Estado

| Puerta | Estado |
| --- | --- |
| Código | completo en local |
| CI | se ejecuta en el PR en borrador; ver sus comprobaciones |
| Integración con base real | 3 de 3 el 24-dic (ver sección 3) |
| Compilación de producción y navegador | pasaron el 22-dic; **sin repetir** por memoria (ver sección 3) |
| Documentación v1.1 | marcadores completados el 23-dic; falta la aprobación formal de una persona |
| Permisos | probados en la API con sesiones reales el 24-dic; en navegador, solo el 22-dic |
| Despliegue | no |
| Activación | apagada (`SEMSE_PRO_QUOTE_ENABLED` y `SEMSE_PRO_QUOTE_WRITES` sin definir) |

Orden propuesto, cada paso con su autorización: subir la rama y abrir un PR en borrador, CI, revisión, fusión, despliegue apagado, activar consulta, activar escritura, enlazar desde la landing.

## 7. Para ChatGPT: contrato de la landing y el Site

- Enlace definitivo: `/cotizador/profesional?lang=es` o `?lang=en`. No enlazar `/buildops/restoration`.
- Disponibilidad: `HEAD /cotizador/profesional` responde 204 si está activo y 404 si no. Con 404, mostrar el texto sin botón.
- Sin sesión lleva al acceso y vuelve en el mismo idioma. Un cliente recibe 403 con un enlace a su propio cotizador (`/#cotizador`).
- La entrada del cliente no cambia.
