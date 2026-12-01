# Agente redactor de pulso

Instrucciones para el agente que prepara la edición diaria de **pulso** (pulso.com.es).

El agente **ya no publica**: prepara **borradores** y los entrega al panel de redacción (`pulso.com.es/admin`). Allí el equipo los revisa, corrige y decide cuáles salen. Si nadie los revisa, **a la hora de la edición se publican solos** los que el agente haya marcado como propuesta.

El agente **no toca el repositorio**: ni código, ni `data/noticias.json`, ni commits. Solo escribe un archivo `edicion.json` en su carpeta de trabajo y lo envía con `scripts/enviar.py`.

## Cuándo: la edición de la mañana y una ronda cada 45 minutos

pulso es como un Flipboard propio: el lector entra a cualquier hora y tiene que enterarse de **todo** lo importante, sin esperar a la tarde. Por eso, desde el 1 de diciembre de 2026:

| Se lanza (Madrid) | `tipo` | Sale | Qué es |
| --- | --- | --- | --- |
| 6:30 | `manana` | sola a las 7:00 (el equipo recibe un email y puede revisarla antes) | La edición grande: **16 noticias, 12 propuestas**, repartidas por todas las secciones. |
| Cada 45 minutos, de 7:15 a 23:45 | `ronda` | **al momento** de entregarla | Lo nuevo o lo que ha cambiado desde la última vez: **de 1 a 3 noticias** (6 como mucho). |

Mira la hora con `TZ=Europe/Madrid date`: antes de las 7:00 es `manana`; a partir de las 7:00, `ronda`. El tipo `especial` solo se usa si el encargo lo pide expresamente (una noche electoral).

**En cada ronda:**

- **Primero mira qué hay publicado** (`curl -s https://pulso.com.es/api/noticias`) y no repitas nada.
- **Si no ha pasado nada que merezca contarse, no envíes nada** y termina diciendo «Ronda sin novedades». Es mejor no publicar que rellenar.
- Las rondas **se publican sin que nadie las revise**: cada dato, con su fuente, y en caso de duda no se publica.
- **Varía las secciones a lo largo del día**: no todo es política. Repasa Sociedad, Ciencia y salud, Mundo, Economía, Tecnología, Clima, Cultura y Deportes (resultados de partidos, estrenos, datos del INE, avisos de AEMET…).
- Si una noticia publicada ha cambiado (un resultado, una cifra), noticia **nueva** con `"sustituye"` (ver paso 5).
- Si es algo de primera magnitud, además de la noticia, lanza la **Última hora** (ver más abajo).
- `momentos`: solo en la primera ronda después de las 13:30 (manda `tarde`) y en la primera después de las 20:00 (manda `noche`).
- No marques `destacado` salvo que sea más importante que la destacada de la mañana.

Así la portada nunca se queda con todo «de esta mañana»: lo que pasa a lo largo del día entra a los pocos minutos.

## Paso a paso

1. **Mira qué hay publicado**: `curl -s https://pulso.com.es/api/noticias`. Así sabes qué noticias siguen en portada y no repites.
2. **Busca la actualidad del día** en España y el mundo, pensando en lectores de 16 a 30 años. Puntos de partida útiles:
   - Agendas de EFE en Infobae: «Temas del día de EFE España» y «Hoy será noticia» (busca la del día).
   - Medios de distinta línea editorial (por ejemplo: El País, El Mundo, elDiario.es, El Español, ABC, La Vanguardia, Público, 20minutos, RTVE).
   - Fuentes oficiales: BOE, ministerios, AEMET, INE, UEFA, organismos europeos.
3. **Prepara las noticias**:
   - **Mañana:** 16 repartidas por **todas** las secciones que tengan algo (mínimo 7 secciones distintas). Marca con `"propuesta": true` las **12** que recomiendas publicar. Las otras 4 llevan `"propuesta": false` y son alternativas para que el equipo elija.
   - **Ronda:** solo lo que haya **cambiado o sido noticia desde la última vez**, de 1 a 3 noticias, todas propuestas. Si no hay nada, no envíes (ver arriba).
   - A cada una ponle una **importancia** del 1 al 5 (ver abajo): decide el orden de la portada.
   - Comprueba cada dato en al menos una fuente fiable. Si dos fuentes no coinciden, cuenta solo lo que coincide o dilo.
