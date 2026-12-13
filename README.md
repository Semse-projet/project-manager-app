# SEMSEproject

SEMSEproject es un sistema operativo para coordinar servicios y trabajos del
mundo físico. Conecta personas, organizaciones, recursos y conocimiento para
llevar una necesidad desde la solicitud y la estimación hasta la ejecución en
campo, la evidencia, la aprobación y el pago protegido por hitos.

- **Connect, BuildOps y Agro** organizan la demanda y el trabajo por vertical.
- **Core, Trust y Payments** aplican identidad, permisos, confianza y reglas
  económicas. La evidencia conecta el avance del trabajo con su aprobación.
- **AI, Knowledge e Integrations** aportan asistencia, visión, memoria y
  conexiones externas sin reemplazar los contratos de los dominios.

Esta es la tesis de producto, no una lista de funciones certificadas en
producción.

## Canonicidad

- Repositorio Git: `Semse-projet/project-manager-app`.
- Raiz del checkout: este directorio.
- Raiz canónica de desarrollo: [`project-manager-app/`](project-manager-app/).
- Codigo de producto: `project-manager-app/apps/` y
  `project-manager-app/packages/`.
- Documentacion canónica: `project-manager-app/docs/`.

Los archivos y prototipos fuera de `project-manager-app/` no autorizan nuevas
implementaciones ni redefinen la arquitectura. Se conservan solo cuando siguen
siendo utiles como entrada, integracion o referencia historica.

## Fuentes de verdad

Consultar [Fuentes de verdad](project-manager-app/docs/SOURCE_OF_TRUTH.md):
la constitución y los specs aprobados definen la intención autorizada; el
código de `main` muestra lo implementado; los contratos y pruebas muestran lo
comprobado en su alcance; y la evidencia de producción muestra lo desplegado y
activo en el entorno observado. Si discrepan, registrar y reconciliar la
diferencia. Una conversación, un prototipo o un reporte histórico no autorizan
implementación ni prueban activación.

Puntos de entrada:

- [Arquitectura vigente](project-manager-app/docs/architecture/CURRENT_ARCHITECTURE.md)
- [Matriz de implementacion](project-manager-app/docs/architecture/IMPLEMENTATION_STATUS_MATRIX.md)
- [Contexto operativo](project-manager-app/docs/SEMSE_CONTEXT.md)
- [Roadmap F0-F9](project-manager-app/ROADMAP.md)
- [Indice SDD](project-manager-app/docs/SPEC_INDEX.md)

## Nueve dominios

1. SEMSE Core
2. SEMSE Connect
3. SEMSE Payments
4. SEMSE Trust
5. SEMSE AI
6. SEMSE Agro
7. SEMSE BuildOps
8. SEMSE Knowledge
9. SEMSE Integrations

No se autoriza un renombramiento masivo. Los dominios ordenan el ownership sin
obligar a cambiar los nombres actuales de carpetas y modulos.

## Cómo leer la topología

Hay tres mapas que se complementan y no se sustituyen:

1. **Dominios y capacidades:** indican quién decide y mantiene cada parte del
   ciclo, desde la solicitud hasta el pago. Los cuatro planos (experiencia,
   control, ejecución y datos/memoria) describen responsabilidades que cruzan
   dominios; no son servicios nuevos.
2. **Repositorios y runtime:** indican dónde vive el código y qué lo ejecuta.
   Web y Mobile presentan la experiencia; API aplica las reglas de dominio;
   Worker procesa trabajo asíncrono. El árbol de abajo no es un inventario de
   Railway ni una atestación de producción.
3. **Índice de conocimiento 00–22:** organiza conversaciones, documentos,
   auditorías y artefactos. No cambia los nueve dominios ni obliga a crear
   carpetas, proyectos, procesos o módulos de código.

Capacidades como Marketplace, Time Tracker y Sense Vision merecen un punto de
entrada aunque no sean dominios nuevos. Prometeo coordina asistencia; Mission
Control supervisa excepciones operativas. No confundirlos con la visión de
supervisión tecnológica de Omniverse.

## Topología técnica

```text
project-manager-app/
├── apps/
│   ├── api/              NestJS + Fastify + Prisma
│   ├── web/              Next.js + BFF
│   ├── worker/           BullMQ y trabajos asincronos
│   ├── vision-service/   analisis visual
│   ├── autonomy-server/  runtime de autonomia donde se despliegue
│   └── mobile/           cliente movil/offline
├── packages/
│   ├── db/               schema y cliente Prisma
│   ├── schemas/          contratos Zod
│   ├── product-events/   SDK de telemetria de producto
│   ├── agents/           agentes y contratos
│   └── shared, auth, autonomy, knowledge, sdk, tools, ui
└── docs/                 arquitectura, specs, ADR, reportes y runbooks
```

`apps/angular` y `apps/assistant-portal` son superficies adicionales o de
transicion; no sustituyen `apps/web` ni `apps/api` como superficies canónicas.

## Cruce con el índice de conocimiento 00–22

<details>
<summary>Ver correspondencia por sección</summary>

