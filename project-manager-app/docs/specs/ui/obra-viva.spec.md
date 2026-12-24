---
id: "ui.obra-viva"
title: "Una obra cobra vida: recorrido híbrido de imágenes y 3D (demo privada)"
domain: "ui"
sdd_version: "2.0"
version: "0.1"
status: "REVIEW"
owner: "semse-core"
risk: "low"
code_status: "NOT_STARTED"
ci_status: "NOT_RUN"
merge_status: "UNMERGED"
deploy_status: "NOT_DEPLOYED"
activation_status: "INACTIVE"
migration_status: "NOT_APPLICABLE"
feature_flags: []
production_evidence: []
related_files:
  - "docs/specs/ui/obra-viva.storyboard.md"
  - "packages/tools/src/trades/drywall.engine.ts"
  - "apps/web/components/projects/twin/ProjectTwinScene.ts"
  - "docs/specs/ui/project-twin-3d.spec.md"
related_tests: []
related_endpoints: []
related_events: []
related_agents: []
last_verified: "2026-12-24"
---

# Spec: Una obra cobra vida

> Contrato SDD 2.0 en `REVIEW`: no autoriza escribir código. Al aprobarlo, el
> owner lo pasa a `APPROVED` y siguen plan, tareas y checklist.
> Las escenas están en [`obra-viva.storyboard.md`](obra-viva.storyboard.md) y sus
> bocetos en [`obra-viva.storyboard.html`](obra-viva.storyboard.html).

**Decisión del owner (2026-12-24):** enfoque híbrido. Imágenes para el edificio y
su entorno; 3D para la grúa, el camión y la habitación que se mide.

## 1. Problema y resultado

**Para quién:** clientes que quieren contratar una obra y profesionales que
quieren ofertarla.

**Problema:** la landing explica SEMSE con texto y tarjetas. No se ve cómo una
necesidad se convierte en medidas, partidas, trabajo organizado y evidencia.

**Resultado esperado:** un recorrido de una sola página que impacta al abrir y
que, al terminar, permite explicar con palabras propias qué organiza, mide y
verifica SEMSE.

**Referencia:** el Short "3D Construction Company Website Made with Claude AI"
de WebLove (sitio VIGA). Se toman técnicas (gancho ligado al scroll, portal,
fundido de imágenes, contador, selector de piso). No se copian marca, textos,
imágenes ni composición exacta.

## 2. Alcance

### Incluido

- Ocho escenas continuas, descritas en el storyboard.
- Un único avance de 0 a 1 para scroll, dedo, teclado, botones y línea de tiempo.
- Edificio nuevo de tres pisos, en ocho imágenes de la misma calle.
- Una habitación 3D de 12×12×8 ft con rotación, zoom y corte.
- Español e inglés, encuadre propio para móvil y alternativa sin WebGL.
- Demo privada, separada de la aplicación.

### Fuera de alcance

