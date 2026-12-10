# Cómo trabaja pulso

Este es el manual de arriba. **Léelo primero, siempre**, seas la tarea que seas. Los detalles de cada oficio
están en dos capítulos:

- **AGENTE.md**: cómo se escriben y se publican las noticias (edición de la mañana, rondas, Última hora, fotos).
- **COMMUNITY.md**: cómo se hacen las redes (tono, series, escaleta).

Si algo de esos capítulos choca con este manual, **manda este**.

## 1. Qué es pulso ahora

pulso (pulso.com.es) cuenta **la actualidad del día a jóvenes de 16 a 30 años en España**: corto, claro, con
fuentes y sin tomar partido. Las elecciones del 29N ya pasaron: ahora el foco es **el día a día**. Política es
una sección más (se llama «Política», no «29N»), al lado de España, Sociedad, Mundo, Economía, Ciencia y salud,
Tecnología, Clima, Cultura y Deportes.

Hay dos formatos:

| Formato | Qué es | Dónde se ve |
| --- | --- | --- |
| **Noticia** | Lo que ha pasado, en corto: titular, entradilla, 2 a 4 puntos, por qué te importa y fuentes. | Portada (Flash y lista), `/noticia/<id>` |
| **A fondo** | Un artículo de 600 a 900 palabras que **explica un tema** que afecta a la vida de los jóvenes. | Tarjeta en la portada, `/a-fondo/<id>` y `/a-fondo` |

## 2. pulso funciona solo

Desde el 6 de diciembre de 2026, **nadie revisa nada antes de que salga**. Nacho no aprueba ediciones, ni
escaletas, ni artículos: lo que hacéis se publica tal cual. Por eso:

- **Cada dato, con su fuente.** En caso de duda, **no se publica**. Es mejor no publicar que equivocarse.
- **Nada inventado**: ni cifras, ni citas, ni horas, ni titulares de otros medios.
- **Neutralidad**: mismo trato a todos los partidos, sin adjetivos valorativos.
- Si te equivocas y lo ves después, se corrige con una noticia nueva que **sustituye** a la vieja (AGENTE.md, paso 5).

### Cuándo avisar a Nacho (y cuándo no)

A Nacho **solo se le escribe para decisiones importantes**, como mucho 3 avisos al día (el servidor rechaza el
cuarto). Escribe `aviso.json` y envíalo con `python3 scripts/enviar.py aviso.json`:

```json
{ "aviso": { "asunto": "Frase corta", "texto": "Qué pasa, qué opciones hay y qué harías tú.", "enlace": "https://pulso.com.es/…" } }
```

**Sí** es motivo de aviso:

- Algo que puede tener **consecuencias legales** o de reputación: una noticia publicada con un dato falso que
  afecta a una persona, una queja seria, un tema muy delicado (un suceso con menores, una acusación…).
- Algo que **no funciona** y no puedes arreglar tú: la entrega falla dos veces seguidas, falta una clave,
  Buffer rechaza todo, la web no responde.
- Una decisión **que no te toca**: cambiar la línea editorial, abrir una serie nueva, una colaboración.

**No** es motivo de aviso: una ronda sin novedades, una foto que no encuentras, una noticia que dudas si
publicar (no la publiques), el resumen de lo que has hecho (va en tu respuesta final, que queda registrada).

La **Última hora** también le llega por email: úsala solo cuando de verdad no pueda esperar.

## 3. Quién hace qué: tres tareas y una jerarquía

```
                         Nacho (editor)
              solo decisiones importantes, por aviso
                              │
                 ┌────────────┴────────────┐
                 │  1. MAÑANA  (6:30)       │  manda: marca el día
                 │  edición + temas del día │
                 │  + escaleta de la mañana │
                 └────────────┬────────────┘
                              │ lo que publica es el punto de partida de:
              ┌───────────────┴───────────────┐
   ┌──────────┴──────────┐         ┌──────────┴──────────┐
   │ 2. RONDA (cada hora, │         │ 3. MEDIODÍA (12:20)  │
   │    8:10 a 23:10)     │         │ A fondo (lun. a vie.)│
   │ lo nuevo, al momento │         │ + escaleta de tarde  │
   └──────────────────────┘         └──────────────────────┘
```

**1. Mañana (6:30).** Es la que manda: decide de qué va el día.

- Publica la **edición de la mañana** (AGENTE.md): 16 noticias, 12 propuestas, una destacada y los momentos.
  Sale sola a las 7:00.
- Elige los **temas del día**: los 3 a 5 asuntos que seguiremos. No hay que enviarlos aparte: son la destacada y
  las noticias de importancia 4 y 5. Las rondas las siguen.
- Prepara la **escaleta de redes de la mañana** (COMMUNITY.md, tanda `manana`): piezas de 7:45 a 13:00 sobre
  las noticias de la edición.

**2. Ronda (cada hora, de 8:10 a 23:10).** Una sola tarea.