Concordancia documental propuesta, contrastada contra `main` en
[`a01becfe`](https://github.com/Semse-projet/project-manager-app/commit/a01becfee1df8d17c230486e6ce98f1e149fdc1d).
Los nombres API remiten al [registro de módulos](project-manager-app/apps/api/src/app.module.ts).
Aquí se confirma presencia o referencia en Git, no cobertura funcional,
despliegue ni activación. Los estados se mantienen en la
[matriz de implementación](project-manager-app/docs/architecture/IMPLEMENTATION_STATUS_MATRIX.md)
y el [registro de estado](project-manager-app/docs/CANONICAL_STATE_REGISTRY.md),
no en esta tabla.

| Sección | Dominio o tipo | Correspondencia y límite |
| --- | --- | --- |
| 00 · Constitución y gobernanza | Gobierno transversal | Constitución y reglas de dominio; no es un módulo nuevo. |
| 01 · Arquitectura y topología | Arquitectura transversal | Arquitectura vigente, mapa de convergencia y matriz de implementación. |
| 02 · Identidad y roles | Core | API: `auth`, `users`, `organizations`. La presencia del código no prueba la activación del selector universal. |
| 03 · Marketplace | Connect | API: `marketplace`, `jobs`, `matching`, `bids`, `contracts`. |
| 04 · BuildOps | BuildOps | API: `buildops`, `projects`, `milestones`, `change-orders`, `materials`. |
| 05 · Prototipos y Cost Engineering | BuildOps + Connect | API: `pricing`, `smart-intake`. El código existente no aprueba ni activa la nueva calibración; prototipos no son contratos. |
| 06 · Time Tracker | Connect (Labor Engine); usado por BuildOps | API: `labor-engine`, `field-ops`; los recorridos por rol y dispositivo se verifican aparte. |
| 07 · Sense Vision | AI + Integrations | API: `vision`; superficie técnica `apps/vision-service`. No equiparar el servicio con todos los recorridos de la demo. |
| 08 · Evidence Vault | Capacidad transversal: BuildOps, Trust, AI e Integrations | API: `evidence`, `evidence-gateway`. Es un nombre de organización; no implica un vault separado ni custodia común completa. |
| 09 · Escrow y pagos | Payments | API: `payments`, `payment-governance`, `finance`. Pagos protegidos por hitos; no es una afirmación de escrow legal ni de cobro habilitado. |
| 10 · Trust y cumplimiento | Trust + Core | API: `trust`, `ratings`, `disputes`, `worker-verification`. |
| 11 · Prometeo y agentes | AI | API: `prometeo`, `agents`, `autonomy`. La coordinación no transfiere la autoridad de los dominios. |
| 12 · Node Layer y memoria | Knowledge + AI + Integrations | API: `knowledge`, `repo-knowledge`, `runtime-knowledge`, `developer-runtime`. Coincidencias parciales; no se verifica un runtime separado llamado Node Layer. |
| 13 · Omniverse y Mission Control | Supervisión transversal | Mission Control supervisa operaciones; Omniverse queda como mapa de supervisión tecnológica en esta concordancia. No se certifica una consola Omniverse unificada. |
| 14 · Integraciones | Integrations | API: `satellites`, `evidence-gateway` y adaptadores. Enumerar por separado cada integración y su estado. |
| 15 · Agro | Agro | API: `agro`. Vertical que reutiliza capacidades comunes; no duplica identidad, pagos ni evidencia. |
| 16 · Infraestructura y CI/CD | Plataforma operativa | Aplicaciones y paquetes del monorepo; `.github/workflows/` está en la raíz externa. Un CI verde no certifica un despliegue. |
| 17 · Seguridad | Control transversal | Contratos, permisos, políticas y pruebas. No equivale a certificación de seguridad. |
| 18 · Auditorías | Documentación de verificación | Hallazgos con fecha y SHA; no son un módulo ni reemplazan una prueba actual. |
| 19 · Informes | Documentación operativa | Resúmenes y cortes; los informes históricos no actualizan el estado por sí solos. |
| 20 · Estrategia y monetización | Producto y negocio | Hipótesis y decisiones comerciales; no equivale a habilitar comisiones o cobros. |
| 21 · Asesoría jurídica | Revisión externa | Límites y decisiones jurídicas. Expedientes privados quedan fuera del repositorio. |
| 22 · Planes y SDD | Gobierno de entrega | Roadmap, índice SDD y specs. La entrada en el catálogo no autoriza implementar. |

Si un prototipo aporta una mejora que no está cubierta, registrar la capacidad
con su dominio, fuentes y brecha. Primero revisar la especificación; no crear
un módulo por el solo hecho de que exista un título en el índice.

</details>

## Inicio local

Desde `project-manager-app/`:

```bash
pnpm install --frozen-lockfile
pnpm db:generate
pnpm dev:api
pnpm dev:web
pnpm dev:worker
```

Validaciones habituales:

```bash
pnpm verify:workspace
pnpm spec:preflight
pnpm test:unit
pnpm test:e2e
```

Elegir validaciones proporcionales al cambio y reportar por separado estado
local, CI, merge y produccion.

## Reglas de contribucion

- Leer `project-manager-app/AGENTS.md` y las fuentes obligatorias antes de
  modificar el producto.
- No desarrollar features nuevas fuera de `project-manager-app/` sin una
  decision arquitectonica explicita.
- No subir secretos, `.env`, tokens ni credenciales.
- No usar artefactos historicos como fuente de verdad vigente.
- Mantener arquitectura, contexto, roadmap, matriz y `SPEC_INDEX.md` alineados.
- No presentar Stripe como escrow legal sin estructura y revision juridica
  aplicables; usar "pagos protegidos por hitos" por defecto.