- Cambios en la landing, la API, la base de datos, Railway o producción.
- Datos, fotos, clientes, tarifas u obras reales. Precios en pantalla.
- Edificio completo en 3D; excavadora interactiva; selección de cada elemento.
- Enlace al cotizador profesional mientras su ruta no esté verificada (PR #1330).
- GSAP: Motion y Three.js ya son dependencias de la web y cubren lo necesario.
- Añadir al producto dependencias entre tareas o evidencias por habitación. Hoy
  `JobTask` no guarda dependencias ni habitación, y `Evidence` se liga a
  proyecto e hito. Aquí solo se ilustran.

## 3. Actores, permisos y límites

| Actor | Permiso backend | Alcance | Puede | No puede |
|---|---|---|---|---|
| Owner | ninguno | demo privada | recorrer, comparar y aprobar | — |
| Visitante futuro | ninguno | solo tras activación aprobada | recorrer e ir al cotizador de cliente | ver datos reales |

- Tenant boundary: no aplica; la demo no llama a la API ni usa sesión.
- Aprobación humana: imágenes de prueba, cada fase y cualquier publicación.
- `privacyCritical`: no. `auditLog`, `sse`, `fsmTransicion`: no aplica.
- `paymentGovernance`: sin impacto; el pago se representa, no se ejecuta.
- Constitución, Art. IX (sin datos simulados en producción): publicar la demo
  exige un spec de activación propio que resuelva este punto.

## 4. Escenarios y criterios de aceptación

### P1 — Recorrido continuo

```gherkin
DADO que el visitante abre la página
CUANDO avanza, retrocede o pausa con scroll, dedo, teclado o botones
ENTONCES la escena corresponde siempre al mismo punto de avance
Y al volver a un punto anterior se ve exactamente lo mismo
Y no hay cortes visibles entre escenas
```

### P2 — Entender la medida

```gherkin
DADO que el visitante entra a la habitación
CUANDO se cubren los muros
ENTONCES ve 384 ft², 12 paneles colocados y 13 por comprar
Y ve que el decimotercero cubre el desperdicio
Y al tocar la partida se ilumina su muro, y al revés
```

### P3 — No confundir aprobación con pago

```gherkin
DADO que la escena de verificación está visible
CUANDO la evidencia pasa a aprobada
ENTONCES el pago sigue mostrando "Pendiente de liberar"
Y solo cambia a "Pagado" en un paso posterior y separado
Y cada estado usa texto, icono y color distintos
```

### Criterios

- **AC-01** El texto y los controles funcionan antes de que cargue el 3D.
- **AC-02** Todo dato ficticio lleva "Datos de demostración" a la vista.
- **AC-03** Los números de la habitación coinciden con el motor de drywall.
- **AC-04** Con reducción de movimiento no hay cámara ni balanceo: ocho cuadros
  fijos con botones Anterior y Siguiente.
- **AC-05** Sin WebGL, o si se pierde el contexto, se muestran imágenes y texto
  equivalentes, sin pantalla vacía.
- **AC-06** Todo se recorre con teclado, con foco visible y un enlace "Saltar
  la animación" al inicio.
- **AC-07** Cambiar de idioma conserva el punto de avance.
- **AC-08** En móvil, la escena no atrapa el scroll. La rotación se activa con
  un botón "Explorar" y se cierra con "Volver al recorrido".
- **AC-09** Ninguna acción llama a la API ni crea registros.
- **AC-10** El único enlace de salida es el cotizador del cliente
  (`/client/jobs/new`), en el idioma elegido.
- **AC-11** Las ocho imágenes conservan edificio, cámara y horizonte; al
  superponerlas, las aristas fijas se desplazan 0.5 % del ancho como máximo.

## 5. Contratos

### Cifras de la habitación

Origen: `calculateDrywall` ejecutado el 2026-12-24 con muros de 384 ft², sin
cielo raso, panel regular 4×8, acabado nivel 4 e instalación nueva.

| Dato | Valor | Cómo se muestra |
|---|---|---|
| Muros brutos | 384 ft² | 4 muros × 12 ft × 8 ft, sin descontar puerta ni ventana |
| Paneles colocados | 12 | 384 ÷ 32 ft²; tres por muro |
| Paneles por comprar | 13 | el motor suma 3 % de desperdicio y redondea |
| Cajas de tornillos | 2 | valor del motor |
| Rollos de cinta | 1 | valor del motor |
| Mano de obra | 10.9 h de cuadrilla de 2 | redondeo de 10.89; estimación |

No se muestran:

- **Compuesto.** El motor devuelve 18 cubetas para 13 paneles, una cantidad que
  parece excesiva. Requiere revisión aparte; este spec no cambia el motor.
- **Días.** El motor devuelve 1 día para 10.9 h de cuadrilla.
- **Precios, márgenes y comisión.** No corresponden a una demo pública.

Las cifras se guardan como datos fijos y una prueba las compara con el motor.

### UI

```yaml
surfaces: ["demo privada independiente"]
states: [loading, ready, reduced_motion, no_webgl, asset_error]
required_behavior:
  - "un solo valor de avance gobierna cámara, imágenes, contador y textos"
  - "si falla una imagen se conserva la anterior y el texto sigue disponible"
  - "el 3D solo se dibuja cuando algo cambia y se libera al salir"
```

### Presupuesto

| Medida | Móvil | Escritorio |
|---|---|---|
| Antes de ver texto y botones | ≤ 500 KB | ≤ 700 KB |
| Descarga total del recorrido | ≤ 5 MB | ≤ 10 MB |
| Fluidez en teléfono Android de gama media / portátil | ≥ 30 fps | ≥ 50 fps |
| Texto principal visible (LCP, 4G simulado) | ≤ 2.5 s | ≤ 2.0 s |

Son metas iniciales. Se registran modelo de dispositivo, red y resultado.
La calidad baja por pasos: sombras, resolución de render y por último 3D.

## 6. FSM, eventos y reconstrucción

No afecta máquinas de estado ni emite eventos. La escena respeta
`docs/foundation/DOMAIN_INVARIANTS.md`: no hay `PAID` sin liberación exitosa ni
`APPROVED` sin revisión válida.

## 7. Datos y migración

Sin modelos, migraciones ni persistencia.

## 8. Observabilidad, despliegue y activación

- Demo en carpeta propia (`preview/obra-viva/`), fuera de la aplicación.
- Se comparte solo de forma privada con el owner. Sin analítica ni cookies.
- La versión anterior, si aparece, se conserva sin cambios para compararla.
- Integrarla en la web será otro spec. Punto conocido: la política de seguridad
  de `apps/web/next.config.ts` no permite WebAssembly ni conexiones `blob:`, que
  usan los descompresores y las texturas de los modelos GLB. Se deduce del
  código y debe confirmarse en navegador.
- Reversión: no publicar o retirar la demo; el producto no depende de ella.

## 9. Tests requeridos

- [ ] Avance → escena, día, fase y textos, en ambos sentidos y en los límites
- [ ] Cifras de la habitación iguales a las del motor
- [ ] Aprobado y pagado nunca cambian en el mismo paso
- [ ] Textos ES/EN completos y avance conservado al cambiar idioma
- [ ] Playwright: escritorio, móvil, teclado, reducción de movimiento, sin WebGL
- [ ] Ninguna petición a la API de SEMSE durante el recorrido
- [ ] Peso, LCP y fps medidos y registrados
- [ ] Cinco personas ajenas al proyecto explican qué vieron; al menos cuatro
      mencionan medida y evidencia, y ninguna cree que aprobar es pagar

## 10. Fases

| Fase | Contenido | Puerta de salida |
|---|---|---|
| 0 | Tres imágenes: terreno, estructura y terminado | Cumplen AC-11; si no, modelo gris como guía |
| 1 | Escenas 1, 4 con tres imágenes, 5 y 6; móvil incluido | Fluida en teléfono real; owner aprueba |
| 2 | Escenas 2 y 3; las ocho imágenes | Avanza y retrocede sin saltos |
| 3 | Escena 7: cuadrilla, estimado y real, evidencia, aprobación y pago | Nada parece dato real |
| 4 | Escena 8, pruebas completas y comparación | Owner elige qué versión queda |

Generar imágenes con un servicio de pago requiere autorización previa con costo
estimado. Se guarda el origen y la licencia de cada recurso.

### Cobertura de los 30 puntos pedidos

| Puntos | Dónde |
|---|---|
| 1, 3–8 realismo | Fases 0–2; realismo por imagen y materiales 3D en la habitación |
| 2 maquinaria | Grúa y camión en 3D; andamios en imágenes; excavadora después |
| 9–13 secuencia, cámara y jornadas | Fases 1–2 |
| 14 selección | Pisos y muros; elementos individuales después |
| 15–18 interior, exploración, pausa y móvil | Fase 1; corte solo en la habitación |
| 19–20 necesidad, medida y partida | Escenas 2 y 6 |
| 21–24 cuadrilla, avance, evidencia, conciliación y memoria | Escena 7, con datos ficticios |
| 25 cotizadores | Escena 8; profesional cuando esté verificado |
| 26–30 rendimiento, accesibilidad y comparación | Criterios, presupuesto y fase 4 |

## 11. Investigación externa

- Revisado: página, descripción y un fotograma por segundo del Short de
  referencia (`youtube.com/shorts/5C6shMOlN0w`). No se escuchó el audio.
- Pendiente antes del plan: tres fuentes primarias sobre carga de glTF,
  animación por scroll accesible y rendimiento WebGL en móvil.

## 12. Gates de cierre

- [ ] Owner aprueba spec y storyboard
- [ ] Plan, tareas y checklist coherentes
- [ ] Fase 0 aprobada antes de producir las ocho imágenes
- [ ] Tests de la sección 9 verdes
- [ ] `pnpm spec:validate:strict` verde
- [ ] Owner compara y elige versión

## 13. Supuestos por confirmar

1. Edificio nuevo de tres pisos, de uso mixto y estilo contemporáneo en Florida.
2. No se encontró una versión anterior en el repositorio; si existe, se usa como
   base de comparación.
3. Medidas en pies, con equivalente métrico secundario en español.