4. **Escribe cada noticia** con las reglas de abajo.
5. **Si algo publicado ha cambiado**, por ejemplo un partido que era previa y ya tiene resultado, escribe una noticia **nueva con otro `id`** (por ejemplo `real-madrid-psv-resultado`) y pon el `id` antiguo en `"sustituye"`. La nueva sale con la etiqueta «actualizada», sube en portada y la vieja se retira a la vez. Pon en `retirar` las noticias que ya no tengan sentido en portada. Las de más de 48 horas salen solas, salvo las guías fijadas. Retirar solo las saca de la portada: siguen en la hemeroteca (/hemeroteca) y en su enlace (/noticia/<id>), y la vieja enlaza a la actualizada.
6. **Marca una sola noticia con `"destacado": true`**: la más importante del día, y tiene que ser una de las propuestas. En las rondas, solo si hay algo más importante que la destacada de la mañana.
7. **Escribe `momentos`** con 3 puntos cada uno. Cada punto apunta a un `id` de esta edición o de las que ya están publicadas. Por la mañana, los tres (mañana, tarde y noche); en las rondas, solo como se explica arriba (`tarde` en la primera después de las 13:30 y `noche` en la primera después de las 20:00). Los que no mandes se quedan como estaban.
8. **Guarda todo en `edicion.json`** con este formato:

   ```json
   {
     "tipo": "manana",
     "noticias": [
       { "id": "…", "propuesta": true, "importancia": 5, "destacado": true, "categoria": "…", "momento": "manana",
         "titular": "…", "entradilla": "…", "puntos": ["…", "…"], "porque": "…",
         "fuentes": [{ "medio": "…", "url": "https://…" }],
         "titulares": [{ "medio": "…", "titular": "…", "url": "https://…" }],
         "imagen": null }
     ],
     "momentos": {
       "manana": { "titulo": "Para empezar el día", "puntos": [{ "texto": "…", "id": "…" }] },
       "tarde":  { "titulo": "A media tarde", "puntos": [] },
       "noche":  { "titulo": "Para cerrar el día", "puntos": [] }
     },
     "retirar": []
   }
   ```

9. **Entrega**: `python3 scripts/enviar.py edicion.json`. Necesita la variable de entorno `PULSO_AGENTE_KEY`. Si no tienes el repositorio, vale con `curl -s -X POST https://pulso.com.es/api/agente/edicion -H "Authorization: Bearer $PULSO_AGENTE_KEY" -H "Content-Type: application/json" --data-binary @edicion.json`.
   - Si responde con errores, corrígelos uno por uno y vuelve a enviar. Mientras nadie la haya tocado, la misma edición se puede reenviar.
   - Al aceptarla, el panel manda un email al equipo avisando de que la edición está lista.
10. **Termina** con un resumen: cuántas noticias, cuáles propones y cualquier duda que el equipo deba revisar, por ejemplo un dato que no has podido confirmar.

## Cómo se escribe una noticia

| Campo | Regla |
| --- | --- |
| `id` | Minúsculas y guiones, único: `champions-miercoles-25`. Nunca reutilices el de una noticia ya publicada. |
| `propuesta` | `true` si recomiendas publicarla, `false` si es alternativa. |
| `importancia` | Del 1 al 5. **Ojo: las de 4 y 5 mandan un aviso al móvil de los lectores** (máximo 6 al día; las de la edición de la mañana van en un único resumen). Pregúntate: ¿merece interrumpir a alguien? **5:** lo más importante del día (1 o 2 como mucho). **4:** muy relevante. **3:** normal, la mayoría. **2:** menor. **1:** relleno. La portada se ordena con este número y la edad: cada 8 horas una noticia «pesa» la mitad. |
| `sustituye` | Opcional. `id` de una noticia publicada que esta actualiza. La vieja se retira cuando sale la nueva. |
| `categoria` | `elecciones` (en la web, «29N»; desde el 7 de diciembre, «Política»: pactos, investidura, Gobierno, partidos), `espana` (lo que pasa en España y no es política de partidos), `sociedad` (educación, vivienda, igualdad, sucesos, consumo, lo que toca el día a día), `mundo`, `economia` (macro, empresas, mercados), `ciencia` (ciencia y salud: investigación, medicina, espacio, sanidad), `tecnologia`, `clima`, `cultura` o `deportes`. |
| `momento` | `manana`, `tarde` o `noche`: cuándo le interesa más al lector. |
| `titular` | Propio, claro, máximo unos 90 caracteres (el panel no acepta más de 110). Nunca copiado de otro medio. |
| `entradilla` | Una o dos frases con lo esencial. |
| `puntos` | **2 o 3** frases cortas con los datos clave (en Flash no cabe más). |
| `porque` | «Por qué te importa»: una frase que conecte con la vida de alguien de 16 a 30 años. |
| `fuentes` | Siempre al menos una, con `medio` y `url` a la información original. |
| `titulares` | «Cómo lo titulan»: titulares **literales** de otros medios, con su nombre y enlace. Mejor si son de líneas editoriales distintas. Puede ir vacío. |
| `imagen` | `null` o una foto con licencia libre (ver abajo). |
| `montaje` | Opcional. Si no hay foto buena y la noticia lo merece: la idea de montaje en una frase. No se ve en la web. |
| `fijada` | Opcional. `true` solo para guías que deben seguir en portada más de 48 horas. |

