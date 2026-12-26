---
id: "ui.two-quote-entrypoints"
title: "Dos cotizadores y una entrada pública"
domain: "ui"
sdd_version: "2.0"
version: "1.0"
status: "APPROVED"
owner: "semse-core"
risk: "medium"
code_status: "NOT_STARTED"
ci_status: "NOT_RUN"
merge_status: "UNMERGED"
deploy_status: "NOT_DEPLOYED"
activation_status: "INACTIVE"
migration_status: "NOT_APPLICABLE"
feature_flags: []
production_evidence: []
related_files: []
related_tests: []
related_endpoints: []
related_events: []
related_agents: []
last_verified: "2026-12-26"
---

# Dos cotizadores y una entrada pública

Este documento define la entrega esperada. Un prototipo de desarrollo no equivale a un lanzamiento. La documentación pública no anunciará disponibilidad ni enlazará funciones hasta verificarlas.

## 1. Problema y resultado

Un cliente quiere explicar qué necesita y obtener una estimación orientativa. Un contratista o empresa quiere preparar su oferta con su alcance, costos y pendientes. Son recorridos distintos. La landing y el Site los explican y llevan a la app; no duplican los formularios ni los cálculos.

## 2. Alcance

- Cliente: conservar «Cotizar mi proyecto / Get a project estimate» y su recorrido actual.
- Profesional o empresa: «Preparar una oferta / Prepare a proposal» abre su espacio de estimación autorizado. Permite revisar partidas, incidencias y costos y comparar jornadas, dejando como pendientes los datos sin respaldo.
- Landing y Site: incorporar la actualización editorial, conservar contenidos existentes y dirigir cada perfil a su recorrido. Mantener español e inglés, incluido al iniciar sesión y volver a la app.
- Esta entrega no activa cobros, envía ofertas, acepta contratos ni crea obras o asignaciones. La transición a BuildOps y el seguimiento de campo se tratarán por separado.

## 3. Roles, datos y límites

| Rol | Acceso esperado |
| --- | --- |
| Visitante | Lee la documentación pública. Inicia únicamente el recorrido apropiado. |
| Cliente | Maneja su cotización orientativa; no ve costos, rendimientos ni márgenes internos del profesional. |
| Profesional o empresa | Calcula borradores dentro de su organización autorizada, sin publicar ni cobrar desde este recorrido. |

Usar datos ficticios en validación y demostraciones. No publicar datos de clientes, ejemplos reales, credenciales, tarifas privadas ni notas de obra. El servidor comprueba el rol y el alcance. La confirmación de una jornada o una respuesta manual no aprueba ni autoriza ningún cargo.

## 4. Criterios de aceptación

1. Desde la landing, un cliente abre su propio recorrido en ES o EN, sin caer en el acceso profesional ni perder el idioma.
2. Desde la landing, un profesional abre el cotizador correspondiente tras iniciar sesión, sin pasar por el formulario del cliente. Se comprueba el acceso permitido, denegado y el regreso desde el inicio de sesión.
3. En un caso ficticio se conservan cantidades, unidades y estados revisados. Las partidas excluidas no suman y las abiertas quedan visibles. Las horas y secados aportados manualmente son estimaciones, no validaciones.
4. Plan de trabajo, estimación de SEMSE y tope de cobro se muestran por separado. Revisar casos con datos incompletos, error de cálculo e idioma cambiado.
5. En móvil y escritorio, ambas entradas tienen un destino correcto y utilizable; si el cotizador profesional no está activo, mostrar información sin un enlace que falle.
6. La operación no crea publicaciones, cambios de alcance aprobados, pagos, tareas ni duplicados por sí sola.

## 5. Contrato y superficies

- Landing/Site: información, navegación por rol y guía de uso.
- App: experiencia por rol. El cliente conserva su flujo; el profesional revisa sus partidas y obtiene un borrador.
- Costos y pendientes: se muestran como información para revisión. No se infieren datos faltantes ni se produce una aprobación.
- El código productivo debe usar la identidad real de la app. No depende de un servidor local, de la demo ni de cuentas ficticias.
- No se proponen migraciones, eventos de pago ni cambios de base como condición para este borrador.

## 6. Secuencia de publicación y pruebas

| Orden | Acción | Condición |
| --- | --- | --- |
| 1 | Revisar y versionar esta documentación; publicar la guía pública de los dos recorridos | Solo describir lo que está activo; la entrada profesional sigue sin anunciarse como operativa. |
| 2 | Preparar candidato de código y probar web/API completas en un entorno aislado | Ambos recorridos ES/EN, permisos, pruebas nuevas, regresiones existentes, compilación y controles del repositorio en la revisión candidata. |
| 3 | Publicar el código por revisión y verificar su versión desplegada | Activación controlada; comprobar funcionamiento con un caso permitido y que el recorrido del cliente siga intacto. |
| 4 | Activar las entradas de landing y Site | Ambas rutas probadas en producción, en el idioma elegido. Si falla una, preservar la entrada del cliente y retirar solo el enlace que no funciona. |

## 7. Evidencia y pendientes

- Existe evidencia del cálculo y del recorrido profesional en laboratorio. No demuestra disponibilidad en la aplicación completa ni en producción.
- Registrar revisión candidata, resultados de pruebas actuales, versión desplegada y revisión estable de retorno en el seguimiento de lanzamiento.
- Antes de publicar la entrada profesional, queda pendiente validar ambos recorridos con la aplicación completa, las reglas de acceso y su configuración de producción.