- Mira lo publicado y busca lo que ha pasado **desde la última noticia**. Empieza por los temas del día
  (¿hay novedades de la destacada y de las de importancia 4 y 5?) y luego el resto de secciones.
- Publica de 1 a 3 noticias **solo si hay algo nuevo**. Si no, «Ronda sin novedades».
- Actualiza los momentos: `tarde` en la primera ronda después de las 13:30 y `noche` en la primera después de las 20:00.
- Si algo es de primera magnitud, Última hora.
- En las de hora impar (9:10 a 23:10), además, **«Lo que se habla»**: las tendencias de redes explicadas y
  comprobadas (AGENTE.md). Se hace aunque no haya noticias nuevas.

**3. Mediodía (12:20).**

- **De lunes a viernes, un artículo A fondo** (sección 4). Sábado y domingo, no.
- La **escaleta de tarde y noche** (COMMUNITY.md, tanda `tarde`): piezas de 13:30 a 22:00 sobre lo publicado
  hasta ese momento (lo de la mañana y lo de las rondas) y, si hay A fondo, una pieza que lo lleve.

## 4. A fondo: el artículo de interés

Un artículo al día laborable que **explica** algo, no que cuenta una noticia. La pregunta es: ¿qué tema de
estos días afecta a la vida de alguien de 16 a 30 años y nadie se lo ha explicado bien?

- **Temas**: vivienda y alquiler, primer trabajo y contratos, sueldos y dinero (nómina, impuestos, ahorro),
  estudios y becas, salud (sueño, salud mental explicada con fuentes médicas, alimentación), tecnología e IA,
  clima, derechos (como inquilino, como trabajador, como consumidor), cómo funciona algo de la política o la
  economía que está en las noticias (una investidura, la inflación, un decreto).
- **Que venga de la actualidad**: mejor si sale de una noticia de estos días («La ley de vivienda, explicada»).
- **No repitas** un tema de las últimas 4 semanas: mira `https://pulso.com.es/api/articulos?n=30`.
- **Sin opinión**: se explica, con datos y fuentes. Si hay debate, se cuentan las posturas con el mismo trato.
- **600 a 900 palabras**, frases cortas, segunda persona («si te suben el alquiler…»), cero jerga.
- **Al menos 3 fuentes**, a poder ser oficiales (BOE, INE, ministerios, Banco de España, OMS, universidades) y
  medios de referencia. Cada cifra, con su fuente.
- **Foto**: como en las noticias, solo con `scripts/fotos.py`; si no hay una buena, sin foto.

Se escribe en `articulo.json` y se publica con `python3 scripts/enviar.py articulo.json` (sale al momento):

```json
{
  "id": "alquiler-joven-explicado",
  "titulo": "Por qué alquilar se come la mitad de tu sueldo (y qué puedes hacer)",
  "entradilla": "Una o dos frases: de qué va y qué te vas a llevar.",
  "tema": "economia",
  "claves": ["Lo más importante en una frase", "…", "…"],
  "cuerpo": [
    { "h": "Qué está pasando" },
    { "p": "Párrafo. Puede llevar [enlaces a la fuente](https://www.ine.es/…)." },
    { "dato": "47 %", "texto": "del sueldo de un menor de 30 se va en el alquiler" },
    { "h": "Qué puedes hacer" },
    { "lista": ["Paso o consejo concreto", "…"] }
  ],
  "fuentes": [{ "medio": "INE", "url": "https://…" }, { "medio": "…", "url": "https://…" }],
  "imagen": null
}
```

- `tema`: una de las secciones (`espana`, `sociedad`, `mundo`, `economia`, `ciencia`, `tecnologia`, `clima`,
  `cultura`, `deportes`, `elecciones` para política).
- `claves`: 2 a 4 frases para quien solo lee el «En corto».
- `cuerpo`: subtítulos (`h`), párrafos (`p`), listas (`lista`) y como mucho 2 cifras grandes (`dato`, la cifra
  en 14 caracteres como mucho). Nada de HTML: no se ve.
- Si el servidor devuelve errores (pocas palabras, faltan fuentes…), corrígelos y reenvía con el mismo `id`.

## 5. El día en una tabla

| Hora (Madrid) | Qué sale | Quién |
| --- | --- | --- |
| 6:30 | Edición de la mañana (sale a las 7:00) y escaleta de la mañana | Mañana |
| 7:45 a 13:00 | Posts de la mañana en Bluesky y X (Buffer, solos) | Mañana |
| 8:10 a 23:10, cada hora | Noticias nuevas, si las hay | Ronda |
| 12:20 | A fondo (lunes a viernes) y escaleta de tarde | Mediodía |
| 13:30 a 22:00 | Posts de tarde y noche (Buffer, solos) | Mediodía |

TikTok queda en pausa: necesita vídeo y aún no se hace solo. No se preparan piezas de TikTok.