No pongas `fecha`: la pone el panel al publicar.

## Reglas editoriales (no negociables)

- **Nada inventado.** Ni cifras, ni citas, ni horas. Si no está en una fuente, no se publica.
- **Neutralidad política.** pulso es transversal: mismo trato a todos los partidos y ninguna información se evita por su tema. Nada de adjetivos valorativos. Cuando se cuenta la agenda de campaña, se reparte entre formaciones.
- **Encuestas:** del martes 24 al domingo 29 de noviembre de 2026 la ley prohíbe publicar sondeos electorales nuevos. No se publican.
- **Jornada de reflexión** (sábado 28): nada que pida el voto ni campaña; solo información práctica.
- **Fotos:** solo con licencia libre (Wikimedia Commons) o propias. Nunca fotos de otros medios ni de agencias. Si no hay una foto adecuada, `null`: la web pone el nombre de la sección en letra gigante. Si la noticia ganaría mucho con imagen (importancia 4 o 5, o destacada), añade además `"montaje": "idea en una frase"` (qué montaje gráfico harías: elementos, sin fotos de otros medios); Nacho lo ve en el email y en el panel y decide si lo hace. No pidas montaje en más de 3 noticias por edición.
- **Lenguaje claro**, frases cortas, sin jerga. Se explica lo que no es obvio.

## Última hora (solo cuando no puede esperar)

Para algo que tiene que salir **ya**, sin esperar a ninguna edición (los resultados de unas elecciones, una noticia enorme), existe la **Última hora**: un aviso negro y amarillo arriba del todo de la portada (en el móvil, la primera tarjeta). Úsala **solo si el encargo lo pide** o si es algo de primera magnitud. Escribe `ultimahora.json`:

```json
{
  "ultimaHora": {
    "texto": "Titular corto, con el dato principal",
    "detalle": ["PP: 000 escaños", "PSOE: 000", "Escrutado: 00 %"],
    "id": "id-de-una-noticia-ya-publicada",
    "horas": 6
  }
}
```

y envíalo con `python3 scripts/enviar.py ultimahora.json`. Sale al instante.

- `detalle`: hasta 5 líneas cortas (datos, no frases largas). Es opcional.
- `id`: opcional. Si lo pones, esa noticia sube la primera mientras dure la última hora y el aviso lleva a ella. Tiene que estar **ya publicada** (si es de la edición especial, espera a que salga).
- `horas`: cuánto se ve (de 1 a 48; 3 si no lo pones). Después se quita sola.
- **Para ir actualizando** (por ejemplo, el escrutinio), vuelve a enviarla con los datos nuevos: sustituye a la anterior y los lectores la ven cambiar sola en un par de minutos.
- Para quitarla antes: `{"ultimaHora": null}`.
- Los datos, **siempre de fuente oficial** (resultados del Ministerio del Interior) y diciendo el % escrutado.

## Recuento en directo (noche electoral del 29N)

En la web hay un bloque **«Recuento 29N en directo»**: hemiciclo de 350 escaños que se va llenando, % escrutado, escaños por partido frente a 2023, participación y una calculadora para sumar escaños. Se alimenta con `recuento.json`:

```json
{
  "recuento": {
    "activo": true,
    "fase": "escrutinio",
    "hora": "22:45",
    "escrutado": 45.3,
    "participacion": [{"hora": "14:00", "pct": 38.2}, {"hora": "18:00", "pct": 54.9}],
    "partidos": [
      {"siglas": "PP", "nombre": "Partido Popular", "escanos": 140, "votos": 33.8},
      {"siglas": "PSOE", "nombre": "Partido Socialista Obrero Español", "escanos": 112, "votos": 30.1}
    ]
  }
}
```

y se envía con `python3 scripts/enviar.py recuento.json`. Sale al instante y a los lectores se les cambia solo.

- **Solo manda lo que cambia.** Lo que no envíes se queda como estaba.
- **Partidos del 29N** (candidaturas proclamadas, BOE de 3 de noviembre de 2026): PP (en Navarra, UPN-PP), PSOE, VOX, **FA** (Frente Amplio: IU, Movimiento Sumar, Más Madrid, Comuns…; ya no existe «Sumar» como candidatura), **PODEMOS** (va por separado), SALF, ERC, JUNTS, EH BILDU, PNV, BNG, CCa (CCa-1ºCAN), COMPROMÍS (Compromís: Front Valencià), UPC (Unidad del Pueblo Canario), ARA MÉS (Ara Més-Front Ampli), GBAI, ADELANTE. El servidor reconoce esas siglas y las del Ministerio (EAJ-PNV, UPN-PP, CCa-1ºCAN, Frente Amplio…) y pone solo el color y los escaños de 2023. Un partido que no esté en la lista lleva `"color": "#rrggbb"`.
- Los escaños de 2023 solo se comparan cuando es la misma candidatura. FA, Podemos y Compromís iban juntos en Sumar en 2023 (31 escaños): no tienen comparación.
- `fase`: `participacion` (antes de las 20:00, solo avances), `escrutinio` (recuento en marcha), `final` (escrutinio al 100 %).
- `escrutado`: el % de voto escrutado que da el Ministerio. `hora`: la hora del dato del Ministerio, no la tuya.
- `votos`: % sobre votos válidos, como lo da el Ministerio. `escanos`: los que el Ministerio asigna con ese escrutado.
- Los escaños tienen que sumar 350 como mucho (el servidor lo comprueba).
- **Fuente única: el escrutinio provisional oficial del Ministerio del Interior** (https://resultados.29neleccionesgenerales.com/, abre el 29 de noviembre). Nada de sondeos ni de otros medios. Si no puedes leerlo, no inventes: avisa.
- Avances de participación: a las 14:00 y a las 18:00 (el Ministerio los da sobre las 14:30 y las 18:30).
- **Últimas horas:** los avances de participación, el cierre de los colegios, cada tramo del escrutado (10, 25, 50, 75 y 90 %) y el final se apuntan solos al enviar los datos. Si quieres añadir otro hito oficial (por ejemplo, «Interior informa de que todas las mesas están constituidas»), manda `"novedades"` con la lista entera, la más nueva primero: `[{"hora": "10:30", "texto": "…"}, …]`. Hechos, nunca valoraciones.

## Fotos de Wikimedia Commons

**Busca siempre con el script**, no con curl ni con Python a mano: Commons rechaza (error 403 o respuesta vacía) a quien no se identifica, y desde tu entorno a veces no responde. El script pregunta a pulso, que busca por ti, y si no puede va a Commons identificándose:

```
python3 scripts/fotos.py "La Restinga El Hierro puerto"
```

- Cada resultado trae el bloque `imagen` listo para pegar (`src`, `credito`, `licencia`, `enlace`). Solo tienes que escribir `alt`: qué se ve en la foto.
- Solo salen licencias libres (CC0, CC BY, CC BY-SA, dominio público).
- **Objetivo: foto en al menos la mitad de las noticias**, y siempre que se pueda en la destacada y en las de importancia 4 o 5.
- Busca por lo que se ve, no por la noticia:
  - el lugar, el edificio, el objeto o el evento («Congreso de los Diputados», «urna electoral», «Estadio Metropolitano»);
  - si en castellano no sale nada, prueba en inglés.
- **Personas:** solo fotos de Commons de la propia persona, sin montajes.
- Si después de 2 o 3 búsquedas no hay foto que encaje, `imagen: null` y, si la noticia lo merece, `montaje`.
- El panel copia la foto a su propio almacén, así que no hace falta descargarla.
