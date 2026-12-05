<!--
título original: SEMSE Tech Brief — 30 de noviembre de 2026 (antecedente; proporcionado por el fundador)
Drive file id: 1TyqWhs9h2ad80eEBM8a-2HIZN6-HkQ-4eJyCXXlAkfc
Drive URL: https://docs.google.com/document/d/1TyqWhs9h2ad80eEBM8a-2HIZN6-HkQ-4eJyCXXlAkfc/edit?usp=drivesdk
modifiedTime (America/Chicago): 30 nov 2026, 6:34:08 PM America/Chicago
modifiedTime (UTC, tal como lo reportó Drive): 2026-12-01T00:34:08.682Z
Copia documental. El origen es Google Drive. No modificar esta copia para corregir el original.
-->

# SEMSE Tech Brief — 30 de noviembre de 2026

Fuente: proporcionada por el fundador el 30 de noviembre de 2026\. Autoría del brief no confirmada más allá de eso. Este documento se conserva como antecedente. Las afirmaciones del brief no se verificaron de forma independiente en esta archivación, salvo lo que el propio texto ya distingue como cifra o afirmación del proveedor.

---

Desde el informe del 23 de noviembre, encontré cuatro desarrollos con implicaciones concretas y una señal de pagos que conviene observar. El cambio más relevante es arquitectónico: estimación, planificación, evidencia y permisos están convergiendo sobre registros comunes con procedencia, versiones y aprobación humana.

## 1\. KENCOPA conecta cantidades, estimación y cronograma

Confirmado — 30 de noviembre: KENCOPA lanzó formalmente un agente que extrae cantidades de planos de construcción, obra civil, electricidad e instalaciones mecánicas. Resalta en el plano la fuente de cada cálculo y marca como “requiere revisión” lo que no puede interpretar con seguridad.

El proveedor afirma una reducción de 25 a 4 días-persona y 95% de coincidencia en cantidades estructurales. Son mediciones propias. Su documentación añade un dato más prudente: la precisión inicial general puede situarse entre 70% y 80% para información lineal y no garantiza 100%.

La novedad estratégica es que la misma cantidad alimenta dos cálculos:

* Cantidad × precio unitario → costo  
* Cantidad ÷ productividad y recursos → duración

El agente de cronograma puede usar esos datos para generar costos, necesidades de personal y secuencias de trabajo.

Por qué importa: En SEMSE, Estimate y BuildOps no deberían interpretar el alcance por separado. Copiar cantidades entre presupuesto, hitos y cronograma crea divergencias difíciles de detectar cuando cambia un plano.

Acción recomendada — P1: Introducir un registro canónico ScopeQuantity:

scope\_item drawing\_version source\_anchor unit value extraction\_method confidence rule\_version status: proposed \| verified \| rejected verified\_by

Estimate, materiales, duración y Milestones deben referenciar ese registro, sin copiar el valor. Una revisión del plano debe producir un análisis de impacto y una nueva versión, preservando lo ya aprobado.

El primer piloto debería limitarse al recorrido eléctrico residencial. Las métricas correctas son tiempo total de revisión, tasa de corrección, errores al propagar versiones y diferencia final de costo y duración. No conviene medir solamente “precisión de IA”.

## 2\. Autodesk lleva permisos y evidencia hacia políticas basadas en metadatos

Confirmado — 24 de noviembre: La actualización de Autodesk Forma incluye más de 60 cambios. Los más relevantes para SEMSE son:

* Smart Controls, para otorgar acceso a archivos según metadatos, en lugar de depender únicamente de carpetas.  
* Actividad de carpetas exportable para rastrear cargas, movimientos, cambios de nombre y eliminaciones.  
* Un registro de actividad administrativa en beta.  
* Recuperación durante 30 días para proyectos marcados para eliminación, anunciada como próxima capacidad.  
* Archivos PDF adjuntos a Autodesk Assistant que permanecen dentro del chat y no se incorporan automáticamente al expediente del proyecto.  
* Exportaciones de handover filtradas por ubicación y registros de correspondencia con adjuntos y referencias.

La publicación mezcla funciones disponibles, betas y capacidades anunciadas; no deben tratarse como un único estado de disponibilidad.

Por qué importa: La carpeta está dejando de ser la frontera de seguridad y de gobernanza. El acceso depende de quién solicita el archivo, a qué proyecto pertenece, qué contiene y en qué estado operativo se encuentra.

Acción recomendada — P0: Usar el actual Plan 4 para fijar una política de autorización con:

tenant \+ project \+ role \+ evidence\_classification \+ lifecycle\_state \+ requested\_action

Además:

* Separar TransientInput de EvidenceArtifact.  
* Exigir una acción explícita PromoteToEvidence.  
* Registrar lecturas, exportaciones, cambios de permiso y eliminaciones.  
* Aplicar borrado recuperable antes de la eliminación permanente.  
* Impedir que Prometeo recupere documentos de otro tenant, incluso cuando un conector o proveedor externo los pueda localizar.

Esto refuerza el orden actual: aislamiento y permisos deben cerrarse antes de ampliar Evidence o la autonomía de agentes.

