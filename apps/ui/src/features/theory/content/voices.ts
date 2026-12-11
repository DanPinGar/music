import { md, tx } from "../text";
import type { Section } from "../topics";

export const voices: Section = {
  id: "voices",
  title: tx("Conducción de voces", "Voice leading"),
  summary: tx(
    "Cómo se mueven las voces de un acorde al siguiente: la sensible, la séptima, las quintas y octavas paralelas.",
    "How the voices move from one chord to the next: the leading tone, the seventh, parallel fifths and octaves.",
  ),
  topics: [
    {
      id: "voices.intro",
      title: tx("Las voces y sus movimientos", "Voices and their motion"),
      body: tx(
        md`
          La armonía tonal se piensa como **voces** que cantan a la vez: en el coral, **soprano,
          contralto, tenor y bajo**. Cada voz debe ser una línea que se pueda cantar, y las voces
          deben sonar independientes. Entre dos voces hay cuatro **movimientos**:

          - **Paralelo**: las dos se mueven en la misma dirección y mantienen el intervalo.
          - **Directo** (o similar): la misma dirección, distinto intervalo.
          - **Contrario**: en direcciones opuestas. Es el que más independiza las voces.
          - **Oblicuo**: una se mueve y la otra se queda.

          La regla de oro: mover cada voz lo menos posible, mantener las notas comunes y que el bajo
          y la voz de arriba vayan a menudo por movimiento contrario. En el piano la escritura es
          más libre (los acordes se doblan y cambian de número de notas), pero las líneas
          principales siguen estas reglas.
        `,
        md`
          Tonal harmony is thought of as **voices** singing together: in a chorale, **soprano,
          alto, tenor and bass**. Each voice should be a singable line, and the voices should
          sound independent. Between two voices there are four kinds of **motion**:

          - **Parallel**: both move the same way and keep their interval.
          - **Similar**: the same way, a different interval.
          - **Contrary**: opposite ways. It makes voices the most independent.
          - **Oblique**: one moves and the other stays.

          The golden rule: move each voice as little as possible, keep common tones, and let the
          bass and the top voice often move in contrary motion. Piano writing is freer (chords
          are doubled and change their number of notes), but the main lines still follow these
          rules.
        `,
      ),
      examples: [
        {
          notes:
            "C4:2 E4:2, D4:2 F4:2 | C4:2 E4:2, D4:2 A4:2 | D4:2 G4:2, C4:2 A4:2 | C4:2 E4:2, C4:2 F4:2",
          caption: tx(
            "Movimiento paralelo, directo, contrario y oblicuo.",
            "Parallel, similar, contrary and oblique motion.",
          ),
          labels: [
            null,
            tx("paralelo", "parallel"),
            null,
            tx("directo", "similar"),
            null,
            tx("contrario", "contrary"),
            null,
            tx("oblicuo", "oblique"),
          ],
        },
      ],
    },
    {
      id: "voices.leading_tone",
      title: tx("La sensible", "The leading tone"),
      body: tx(
        md`
          La **sensible** (el séptimo grado, a un semitono de la tónica) tiene una tendencia
          fuerte a **subir a la tónica**, sobre todo en la voz de arriba y en las cadencias. Por eso:

          - no se dobla: dos sensibles tendrían que subir las dos y harían octavas paralelas;
          - en una voz interior puede, a veces, bajar a la quinta del acorde de tónica (la
            «sensible frustrada»), para que el acorde final esté completo.

          Cuando el análisis comenta la sensible, suele ser porque resuelve (o no) de forma
          notable.
        `,
        md`
          The **leading tone** (the seventh degree, a half step below the tonic) strongly tends
          to **rise to the tonic**, above all in the top voice and at cadences. Therefore:

          - it is not doubled: two leading tones would both have to rise and make parallel
            octaves;
          - in an inner voice it may sometimes fall to the fifth of the tonic chord (a "frustrated"
            leading tone), so the final chord is complete.

          When the analysis remarks on the leading tone, it is usually because it resolves (or
          does not) in a notable way.
        `,
      ),
      examples: [
        {
          notes: "G3 F4 G4 B4! =V7 ^G7, C3:2 E4:2 G4:2 C5:2 =I ^C",
          key: "C major",
          caption: tx("Si, la sensible, sube a Do.", "B, the leading tone, rises to C."),
        },
      ],
      find: { voice: ["leading_tone"] },
    },
    {
      id: "voices.seventh",
      title: tx("La séptima", "The seventh"),
      body: tx(
        md`
          La **séptima** de un acorde es una disonancia y **baja por grado** al resolver: en
          \`V7\` → \`I\` de Do mayor, Fa baja a Mi. Si está en el bajo (\`V42\`), el bajo baja y el
          acorde siguiente queda en primera inversión (\`I6\`). Lo mismo vale para la séptima de
          \`ii7\`, \`viio7\` y las dominantes secundarias. Una séptima que sube o salta suele
          merecer comentario.
        `,
        md`
          A chord's **seventh** is a dissonance and **falls by step** as it resolves: in \`V7\` →
          \`I\` in C major, F falls to E. If it is in the bass (\`V42\`), the bass falls and the
          next chord ends up in first inversion (\`I6\`). The same holds for the seventh of
          \`ii7\`, \`viio7\` and secondary dominants. A seventh that rises or leaps usually deserves
          a remark.
        `,
      ),
      examples: [
        {
          notes: "F3! G4 B4 D5 =V42 ^G7/F, E3:2 G4:2 C5:2 E5:2 =I6 ^C/E",
          key: "C major",
          caption: tx(
            "`V42` – `I6`: la séptima, Fa, baja a Mi en el bajo.",
            "`V42` – `I6`: the seventh, F, falls to E in the bass.",
          ),
        },
      ],
      find: { voice: ["seventh"] },
    },
    {
      id: "voices.parallels",
      title: tx("Quintas y octavas paralelas", "Parallel fifths and octaves"),
      body: tx(
        md`
          Dos voces que van de una **5ª justa a otra** (o de una **octava a otra**) por movimiento
          paralelo hacen **quintas** (u **octavas**) **paralelas**. En la armonía clásica se
          evitan: las dos voces se funden en una y la textura pierde una voz. Se corrigen con
          movimiento contrario u oblicuo.

          Fuera de la escritura a cuatro voces son normales: las octavas que doblan una melodía en
          el piano, o las quintas paralelas de Debussy y del jazz, buscadas por su color.
        `,
        md`
          Two voices moving from one **perfect 5th to another** (or from one **octave to
          another**) in parallel motion make **parallel fifths** (or **octaves**). Classical
          harmony avoids them: the two voices merge into one and the texture loses a voice. They
          are fixed with contrary or oblique motion.

          Outside four-part writing they are normal: octaves doubling a melody on the piano, or
          the parallel fifths of Debussy and of jazz, sought for their colour.
        `,
      ),
      examples: [
        {
          notes: "C3! G3! E4 C5 ^C, D3! A3! F4 D5 ^Dm",
          caption: tx(
            "Mal en el coral: Do–Sol → Re–La (quintas) y Do–Do → Re–Re (octavas) en paralelo.",
            "Wrong in a chorale: C–G → D–A (fifths) and C–C → D–D (octaves) in parallel.",
          ),
        },
      ],
      find: { voice: ["parallel_fifths", "parallel_octaves"] },
    },
    {
      id: "voices.direct",
      title: tx("Quintas y octavas directas", "Direct fifths and octaves"),
      body: tx(
        md`
          Las voces extremas (bajo y soprano) llegan a una **5ª o una octava por movimiento
          directo**, con un **salto** en la soprano: son quintas u octavas **directas** (u
          ocultas). Se oyen casi como paralelas. Se aceptan cuando la soprano se mueve por grado.
        `,
        md`
          The outer voices (bass and soprano) reach a **5th or an octave in similar motion**,
          with a **leap** in the soprano: these are **direct** (or hidden) fifths or octaves. They
          sound almost like parallels. They are accepted when the soprano moves by step.
        `,
      ),
      examples: [
        {
          notes: "C3 G4 C5 E5 ^C, G3! G4 B4 G5! ^G",
          caption: tx(
            "Bajo y soprano suben a la octava Sol–Sol, la soprano saltando.",
            "Bass and soprano rise to the octave G–G, the soprano leaping.",
          ),
        },
      ],
      find: { voice: ["direct_fifths"] },
    },
    {
      id: "voices.other",
      title: tx("Otras observaciones", "Other remarks"),
      body: tx(
        md`
          Las demás observaciones de conducción de voces del análisis tratan de cosas como:

          - **Duplicaciones**: en estado fundamental se dobla la fundamental; no se dobla la
            sensible ni la séptima.
          - **Intercambio de voces**: dos voces se cambian las notas (bajo Do–Mi, soprano Mi–Do),
            a menudo con un acorde de paso en medio.
          - **Falsa relación**: una nota y su versión alterada en voces distintas, seguidas (Fa en
            una, Fa♯ en otra).
          - **Cruce de voces**: una voz pasa por debajo (o encima) de la vecina.
          - Las **líneas** que importan en una textura de piano: un bajo que baja por grados, una
            voz interior cromática, una melodía que se dobla en octavas.
        `,
        md`
          The analysis's other voice-leading remarks deal with things like:

          - **Doubling**: in root position the root is doubled; never the leading tone nor the
            seventh.
          - **Voice exchange**: two voices swap notes (bass C–E, soprano E–C), often with a
            passing chord between.
          - **Cross relation**: a note and its altered form in different voices, one after the
            other (F in one, F♯ in another).
          - **Voice crossing**: a voice goes below (or above) its neighbour.
          - The **lines** that matter in a piano texture: a bass falling by step, a chromatic inner
            voice, a melody doubled in octaves.
        `,
      ),
      find: { voice: ["other"] },
    },
  ],
  questions: [
    {
      topic: "voices.leading_tone",
      prompt: tx("¿Por qué no se dobla la sensible?", "Why isn't the leading tone doubled?"),
      options: [
        tx(
          "Porque las dos tendrían que subir a la tónica y harían octavas paralelas",
          "Because both would have to rise to the tonic and make parallel octaves",
        ),
        tx("Porque suena demasiado fuerte", "Because it sounds too loud"),
        tx("Porque no pertenece al acorde", "Because it does not belong to the chord"),
        tx("Porque es una nota extraña", "Because it is a non-chord tone"),
      ],
      explanation: tx(
        "La sensible tiende a subir a la tónica; doblada, las dos voces irían juntas.",
        "The leading tone tends to rise to the tonic; doubled, both voices would move together.",
      ),
    },
    {
      topic: "voices.seventh",
      prompt: tx(
        "¿Cómo resuelve normalmente la séptima de un acorde?",
        "How does a chord's seventh normally resolve?",
      ),
      options: [
        tx("Bajando por grado", "Down by step"),
        tx("Subiendo por grado", "Up by step"),
        tx("Saltando a la fundamental", "Leaping to the root"),
        tx("Manteniéndose", "Staying where it is"),
      ],
      explanation: tx("En `V7` – `I` de Do, Fa baja a Mi.", "In `V7` – `I` in C, F falls to E."),
    },
    {
      topic: "voices.parallels",
      prompt: tx(
        "¿Por qué se evitan las quintas paralelas en el coral?",
        "Why are parallel fifths avoided in a chorale?",
      ),
      options: [
        tx(
          "Porque las dos voces se funden en una y se pierde independencia",
          "Because the two voices merge and lose their independence",
        ),
        tx("Porque la quinta es disonante", "Because the fifth is dissonant"),
        tx("Porque suenan desafinadas", "Because they sound out of tune"),
        tx("Porque cambian la tonalidad", "Because they change the key"),
      ],
      explanation: tx(
        "La 5ª justa es tan consonante que dos voces en quintas seguidas suenan como una sola reforzada.",
        "The perfect 5th is so consonant that two voices in successive fifths sound like a single reinforced one.",
      ),
    },
    {
      topic: "voices.intro",
      prompt: tx(
        "¿Qué movimiento hacen dos voces que van en direcciones opuestas?",
        "What motion do two voices going opposite ways make?",
      ),
      options: [
        tx("Contrario", "Contrary"),
        tx("Paralelo", "Parallel"),
        tx("Directo", "Similar"),
        tx("Oblicuo", "Oblique"),
      ],
      explanation: tx(
        "Es el que más independiza las voces; en el oblicuo una se queda quieta.",
        "It makes the voices the most independent; in oblique motion one stays still.",
      ),
    },
  ],
};
