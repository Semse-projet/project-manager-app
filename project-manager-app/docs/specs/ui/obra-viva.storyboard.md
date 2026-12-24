# Storyboard — Una obra cobra vida

Acompaña a [`obra-viva.spec.md`](obra-viva.spec.md). Todos los números de
jornadas y avance son ficticios; los de la habitación salen del motor de drywall.

## Reglas visuales

- **Edificio:** tres pisos, esquina de una calle, planta baja de vidrio, balcones
  corridos y un volumen naranja en la entrada. Es la seña que no cambia.
- **Cámara exterior:** fija, altura de ojos, frontal; horizonte al 72 % de alto.
- **Color:** azul noche `#050810`, azul SEMSE `#3b82f6`, naranja de obra
  `#ff6a00`; concreto, acero y madera en tonos naturales.
- **Luz:** del amanecer en el terreno al anochecer en la obra terminada.
- **Fijo en pantalla:** logo, idioma, pausa, línea de tiempo, "Saltar la
  animación" y "Datos de demostración".
- **Móvil:** composición vertical propia; texto abajo, objeto arriba, nada
  importante bajo los controles.

## Escenas

### 1. La letra que se levanta — 0 a 10 %

- **Se ve:** "SEMSE" en grande. La grúa engancha la E; sus tres barras se separan
  y anticipan los tres pisos.
- **Cámara:** frontal; sigue el cable hacia arriba.
- **Texto:** "Una obra cobra vida" / "A project comes to life".
- **Técnica:** 3D. El cable depende del avance; balanceo leve solo en movimiento.
- **Móvil:** el nombre completo a todo el ancho; la E sube hacia el tercio superior.

### 2. De la necesidad al alcance — 10 a 26 %

- **Se ve:** un camión lleva la E. Debajo pasa el contenido como si fuera la
  carretera: necesidad → alcance → medida → partida.
- **Cámara:** lateral, a la velocidad del camión.
- **Texto:** "«Quiero cerrar este cuarto» se vuelve alcance, medida y partida." /
  "“I want to finish this room” becomes scope, measurements and line items."
- **Técnica:** camión 3D; ruedas = distancia ÷ radio. Texto en HTML.
- **Móvil:** las cuatro tarjetas pasan de una en una.

### 3. El portal — 26 a 34 %

- **Se ve:** la cámara queda tras el camión, se abren las puertas y atraviesa el
  contenedor. Al fondo aparece la luz del terreno.
- **Cámara:** avance recto; el cambio ocurre en la zona oscura.
- **Texto:** ninguno.
- **Técnica:** 3D hacia imagen. La primera imagen ya debe estar cargada.
- **Móvil:** misma toma; las puertas llenan el ancho.

### 4. La obra crece — 34 a 54 %

- **Se ve:** ocho imágenes de la misma calle, fundidas una en otra.
- **Cámara:** fija.
- **Texto:** "Del terreno a la entrega" / "From empty lot to handover", más día y
  fase actuales.
- **Interacción:** la línea de tiempo permite ir a cualquier fase.
- **Móvil:** recorte vertical centrado en el edificio.

| Imagen | Jornada ficticia | Fase | Qué cambia | Luz |
|---|---|---|---|---|
| A | 001 | Terreno | lote irregular, cerca, estacas | amanecer |
| B | 012 | Cimentación | zanjas, acero y concreto | mañana |
| C | 028 | Estructura | primer piso, andamios, grúa | mañana |
| D | 046 | Estructura | tres niveles completos | mediodía |
| E | 064 | Paredes | muros y huecos de ventanas | tarde |
| F | 082 | Cubierta | techo, vidrios, polvo y juntas | tarde |
| G | 102 | Instalaciones | luces de prueba, equipos en techo | atardecer |
| H | 120 | Acabados | pintura, vegetación, luces cálidas | anochecer |

Las imágenes A, D y H son la prueba de la fase 0.

### 5. Elegir y entrar — 54 a 62 %

- **Se ve:** al pasar por cada piso se ilumina su franja. El visitante elige el 2;
  la cámara se acerca y cruza la puerta.
- **Cámara:** acercamiento y paso por el umbral.
- **Texto:** "Elige un piso" / "Choose a floor". Pisos 1 y 3: resumen breve.
- **Técnica:** tres botones reales sobre la imagen; paso a 3D al cruzar.
- **Si solo avanza:** entra al piso 2 automáticamente.
- **Móvil:** botones 1, 2 y 3 de al menos 44 px.

### 6. El muro se mide — 62 a 80 %

- **Se ve:** habitación de 12×12×8 ft con montantes a la vista. Aparecen las
  cotas, los muros suman 384 ft² y suben tres paneles por muro. El panel 13 queda
  apoyado con la etiqueta "desperdicio". La partida se enciende.
- **Cámara:** entra a la altura de los ojos y gira lentamente. "Explorar"
  permite rotar, acercar y cortar el muro.
- **Texto:** "384 ft² de muro. 12 paneles colocados, 13 por comprar." /
  "384 sq ft of wall. 12 sheets installed, 13 to buy."
- **Nota visible:** "Medida bruta, sin descontar puerta ni ventana."
- **Interacción:** partida ↔ muro se iluminan mutuamente.
- **Móvil:** un muro a la vez; la partida se fija abajo.

### 7. Se organiza y se verifica — 80 a 92 %

- **Se ve:** la misma habitación con tres capas, una tras otra.
  1. **Cuadrilla:** medir → colocar → encintar → secar → lijar → pintar. Si se
     retrasa una tarea, se desplazan las que dependen de ella.
  2. **Avance:** estimado 10.9 h y real 11.5 h (ficticio), solo para colocar y
     terminar el drywall.
  3. **Verificación:** foto recibida → trabajo aprobado → pago liberado.
- **Cámara:** retrocede para mostrar el cuarto terminado.
- **Texto:** "Aprobar no es pagar. Cada paso queda registrado." /
  "Approval is not payment. Every step is recorded."
- **Estados:** evidencia, cámara azul; aprobado, sello violeta; pagado, moneda
  verde. Siempre con texto.
- **Memoria:** al final las tres capas se pliegan en una ficha con medida,
  diferencia de horas, evidencia y decisiones.
- **Móvil:** una capa por pantalla.

### 8. Ahora, tu proyecto — 92 a 100 %

- **Se ve:** la cámara sale por la ventana hacia el edificio al anochecer. Las
  luces se encienden y la E queda como letrero en la entrada.
- **Texto:** "Cotiza tu proyecto" / "Get a project estimate".
- **Acciones:** cotizador del cliente y "Volver a ver". El profesional aparece
  sin enlace hasta que su ruta esté verificada.
- **Móvil:** botón principal a todo el ancho.

## Sin animación

Las ocho escenas se convierten en ocho imágenes con el mismo texto, controles
Anterior y Siguiente, y la tabla de medidas de la escena 6.