## 3\. Achilles convierte credenciales en una decisión contextual

Confirmado — 24 de noviembre: Achilles lanzó Site Control para gestionar cumplimiento de contratistas, trabajadores y equipos. Los requisitos pueden variar según sitio y tipo de trabajo. La IA extrae datos, identifica documentos ausentes, vencidos o inconsistentes y automatiza validaciones rutinarias; los casos que requieren juicio pasan a especialistas de salud y seguridad.

La plataforma también permite consultar el estado mediante lenguaje natural, producir evidencia para auditorías e integrar control de acceso mediante QR y API. La precisión superior al 95% publicada corresponde al proveedor y no a una auditoría independiente.

Por qué importa: “Contratista verificado” no es un estado universal. Una persona puede tener identidad y licencia válidas, pero no estar autorizada para un trabajo, ubicación, equipo o fecha determinados.

Acción recomendada — P1: Modelar Trust como un motor de elegibilidad:

* ComplianceRequirement  
* CredentialArtifact  
* ComplianceFinding  
* EligibilityDecision  
* DecisionEvidence

La evaluación debe considerar:

proyecto × oficio × tarea × jurisdicción × trabajador × equipo × fecha

Prometeo puede proponer habilitar, revisar o bloquear; la decisión responsable debe quedar separada, con autor, fundamento y vigencia. Debe reevaluarse al asignar el trabajo y antes de hitos críticos. Una credencial vencida no debería desaparecer del historial ni transformarse silenciosamente en una mala puntuación reputacional.

## 4\. Hardline formaliza el paso de captura bruta a registro aprobado

Confirmado, con fecha reportada por una publicación sectorial — 24 de noviembre: La actualización de Hardline añadió plantillas que convierten voz, fotografías y recorridos en borradores estructurados. Su documentación vigente confirma captura offline, asociación de fotos con observaciones y publicación hacia Procore o Fieldwire únicamente después de que el superintendente revise el resultado.

Hardline no conserva el audio de llamadas, aunque sí almacena transcripciones y resúmenes. El audio de captura presencial puede conservarse según configuración. También advierte que el español y las conversaciones bilingües todavía no son fiables y que los datos recuperados mediante su conector MCP pasan al proveedor de IA correspondiente.

Por qué importa: Esto ofrece un patrón útil para las capacidades de cámara, voz y OCR diferidas en SEMSE. Capturar algo no debe incorporarlo automáticamente al expediente.

Acción recomendada — P1 de diseño; implementación posterior a Evidence textual:

RawCapture → Extraction → DraftRecord → HumanReview → ApprovedEvidence → Export or OperationalAction

Cada transición debe conservar consentimiento, idioma, hash de origen, autor, dispositivo, versión del modelo, correcciones y política de retención. Prometeo no debería recuperar medios originales mediante MCP por defecto. Antes de un piloto de voz se necesita una prueba ES/EN con nombres, medidas, fechas, precios y vocabulario eléctrico.

## 5\. Stripe y Deel amplían el pago a contratistas mediante stablecoins

Confirmado — 24 de noviembre: Deel lanzó una tarjeta que permite a contratistas gastar saldos denominados en DLUSD en 26 mercados de Latinoamérica, Caribe y África. Stripe aporta infraestructura de emisión; Bridge gestiona el programa y la stablecoin; Privy aporta el wallet y Lead Bank emite la tarjeta Visa.

La propia documentación aclara que DLUSD no es una cuenta bancaria, moneda de curso legal ni depósito asegurado por la FDIC. Los USD 45 millones que Deel afirma que sus usuarios mantienen en esos saldos son una cifra del proveedor.

Análisis para SEMSE: La señal no justifica implementar stablecoins. Demuestra que una aparente “billetera para trabajadores” requiere múltiples actores regulados, disponibilidad por jurisdicción y divulgaciones precisas.

Acción recomendada — observar: Mantener abstracto el destino del payout mediante campos como rail, provider, custody\_actor, issuer, jurisdiction, eligibility y terms\_version. Continuar primero con USD, conciliación, idempotencia, reversos y responsabilidades claramente documentadas. Stablecoins y tarjetas quedan fuera del recorrido crítico actual.

## Cambio neto de prioridades

| Prioridad | Decisión |
| :---- | :---- |
| Permisos, aislamiento y auditoría por tenant | P0, reforzado por Autodesk |
| Payment Governance, conciliación, reversos y terminología correcta de escrow | P0, sin cambio |
| Cantidad canónica desde plano hasta Estimate y BuildOps | P1, nuevo |
| Elegibilidad contextual de contratistas y equipos | P1, nuevo modelo |
| Captura → borrador → aprobación → evidencia | P1 de diseño; implementación diferida |
| Stablecoins y wallets para trabajadores | P2/P3, observar |

No identifiqué desde el 23 de noviembre un cambio verificable en marketplaces de contratistas, enforcement de reseñas o escrow que justifique modificar las decisiones anteriores. La oportunidad inmediata está en cerrar el modelo común que conecta alcance, cantidades, permisos, evidencia, elegibilidad y decisiones humanas antes de permitir que los agentes operen sobre ellos.
