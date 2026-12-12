/**
 * The Glossary tab's words and concepts: what a word of the analyses means (vamp, stride,
 * stretto, morendo…), in both languages, with an example to hear when sound explains it best.
 * The analyses and the theory link each of these words here wherever they use it.
 */

import { md, type Text, tx } from "@/features/theory/text";
import type { ExampleSpec } from "@/features/theory/topics";

export type CategoryId = "jazz" | "form" | "texture" | "melody" | "rhythm" | "tempo" | "dynamics";

export interface Category {
  readonly id: CategoryId;
  readonly title: Text;
}

/** The kinds of words, in the order the tab offers them. */
export const CATEGORIES: readonly Category[] = [
  { id: "jazz", title: tx("Jazz y música popular", "Jazz and popular music") },
  { id: "form", title: tx("Forma y géneros", "Form and genres") },
  { id: "texture", title: tx("Textura y acompañamiento", "Texture and accompaniment") },
  { id: "melody", title: tx("Melodía y adornos", "Melody and ornaments") },
  { id: "rhythm", title: tx("Ritmo", "Rhythm") },
  { id: "tempo", title: tx("Tempo y carácter", "Tempo and character") },
  { id: "dynamics", title: tx("Dinámica y articulación", "Dynamics and articulation") },
];

export interface Term {
  /** Lowercase letters and hyphens: "vamp", "walking-bass". */
  readonly id: string;
  readonly category: CategoryId;
  /** Its headword in each language. */
  readonly title: Text;
  /**
   * Every way of writing it to find in a text, in either language, lowercase (case is ignored
   * when looking). Empty: it is never linked by itself.
   */
  readonly forms: readonly string[];
  /** What it is, in one line: the answer an exam offers. It never names the term. */
  readonly short: Text;
  /** More about it, in Markdown: `[text](#topic.id)` links to the theory, `#glossary/id` here. */
  readonly body?: Text;
  readonly example?: ExampleSpec;
  /** Its example can be told apart by ear from the others that can (an exam's ear questions). */
  readonly ear?: boolean;
  /** The theory topic that explains it further. */
  readonly topic?: string;
  /** Related terms. */
  readonly see?: readonly string[];
}

const jazz: readonly Term[] = [
  {
    id: "stride",
    category: "jazz",
    title: tx("Stride", "Stride"),
    forms: ["stride", "piano stride", "stride piano"],
    short: tx(
      "Estilo de piano en que la izquierda salta entre un bajo grave y un acorde en el registro medio",
      "A piano style whose left hand leaps between a low bass and a chord in the middle register",
    ),
    body: tx(
      md`
        Nace en Harlem en los años 20 a partir del [ragtime](#glossary/ragtime), con James P.
        Johnson, Fats Waller y Willie «The Lion» Smith. La **mano izquierda** toca un bajo en los
        tiempos 1 y 3 —nota sola, octava o décima— y un acorde en el 2 y el 4, una octava o más
        arriba; la derecha lleva la melodía. Thelonious Monk lo recupera en sus discos a piano
        solo.
      `,
      md`
        Born in 1920s Harlem out of [ragtime](#glossary/ragtime), with James P. Johnson, Fats
        Waller and Willie "The Lion" Smith. The **left hand** plays a bass on beats 1 and 3 —a
        single note, an octave or a tenth— and a chord on 2 and 4, an octave or more higher; the
        right hand carries the tune. Thelonious Monk brought it back in his solo piano records.
      `,
    ),
    example: {
      notes:
        "C2 ^C, E3 G3 C4, G1, E3 G3 C4 | F2 ^F, F3 A3 C4, C2, F3 A3 C4 | G1 ^G7, F3 G3 B3, D2, F3 G3 B3 | C2:2 ^C, E3:2 G3:2 C4:2",
      key: "C major",
      tempo: 132,
      caption: tx(
        "La izquierda del stride: bajo, acorde, bajo, acorde.",
        "A stride left hand: bass, chord, bass, chord.",
      ),
    },
    ear: true,
    topic: "form.textures",
    see: ["ragtime", "walking-bass"],
  },
  {
    id: "vamp",
    category: "jazz",
    title: tx("Vamp", "Vamp"),
    forms: ["vamp", "vamps", "vamping"],
    short: tx(
      "Fórmula corta de acordes que se repite mientras se espera la entrada del tema o del solista",
      "A short chord pattern repeated while waiting for the tune or the soloist to come in",
    ),
    body: tx(
      md`
        Dura uno, dos o cuatro compases y se repite las veces que haga falta, «hasta la señal»:
        en una introducción, antes de un solo o al final, para cerrar. Casi siempre alterna
        tónica y dominante, o un [ii–V](#glossary/ii-v-i). Mientras suena, la música está a la
        espera: no hay frase ni cadencia, solo un pulso armónico que se mantiene.
      `,
      md`
        It lasts one, two or four bars and repeats as often as needed, "until cue": in an
        introduction, before a solo or at the end, to close. It nearly always rocks between tonic
        and dominant, or a [ii–V](#glossary/ii-v-i). While it plays the music is waiting: no
        phrase, no cadence, just a harmonic pulse that keeps going.
      `,
    ),
    example: {
      notes: "D2 ^Dm7, F3 A3 C4, G1 ^G7, F3 B3 D4 | D2 ^Dm7, F3 A3 C4, G1 ^G7, F3 B3 D4",
      key: "C major",
      tempo: 120,
      caption: tx(
        "Un vamp de ii–V en Do: dos compases que se repiten hasta que entra el tema.",
        "A ii–V vamp in C: two bars repeated until the tune comes in.",
      ),
    },
    see: ["turnaround", "riff"],
  },
  {
    id: "walking-bass",
    category: "jazz",
    title: tx("Walking bass (bajo caminante)", "Walking bass"),
    forms: ["walking bass", "bajo caminante"],
    short: tx(
      "Línea de bajo con una nota en cada tiempo, que va por grados y arpegios de un acorde al siguiente",
      "A bass line with a note on every beat, moving by step and through the chord to the next one",
    ),
    body: tx(
      md`
        Es el bajo del swing y del bebop: cuatro negras por compás, la fundamental en el primer
        tiempo y una llegada al acorde siguiente por grado conjunto o por semitono. Al piano lo
        hace la izquierda, sobre todo en el [blues](#glossary/blues).
      `,
      md`
        The bass of swing and bebop: four quarter notes a bar, the root on the first beat and an
        approach to the next chord by step or half step. On the piano the left hand plays it,
        above all in the [blues](#glossary/blues).
      `,
    ),
    example: {
      notes: "C3 ^C, E3, G3, A3 | F2 ^F7, A2, C3, Eb3 | G2 ^G7, B2, D3, F3 | C3:4 ^C",
      key: "C major",
      tempo: 120,
      caption: tx(
        "Un walking bass: una negra por tiempo hasta el acorde siguiente.",
        "A walking bass: a quarter note per beat up to the next chord.",
      ),
    },
    ear: true,
    see: ["swing", "blues"],
  },
  {
    id: "turnaround",
    category: "jazz",
    title: tx("Turnaround", "Turnaround"),
    forms: ["turnaround", "turnarounds"],
    short: tx(
      "Enlace de acordes al final de una sección que lleva de vuelta a su comienzo",
      "A string of chords at the end of a section that leads back to its start",
    ),
    body: tx(
      md`
        Los dos últimos compases de un A o de un blues no se quedan en la tónica: dan una vuelta
        que acaba en la dominante y pide volver a empezar. Las más comunes son I–vi–ii–V,
        I–♭iii°7–ii–V (con un [disminuido de paso](#glossary/passing-diminished)) y iii–vi–ii–V.
      `,
      md`
        The last two bars of an A section or a blues do not stay on the tonic: they take a turn
        that ends on the dominant and asks to start again. The most common are I–vi–ii–V,
        I–♭iii°7–ii–V (with a [passing diminished](#glossary/passing-diminished)) and iii–vi–ii–V.
      `,
    ),
    example: {
      notes:
        "C3 E4 G4 C5 =I ^C, A2 C4 E4 G4 =vi7 ^Am7, D3 F4 A4 C5 =ii7 ^Dm7, G2 F4 B4 D5 =V7 ^G7 | C3:4 E4:4 G4:4 C5:4 =I ^C",
      key: "C major",
      tempo: 96,
      caption: tx("I–vi–ii–V, y otra vez al I.", "I–vi–ii–V, and back to I."),
    },
    see: ["ii-v-i", "vamp"],
  },
  {
    id: "ii-v-i",
    category: "jazz",
    title: tx("ii–V–I", "ii–V–I"),
    forms: ["dos-cinco-uno", "two-five-one"],
    short: tx(
      "El enlace básico del jazz: el ii con séptima, la dominante y la tónica (Rem7–Sol7–Do)",
      "The basic jazz progression: ii with a seventh, the dominant and the tonic (Dm7–G7–C)",
    ),
    body: tx(
      md`
        Es la [cadencia perfecta](#cadences.authentic) del jazz, casi siempre con séptimas en los
        tres acordes. Aparece entera o a medias (ii–V) y en cualquier tonalidad de paso: cada
        dominante secundaria puede llevar delante su propio ii, como Si♭m7–Mi♭7 antes de La♭.
      `,
      md`
        The jazz [authentic cadence](#cadences.authentic), nearly always with sevenths on all
        three chords. It comes whole or halved (ii–V) and in any passing key: each secondary
        dominant can bring its own ii, as B♭m7–E♭7 before A♭.
      `,
    ),
    example: {
      notes: "D3 F4 A4 C5 =ii7 ^Dm7, G2 F4 B4 D5 =V7 ^G7 | C3:4 E4:4 G4:4 B4:4 =I7 ^Cmaj7",
      key: "C major",
      tempo: 80,
    },
    topic: "chromatic.altered",
    see: ["turnaround", "tritone-substitution", "backdoor"],
  },
  {
    id: "tritone-substitution",
    category: "jazz",
    title: tx("Sustitución tritonal", "Tritone substitution"),
    forms: [
      "sustitución tritonal",
      "sustituto tritonal",
      "sustitutos tritonales",
      "tritone substitution",
      "tritone substitute",
      "tritone sub",
    ],
    short: tx(
      "Cambiar una dominante por la que está a un tritono, que comparte su 3.ª y su 7.ª: Re♭7 en lugar de Sol7",
      "Swapping a dominant for the one a tritone away, which shares its 3rd and 7th: D♭7 for G7",
    ),
    body: tx(
      md`
        Sol7 (Sol–Si–Re–Fa) y Re♭7 (Re♭–Fa–La♭–Do♭) tienen el mismo tritono, Fa–Si (= Do♭), así
        que los dos piden resolver en Do; con Re♭7, además, el bajo baja por semitono a la
        tónica. El análisis lo escribe ♭II7. En *Passwonky*, Mi♭7 sustituye a La7.
      `,
      md`
        G7 (G–B–D–F) and D♭7 (D♭–F–A♭–C♭) share the same tritone, F–B (= C♭), so both ask to
        resolve to C; with D♭7 the bass also falls by half step to the tonic. The analysis writes
        it ♭II7. In *Passwonky*, E♭7 stands in for A7.
      `,
    ),
    example: {
      notes: "D3 F4 A4 C5 =ii7 ^Dm7, Db3 F4 Ab4 B4 =bII7 ^Db7 | C3:4 E4:4 G4:4 B4:4 =I7 ^Cmaj7",
      key: "C major",
      tempo: 80,
    },
    topic: "chromatic.altered",
    see: ["ii-v-i", "backdoor"],
  },
  {
    id: "backdoor",
    category: "jazz",
    title: tx("Dominante «por la puerta de atrás»", "Backdoor dominant"),
    forms: ["backdoor", "puerta de atrás", "back door"],
    short: tx(
      "Acorde de séptima sobre el ♭VII que resuelve en la tónica sin pasar por la dominante",
      "A seventh chord on ♭VII that resolves to the tonic without passing through the dominant",
    ),
    body: tx(
      md`
        Viene del iv menor: Si♭7 en Do lleva el La♭ y el Fa de la subdominante menor, que bajan a
        Sol y Mi. Suele ir precedido de su ii (Fam7–Si♭7–Do), el «ii–V por la puerta de atrás».
        Es de la familia de la [cadencia plagal](#cadences.plagal): llega a la tónica desde la
        subdominante.
      `,
      md`
        It comes from minor iv: B♭7 in C carries the A♭ and F of the minor subdominant, which fall
        to G and E. Its ii often comes first (Fm7–B♭7–C), the "backdoor ii–V". It belongs with the
        [plagal cadence](#cadences.plagal): it reaches the tonic from the subdominant.
      `,
    ),
    example: {
      notes: "F2 Ab3 C4 Eb4 =iv7 ^Fm7, Bb1 Ab3 D4 F4 =bVII7 ^Bb7 | C2:4 G3:4 C4:4 E4:4 =I ^C",
      key: "C major",
      tempo: 80,
    },
    topic: "chromatic.mixture",
    see: ["ii-v-i", "tritone-substitution"],
  },
  {
    id: "line-cliche",
    category: "jazz",
    title: tx("Line cliché", "Line cliché"),
    forms: ["line cliché", "line cliche", "cliché de línea"],
    short: tx(
      "Una voz que baja por semitonos dentro de un acorde que no cambia: Lam, Lam(maj7), Lam7, Lam6",
      "A voice falling by half steps inside an unchanging chord: Am, Am(maj7), Am7, Am6",
    ),
    body: tx(
      md`
        El acorde se queda quieto y una [voz interna](#glossary/inner-voice) —o el bajo— baja
        de la fundamental a la 7.ª mayor, la 7.ª menor y la 6.ª: La–Sol♯–Sol–Fa♯ sobre La menor.
        Da movimiento a un acorde largo; es típico de los puentes en menor de los estándares.
        Cuando la línea va en el bajo, el cifrado lo escribe con barra: Lam(maj7)/Sol♯, Lam7/Sol,
        Lam6/Fa♯.
      `,
      md`
        The chord stays put while an [inner voice](#glossary/inner-voice) —or the bass— falls from
        the root to the major 7th, the minor 7th and the 6th: A–G♯–G–F♯ over A minor. It brings
        motion to a long chord, and is typical of the minor bridges of standards. When the line is
        in the bass, chord symbols write it with a slash: Am(maj7)/G♯, Am7/G, Am6/F♯.
      `,
    ),
    example: {
      notes:
        "A2:2 A3:2 C4:2 E4:2 ^Am, A2:2 G#3:2 C4:2 E4:2 ^Am(maj7) | A2:2 G3:2 C4:2 E4:2 ^Am7, A2:2 F#3:2 C4:2 E4:2 ^Am6",
      key: "A minor",
      tempo: 72,
    },
    ear: true,
    see: ["inner-voice", "bridge"],
  },
  {
    id: "passing-diminished",
    category: "jazz",
    title: tx("Disminuido de paso", "Passing diminished chord"),
    forms: ["disminuido de paso", "disminuidos de paso", "passing diminished"],
    short: tx(
      "Séptima disminuida entre dos acordes, con el bajo moviéndose por semitono: Do6–Do♯°7–Rem7",
      "A diminished seventh between two chords, its bass moving by half step: C6–C♯°7–Dm7",
    ),
    body: tx(
      md`
        Suena como una dominante sin fundamental del acorde al que va (Do♯°7 es La7♭9 sin La) o
        como un simple enlace cromático. Sube (I–♯i°7–ii7) o baja (I–♭iii°7–ii7, iii–♭iii°7–ii7).
        Es una pieza fija de los [turnarounds](#glossary/turnaround) de los estándares.
      `,
      md`
        It sounds like a rootless dominant of the chord it leads to (C♯°7 is A7♭9 without A) or
        just a chromatic link. It rises (I–♯i°7–ii7) or falls (I–♭iii°7–ii7, iii–♭iii°7–ii7). It is
        a fixture of the [turnarounds](#glossary/turnaround) of standards.
      `,
    ),
    example: {
      notes:
        "C3:2 E4:2 G4:2 A4:2 ^C6, C#3:2 E4:2 G4:2 Bb4:2 =#io7 ^C#o7 | D3:2 F4:2 A4:2 C5:2 =ii7 ^Dm7, G2:2 F4:2 B4:2 D5:2 =V7 ^G7",
      key: "C major",
      tempo: 96,
    },
    topic: "chromatic.secondary",
    see: ["turnaround"],
  },
  {
    id: "blues",
    category: "jazz",
    title: tx("Blues", "Blues"),
    forms: ["blues"],
    short: tx(
      "Forma de 12 compases sobre I, IV y V, con las terceras y séptimas rebajadas del canto afroamericano",
      "A 12-bar form on I, IV and V, with the lowered thirds and sevenths of African-American song",
    ),
    body: tx(
      md`
        El de 12 compases reparte los acordes así: I I I I · IV IV I I · V IV I V. Los tres suelen
        llevar séptima menor, aunque sean de tónica o subdominante, y la melodía usa las
        [blue notes](#glossary/blue-note). Es la base del jazz, del rhythm and blues y del rock.
      `,
      md`
        The 12-bar blues lays out its chords as I I I I · IV IV I I · V IV I V. All three usually
        carry a minor seventh, even tonic and subdominant, and the tune uses the
        [blue notes](#glossary/blue-note). It underlies jazz, rhythm and blues and rock.
      `,
    ),
    see: ["blue-note", "walking-bass"],
  },
  {
    id: "blue-note",
    category: "jazz",
    title: tx("Blue note", "Blue note"),
    forms: ["blue note", "blue notes", "nota blue", "notas blue"],
    short: tx(
      "La 3.ª, la 5.ª o la 7.ª rebajadas medio tono, que dan su color al blues",
      "The 3rd, 5th or 7th lowered by a half step, which give the blues its colour",
    ),
    body: tx(
      "Sobre un acorde mayor, la tercera menor choca con la mayor: el pianista a menudo toca las dos juntas o resbala de una a otra.",
      "Over a major chord the minor third clashes with the major one: pianists often play both together or slide from one to the other.",
    ),
    example: {
      notes:
        "C3:4 C4:0.5 ^C7, Eb4:0.5!♭3, E4:0.5, G4:0.5, Bb4:0.5!♭7, G4:0.5, Gb4:0.5!♭5, F4:0.5 | C3:4 E4:2, C4:2",
      key: "C major",
      tempo: 96,
    },
    see: ["blues"],
  },
  {
    id: "swing",
    category: "jazz",
    title: tx("Swing", "Swing"),
    forms: ["swing"],
    short: tx(
      "Corcheas desiguales, larga y corta, que dan al jazz su balanceo",
      "Uneven eighth notes, long then short, which give jazz its lilt",
    ),
    body: tx(
      "Dos corcheas escritas iguales se tocan casi como la negra y la corchea de un tresillo, con el acento en la segunda. La partitura no lo escribe: lo pide el estilo, o una indicación al principio.",
      "Two eighths written even are played nearly as the quarter and eighth of a triplet, accenting the second. The score does not write it: the style asks for it, or a marking at the start.",
    ),
    example: {
      notes:
        "C4:0.667, D4:0.333, E4:0.667, F4:0.333, G4:0.667, A4:0.333, G4:0.667, E4:0.333 | C4:2, G3:2",
      key: "C major",
      tempo: 132,
      caption: tx("Corcheas con swing: larga, corta.", "Swung eighths: long, short."),
    },
    see: ["triplet", "walking-bass"],
  },
  {
    id: "ragtime",
    category: "jazz",
    title: tx("Ragtime", "Ragtime"),
    forms: ["ragtime"],
    short: tx(
      "Piano de hacia 1900: una izquierda de marcha, bajo y acorde, bajo una melodía muy sincopada",
      "Piano music from around 1900: a marching left hand, bass then chord, under a heavily syncopated tune",
    ),
    body: tx(
      "Scott Joplin es su gran nombre. Se escribe como una marcha, en 2/4, con varias secciones de 16 compases. El [stride](#glossary/stride) sale de él, más rápido y con más armonía.",
      "Scott Joplin is its great name. It is written like a march, in 2/4, with several 16-bar sections. [Stride](#glossary/stride) grew out of it, faster and richer in harmony.",
    ),
    see: ["stride", "syncopation"],
  },
  {
    id: "bebop",
    category: "jazz",
    title: tx("Bebop", "Bebop"),
    forms: ["bebop", "be-bop"],
    short: tx(
      "Jazz de los años 40: tempos rápidos, armonía llena de tensiones y líneas largas de corcheas",
      "1940s jazz: fast tempos, harmony full of tensions and long lines of eighth notes",
    ),
    body: tx(
      "Charlie Parker, Dizzy Gillespie, Bud Powell y Thelonious Monk lo crean en Nueva York. Sus temas toman a menudo los acordes de canciones conocidas, y los solistas llegan a cada nota por semitono. Monk lo lleva a su terreno: pocas notas, silencios y disonancias buscadas.",
      "Charlie Parker, Dizzy Gillespie, Bud Powell and Thelonious Monk created it in New York. Its tunes often borrow the chords of well-known songs, and soloists approach each note by half step. Monk made it his own: few notes, silences and deliberate dissonance.",
    ),
    see: ["comping", "ii-v-i"],
  },
  {
    id: "comping",
    category: "jazz",
    title: tx("Comping", "Comping"),
    forms: ["comping"],
    short: tx(
      "Acompañamiento de acordes a golpes irregulares, detrás del solista",
      "Chordal accompaniment in irregular jabs behind the soloist",
    ),
    body: tx(
      "Viene de *accompanying*: el pianista no marca todos los tiempos sino que coloca los acordes donde dejan sitio a la melodía, a menudo a contratiempo. Lo contrario del [stride](#glossary/stride), que marca los cuatro tiempos.",
      "From *accompanying*: the pianist does not mark every beat but places chords where they leave room for the tune, often off the beat. The opposite of [stride](#glossary/stride), which marks all four beats.",
    ),
    see: ["voicing", "offbeat"],
  },
  {
    id: "voicing",
    category: "jazz",
    title: tx("Voicing", "Voicing"),
    forms: ["voicing", "voicings"],
    short: tx(
      "Cómo se reparten las notas de un acorde: cuáles se tocan, en qué orden y en qué registro",
      "How a chord's notes are laid out: which are played, in what order and in which register",
    ),
    body: tx(
      "El mismo Sol7 puede sonar Sol–Si–Re–Fa en posición cerrada, solo Fa y Si (7.ª y 3.ª, las notas que guían la resolución) o Fa–Si–Mi (7.ª, 3.ª y 13.ª) sin fundamental. En el jazz rara vez va la fundamental arriba, y se añaden [tensiones](#glossary/tensions).",
      "The same G7 can sound G–B–D–F in close position, just F and B (7th and 3rd, the notes that steer the resolution) or F–B–E (7th, 3rd and 13th) without the root. In jazz the root is seldom on top, and [tensions](#glossary/tensions) are added.",
    ),
    example: {
      notes: "G2:2 B3:2 D4:2 F4:2 ^G7, G2:2 F3:2 B3:2 ^G7, G2:2 F3:2 B3:2 E4:2",
      key: "C major",
      tempo: 72,
      caption: tx(
        "Sol7 cerrado, solo 7.ª y 3.ª, y con la 13.ª.",
        "G7 in close position, just the 7th and 3rd, and with the 13th.",
      ),
    },
    see: ["tensions", "comping"],
  },
  {
    id: "cluster",
    category: "jazz",
    title: tx("Cluster (racimo)", "Cluster"),
    forms: ["cluster", "clusters", "racimo", "racimos", "tone cluster"],
    short: tx(
      "Notas vecinas, a distancia de segunda, tocadas a la vez",
      "Neighbouring notes a second apart struck together",
    ),
    body: tx(
      "Pueden ser dos notas —una segunda menor, el golpe favorito de Monk— o muchas (Henry Cowell las tocaba con el antebrazo). En el jazz colorean un acorde: Mi y Fa juntos sobre Do6, por ejemplo.",
      "They can be two notes —a minor second, Monk's favourite jab— or many (Henry Cowell played them with his forearm). In jazz they colour a chord: E and F together over C6, for instance.",
    ),
    example: {
      notes: "C3:2 E4:2 G4:2 A4:2 ^C6, C3:2 E4:2 F4:2 G4:2 A4:2",
      key: "C major",
      tempo: 72,
      caption: tx(
        "Do6, y luego con el racimo Mi–Fa dentro.",
        "C6, then with the E–F cluster inside.",
      ),
    },
    see: ["voicing"],
  },
  {
    id: "whole-tone-scale",
    category: "jazz",
    title: tx("Escala de tonos enteros", "Whole-tone scale"),
    forms: [
      "escala de tonos enteros",
      "escalas de tonos enteros",
      "tonos enteros",
      "escala hexátona",
      "whole-tone scale",
      "whole-tone scales",
      "whole tone scale",
      "whole-tone",
    ],
    short: tx(
      "Escala de seis notas separadas todas por un tono, sin ningún semitono",
      "A six-note scale with a whole step between all its notes and no half steps",
    ),
    body: tx(
      md`
        Solo hay dos: Do–Re–Mi–Fa♯–Sol♯–La♯ y la que empieza medio tono más arriba. Sin
        semitonos ni quintas justas no tiene tónica: suena suspendida, como de sueño. Debussy la
        usa a menudo, y Monk la deja caer en cascada sobre los acordes de dominante, cuyas notas
        (fundamental, 3.ª, 7.ª y 5.ª aumentada) contiene.
      `,
      md`
        There are only two: C–D–E–F♯–G♯–A♯ and the one starting a half step higher. With no half
        steps or perfect fifths it has no tonic: it sounds suspended, dreamlike. Debussy uses it
        often, and Monk lets it cascade over dominant chords, whose notes (root, 3rd, 7th and
        augmented 5th) it contains.
      `,
    ),
    example: {
      notes: "C4:0.5, D4:0.5, E4:0.5, F#4:0.5, G#4:0.5, A#4:0.5, C5:2",
      key: "C major",
      tempo: 100,
      names: true,
    },
    ear: true,
    see: ["cluster"],
  },
  {
    id: "chorus",
    category: "jazz",
    title: tx("Chorus", "Chorus"),
    forms: ["chorus", "choruses"],
    short: tx(
      "Una vuelta entera a la forma del tema, por ejemplo los 32 compases de un AABA",
      "One complete pass through the tune's form, such as the 32 bars of an AABA song",
    ),
    body: tx(
      "Una versión de jazz expone el tema en el primer chorus, improvisa sobre sus acordes en los siguientes y lo recupera en el último. En las canciones de los años 20, el *chorus* es también la parte principal, la que sigue a la [estrofa](#glossary/verse).",
      "A jazz performance states the tune in the first chorus, improvises over its chords in the next ones and brings it back in the last. In 1920s songs the *chorus* is also the main part, the one after the [verse](#glossary/verse).",
    ),
    see: ["aaba", "verse"],
  },
  {
    id: "riff",
    category: "jazz",
    title: tx("Riff", "Riff"),
    forms: ["riff", "riffs"],
    short: tx(
      "Frase corta y pegadiza que se repite, aunque los acordes cambien por debajo",
      "A short, catchy phrase repeated even as the chords change beneath it",
    ),
    body: tx(
      "Es el [ostinato](#glossary/ostinato) del jazz y del rock: las big bands de swing construyen temas enteros con riffs que se contestan entre secciones.",
      "The [ostinato](#glossary/ostinato) of jazz and rock: swing big bands built whole tunes out of riffs answered between sections.",
    ),
    see: ["ostinato", "vamp"],
  },
  {
    id: "added-sixth",
    category: "jazz",
    title: tx("Acorde de sexta añadida", "Added-sixth chord"),
    forms: ["sexta añadida", "acorde de sexta añadida", "added sixth", "added-sixth"],
    short: tx(
      "Tríada con la sexta mayor encima y sin séptima: Do6 = Do Mi Sol La",
      "A triad with the major sixth on top and no seventh: C6 = C E G A",
    ),
    body: tx(
      md`
        Es la tónica del jazz antiguo, del swing y del stride: estable, pero con más color que la
        tríada. Tiene las notas de Lam7 (La Do Mi Sol), así que el bajo decide cuál es. En menor,
        Rem6 (Re Fa La Si) da el color dórico. El análisis lo escribe como la tónica (I o i) y el
        cifrado añade el 6.
      `,
      md`
        The tonic of early jazz, swing and stride: stable, but more colourful than the triad. It
        has the notes of Am7 (A C E G), so the bass decides which it is. In minor, Dm6 (D F A B)
        gives the Dorian colour. The analysis writes it as the tonic (I or i) and the chord
        symbol adds the 6.
      `,
    ),
    example: {
      notes: "C3:2 E4:2 G4:2 ^C, C3:2 E4:2 G4:2 A4:2 ^C6",
      key: "C major",
      tempo: 72,
    },
    topic: "chords.symbols",
    see: ["tensions", "voicing"],
  },
  {
    id: "suspended-chord",
    category: "jazz",
    title: tx("Acorde suspendido (sus4)", "Suspended chord (sus4)"),
    forms: [
      "sus4",
      "acorde suspendido",
      "acordes suspendidos",
      "suspended chord",
      "suspended chords",
    ],
    short: tx(
      "Acorde con la cuarta en lugar de la tercera: Sol7sus4 = Sol Do Re Fa",
      "A chord with the fourth instead of the third: G7sus4 = G C D F",
    ),
    body: tx(
      "Sin tercera no es mayor ni menor. La cuarta puede bajar luego a la tercera, como en un [retardo](#tones.suspension), o quedarse como color. En el jazz, Sol9sus4 (Sol Do Re Fa La) es lo mismo que Rem7 sobre Sol: el ii y el V a la vez.",
      "Without a third it is neither major nor minor. The fourth may then fall to the third, as in a [suspension](#tones.suspension), or stay as colour. In jazz, G9sus4 (G C D F A) is the same as Dm7 over G: ii and V at once.",
    ),
    example: {
      notes: "G2:2 C4:2 D4:2 F4:2 ^G7sus4, G2:2 B3:2 D4:2 F4:2 ^G7 | C3:4 C4:4 E4:4 G4:4 ^C",
      key: "C major",
      tempo: 72,
    },
    topic: "chromatic.altered",
    see: ["tensions"],
  },
  {
    id: "tensions",
    category: "jazz",
    title: tx("Tensiones (9.ª, 11.ª y 13.ª)", "Tensions (9th, 11th and 13th)"),
    forms: [
      "tensiones",
      "novena",
      "novenas",
      "oncena",
      "trecena",
      "acorde de novena",
      "tensions",
      "ninth chord",
      "ninth chords",
    ],
    short: tx(
      "Notas que se apilan por encima de la séptima de un acorde",
      "Notes stacked above a chord's seventh",
    ),
    body: tx(
      md`
        Siguen apilando terceras sobre el acorde de séptima: la 9.ª es la 2.ª una octava más
        arriba, la 11.ª la 4.ª y la 13.ª la 6.ª. En la dominante pueden alterarse (♭9, ♯9, ♯11,
        ♭13), lo que aumenta su tirón hacia la tónica. Sol9 = Sol Si Re Fa La; Sol7♭9 = Sol Si Re
        Fa La♭.
      `,
      md`
        They go on stacking thirds over the seventh chord: the 9th is the 2nd an octave up, the
        11th the 4th and the 13th the 6th. On the dominant they may be altered (♭9, ♯9, ♯11,
        ♭13), which strengthens its pull to the tonic. G9 = G B D F A; G7♭9 = G B D F A♭.
      `,
    ),
    example: {
      notes: "G2:2 B3:2 F4:2 A4:2 ^G9, G2:2 B3:2 F4:2 Ab4:2 ^G7b9 | C3:4 C4:4 E4:4 G4:4 ^C",
      key: "C major",
      tempo: 72,
    },
    topic: "chromatic.altered",
    see: ["voicing", "added-sixth", "suspended-chord"],
  },
];

const form: readonly Term[] = [
  {
    id: "aaba",
    category: "form",
    title: tx("Forma AABA", "AABA form"),
    forms: ["aaba", "forma canción", "forma de canción", "song form", "32-bar form"],
    short: tx(
      "Forma de 32 compases en cuatro frases de ocho: tema, tema, puente y tema",
      "Four 8-bar phrases, 32 bars in all: tune, tune, bridge, tune",
    ),
    body: tx(
      "La de la mayoría de las canciones de Broadway que el jazz convirtió en estándares, como *Dinah* o *I Got Rhythm*. El A suena tres veces, con finales distintos; el B o [puente](#glossary/bridge) cambia de acordes, a menudo de tonalidad, y prepara la vuelta del A.",
      "The form of most Broadway songs that jazz turned into standards, such as *Dinah* or *I Got Rhythm*. The A is heard three times, with different endings; the B or [bridge](#glossary/bridge) changes chords, often key, and prepares the return of A.",
    ),
    topic: "form.sections",
    see: ["bridge", "chorus"],
  },
  {
    id: "bridge",
    category: "form",
    title: tx("Puente", "Bridge"),
    forms: ["puente", "puentes", "bridge"],
    short: tx(
      "La sección B de una forma AABA, con otros acordes, que prepara la vuelta del tema",
      "The B section of an AABA form, with new chords, leading back to the tune",
    ),
    body: tx(
      "En el jazz suele visitar el IV o el relativo menor, o encadenar dominantes (III7–VI7–II7–V7); su última dominante devuelve la tónica del A. En las formas clásicas, «puente» es también el pasaje que lleva de un tema a otro cambiando de tonalidad.",
      "In jazz it often visits IV or the relative minor, or chains dominants (III7–VI7–II7–V7); its last dominant brings back the tonic of A. In Classical forms a bridge is also the passage leading from one theme to another and changing key.",
    ),
    topic: "form.sections",
    see: ["aaba", "turnaround"],
  },
  {
    id: "refrain",
    category: "form",
    title: tx("Estribillo", "Refrain"),
    forms: ["estribillo", "estribillos", "refrain", "refrains"],
    short: tx(
      "La parte de una canción que vuelve igual, letra y música, entre las estrofas",
      "The part of a song that comes back unchanged, words and music, between the verses",
    ),
    see: ["verse", "rondo"],
  },
  {
    id: "verse",
    category: "form",
    title: tx("Estrofa", "Verse"),
    forms: ["estrofa", "estrofas", "verse", "verses"],
    short: tx(
      "Parte de una canción que repite su música con letra nueva cada vez",
      "A part of a song that repeats its music with new words each time",
    ),
    body: tx(
      "En las canciones de Broadway de los años 20 y 30, el *verse* es además una introducción libre, casi recitada, antes del [chorus](#glossary/chorus); el jazz casi siempre la omite.",
      "In 1920s and 30s Broadway songs the verse is also a free, almost spoken introduction before the [chorus](#glossary/chorus); jazz nearly always leaves it out.",
    ),
    see: ["refrain", "chorus"],
  },
  {
    id: "coda",
    category: "form",
    title: tx("Coda", "Coda"),
    forms: ["coda", "codas", "codetta"],
    short: tx(
      "Final añadido tras la última sección, que confirma la tónica",
      "An ending added after the last section, confirming the tonic",
    ),
    body: tx(
      "Literalmente «cola». Suele repetir cadencias sobre la tónica, a veces sobre una [nota pedal](#glossary/pedal-point); si es breve se llama *codetta*. En la partitura, el signo ⊕ indica dónde saltar a ella.",
      'Literally "tail". It often repeats cadences on the tonic, sometimes over a [pedal point](#glossary/pedal-point); a short one is a *codetta*. In the score, the ⊕ sign marks where to jump to it.',
    ),
    topic: "form.sections",
    see: ["pedal-point"],
  },
  {
    id: "fugue",
    category: "form",
    title: tx("Fuga", "Fugue"),
    forms: ["fuga", "fugas", "fugue", "fugues", "fugato"],
    short: tx(
      "Obra a varias voces que entran una tras otra con el mismo tema y se imitan",
      "A piece for several voices that enter one after another with the same theme and imitate each other",
    ),
    body: tx(
      md`
        Una voz presenta el [sujeto](#glossary/subject); la siguiente lo repite en la dominante
        mientras la primera sigue con el [contrasujeto](#glossary/countersubject), y así hasta que
        han entrado todas. Luego alternan entradas en otras tonalidades y
        [episodios](#glossary/episode), a menudo con un [stretto](#glossary/stretto) cerca del
        final.
      `,
      md`
        One voice states the [subject](#glossary/subject); the next repeats it on the dominant
        while the first goes on with the [countersubject](#glossary/countersubject), until all
        have entered. Then entries in other keys alternate with [episodes](#glossary/episode),
        often with a [stretto](#glossary/stretto) near the end.
      `,
    ),
    topic: "form.fugue",
    see: ["subject", "countersubject", "episode", "stretto", "counterpoint"],
  },
  {
    id: "subject",
    category: "form",
    title: tx("Sujeto", "Subject"),
    forms: [
      "sujeto",
      "subject",
      "respuesta tonal",
      "respuesta real",
      "tonal answer",
      "real answer",
    ],
    short: tx(
      "El tema de una fuga, que una voz presenta sola al principio",
      "The theme of a fugue, stated by one voice alone at the start",
    ),
    body: tx(
      "Es breve y fácil de reconocer. La segunda voz lo contesta en la dominante: esa entrada es la **respuesta**, real si es idéntica y tonal si cambia alguna nota para quedarse en la tonalidad.",
      "It is short and easy to recognise. The second voice answers it on the dominant: that entry is the **answer**, real if identical and tonal if it changes a note to stay in the key.",
    ),
    topic: "form.fugue",
    see: ["fugue", "countersubject"],
  },
  {
    id: "countersubject",
    category: "form",
    title: tx("Contrasujeto", "Countersubject"),
    forms: ["contrasujeto", "contrasujetos", "countersubject", "countersubjects"],
    short: tx(
      "La melodía que acompaña al tema de la fuga cada vez que entra, en contrapunto con él",
      "The melody that goes with the fugue's theme each time it enters, in counterpoint with it",
    ),
    topic: "form.fugue",
    see: ["subject", "fugue"],
  },
  {
    id: "episode",
    category: "form",
    title: tx("Episodio", "Episode"),
    forms: ["episodio", "episodios", "episode", "episodes"],
    short: tx(
      "Pasaje de una fuga sin el tema entero, que lleva de una tonalidad a otra, a menudo en secuencia",
      "A passage of a fugue without the whole theme, moving from one key to another, often in sequence",
    ),
    topic: "form.fugue",
    see: ["fugue", "sequence"],
  },
  {
    id: "stretto",
    category: "form",
    title: tx("Stretto", "Stretto"),
    forms: ["stretto", "stretti"],
    short: tx(
      "Entradas del tema que se solapan: una voz empieza antes de que la anterior acabe",
      "Overlapping entries of the theme: one voice starts before the previous one has finished",
    ),
    body: tx(
      "Aprieta la fuga hacia el final. La Fuga en Do mayor del primer libro de *El clave bien temperado* (BWV 846) está llena de strettos.",
      "It tightens the fugue towards the end. The C major Fugue of the first book of *The Well-Tempered Clavier* (BWV 846) is full of strettos.",
    ),
    topic: "form.fugue",
    see: ["fugue", "imitation"],
  },
  {
    id: "sonata-form",
    category: "form",
    title: tx("Forma sonata", "Sonata form"),
    forms: ["forma sonata", "sonata form", "reexposición", "recapitulation"],
    short: tx(
      "Exposición de dos temas en dos tonalidades, desarrollo, y vuelta de ambos en la tónica",
      "An exposition of two themes in two keys, a development, and the return of both in the tonic",
    ),
    topic: "form.sections",
    see: ["bridge", "coda"],
  },
  {
    id: "rondo",
    category: "form",
    title: tx("Rondó", "Rondo"),
    forms: ["rondó", "rondós", "rondo", "rondos"],
    short: tx(
      "Forma en que una sección principal vuelve entre otras distintas: A B A C A",
      "A form whose main section comes back between different ones: A B A C A",
    ),
    topic: "form.sections",
    see: ["refrain"],
  },
  {
    id: "variations",
    category: "form",
    title: tx("Tema con variaciones", "Theme and variations"),
    forms: ["variaciones", "variación", "variations", "variation"],
    short: tx(
      "Un tema seguido de versiones suyas que cambian la melodía, el ritmo o la armonía",
      "A theme followed by versions of it that change its melody, rhythm or harmony",
    ),
    body: tx(
      "Las *Variaciones Goldberg* de Bach son treinta variaciones sobre el bajo y la armonía de su Aria, no sobre su melodía.",
      "Bach's *Goldberg Variations* are thirty variations on the bass and harmony of their Aria, not on its tune.",
    ),
    see: ["sarabande"],
  },
  {
    id: "prelude",
    category: "form",
    title: tx("Preludio", "Prelude"),
    forms: ["preludio", "preludios", "prelude", "preludes"],
    short: tx(
      "Pieza breve, al principio la introducción de otra, a menudo construida sobre una sola figura",
      "A short piece, at first an introduction to another, often built on a single figure",
    ),
    body: tx(
      "El de Bach en Do (BWV 846) arpegia un acorde por compás antes de su fuga; en el Romanticismo (Chopin, Rachmaninov) el preludio es ya una pieza independiente.",
      "Bach's in C (BWV 846) arpeggiates one chord per bar before its fugue; in Romanticism (Chopin, Rachmaninoff) the prelude stands on its own.",
    ),
    see: ["fugue", "arpeggio"],
  },
  {
    id: "nocturne",
    category: "form",
    title: tx("Nocturno", "Nocturne"),
    forms: ["nocturno", "nocturnos", "nocturne", "nocturnes"],
    short: tx(
      "Pieza romántica para piano, tranquila y cantable: una melodía adornada sobre acordes arpegiados",
      "A calm, singing Romantic piano piece: an ornamented tune over arpeggiated chords",
    ),
    body: tx(
      "Lo inventó John Field y lo llevó a su cumbre Chopin. La derecha imita a una cantante de ópera ([bel canto](#glossary/bel-canto)) con adornos y florituras; la izquierda arpegia acordes amplios con el pedal.",
      "John Field invented it and Chopin took it to its height. The right hand imitates an opera singer ([bel canto](#glossary/bel-canto)) with ornaments and flourishes; the left arpeggiates wide chords under the pedal.",
    ),
    see: ["bel-canto", "cadenza"],
  },
  {
    id: "bagatelle",
    category: "form",
    title: tx("Bagatela", "Bagatelle"),
    forms: ["bagatela", "bagatelas", "bagatelle", "bagatelles"],
    short: tx(
      "Pieza corta y sencilla, de carácter ligero",
      "A short, simple piece of light character",
    ),
    body: tx(
      "*Para Elisa* es una bagatela de Beethoven, en forma de [rondó](#glossary/rondo).",
      "*Für Elise* is a bagatelle by Beethoven, in [rondo](#glossary/rondo) form.",
    ),
  },
  {
    id: "sarabande",
    category: "form",
    title: tx("Zarabanda", "Sarabande"),
    forms: ["zarabanda", "zarabandas", "sarabande", "sarabandes", "sarabanda"],
    short: tx(
      "Danza barroca lenta en tres tiempos, con el apoyo en el segundo",
      "A slow Baroque dance in three, leaning on the second beat",
    ),
    body: tx(
      "La Aria de las *Variaciones Goldberg* es una zarabanda.",
      "The Aria of the *Goldberg Variations* is a sarabande.",
    ),
    see: ["hemiola", "variations"],
  },
  {
    id: "aria",
    category: "form",
    title: tx("Aria", "Aria"),
    forms: ["aria", "arias"],
    short: tx(
      "Pieza cantada de una ópera o cantata, o una pieza instrumental que canta como ella",
      "A sung piece from an opera or cantata, or an instrumental piece that sings like one",
    ),
    see: ["bel-canto"],
  },
  {
    id: "tango",
    category: "form",
    title: tx("Tango", "Tango"),
    forms: ["tango", "tangos"],
    short: tx(
      "Música y baile del Río de la Plata, con bajo marcado y fraseo arrastrado",
      "Music and dance of the River Plate, with a marked bass and dragging phrasing",
    ),
    body: tx(
      "Nace a finales del siglo XIX en Buenos Aires y Montevideo; su ritmo viene de la [habanera](#glossary/habanera). El tango canción de Gardel pone una letra sobre dos partes, a menudo una en menor y otra en su relativo mayor.",
      "It was born in late 19th-century Buenos Aires and Montevideo; its rhythm comes from the [habanera](#glossary/habanera). Gardel's sung tango sets words to two parts, often one in minor and the other in its relative major.",
    ),
    see: ["habanera"],
  },
  {
    id: "habanera",
    category: "form",
    title: tx("Habanera", "Habanera"),
    forms: ["habanera", "habaneras"],
    short: tx(
      "Ritmo cubano en dos tiempos: corchea con puntillo, semicorchea y dos corcheas",
      "A Cuban rhythm in two: dotted eighth, sixteenth and two eighths",
    ),
    example: {
      notes:
        "D2:0.75 D3:0.75, A2:0.25, D3:0.5 F3:0.5 A3:0.5, D3:0.5 F3:0.5 A3:0.5 | A1:0.75 A2:0.75, E2:0.25, E3:0.5 G3:0.5 C#4:0.5, E3:0.5 G3:0.5 C#4:0.5",
      key: "D minor",
      tempo: 72,
    },
    ear: true,
    see: ["tango"],
  },
  {
    id: "anacrusis",
    category: "form",
    title: tx("Anacrusa", "Anacrusis (pickup)"),
    forms: ["anacrusa", "anacrusas", "anacrusis", "pickup", "pick-up"],
    short: tx(
      "Nota o notas que preceden al primer tiempo fuerte de una frase",
      "A note or notes before the first downbeat of a phrase",
    ),
    body: tx(
      "El compás incompleto del principio se cuenta como compás 0. *Para Elisa* empieza con una anacrusa de dos semicorcheas, Mi–Re♯.",
      "The incomplete opening bar counts as bar 0. *Für Elise* starts with a two-sixteenth pickup, E–D♯.",
    ),
    topic: "basics.meter",
  },
  {
    id: "motif",
    category: "form",
    title: tx("Motivo", "Motif"),
    forms: ["motivo", "motivos", "motif", "motifs"],
    short: tx(
      "La idea musical más pequeña que se reconoce y se repite, de pocas notas",
      "The smallest recognisable musical idea, a few notes long, that gets repeated",
    ),
    body: tx(
      "Las cuatro notas del comienzo de la Quinta de Beethoven son un motivo. Una frase se construye repitiéndolo, llevándolo a otra altura en [secuencia](#glossary/sequence) o variándolo.",
      "The four opening notes of Beethoven's Fifth are a motif. A phrase is built by repeating it, moving it to another pitch in [sequence](#glossary/sequence) or varying it.",
    ),
    topic: "form.phrase",
    see: ["sequence"],
  },
  {
    id: "sequence",
    category: "form",
    title: tx("Secuencia", "Sequence"),
    forms: ["secuencia", "secuencias", "sequence", "sequences"],
    short: tx(
      "Un mismo fragmento repetido varias veces a otra altura, por ejemplo un grado más abajo cada vez",
      "The same fragment repeated several times at another pitch, for instance a step lower each time",
    ),
    example: {
      notes:
        "C5:0.5, D5:0.5, E5:0.5, C5:0.5, B4:0.5, C5:0.5, D5:0.5, B4:0.5 | A4:0.5, B4:0.5, C5:0.5, A4:0.5, G4:2",
      key: "C major",
      tempo: 96,
    },
    topic: "modulation.sequential",
    see: ["motif", "episode"],
  },
];

const texture: readonly Term[] = [
  {
    id: "arpeggio",
    category: "texture",
    title: tx("Arpegio", "Arpeggio"),
    forms: [
      "arpegio",
      "arpegios",
      "arpegiado",
      "arpegiada",
      "arpegiados",
      "arpegiadas",
      "arpeggio",
      "arpeggios",
      "arpeggiated",
      "acorde roto",
      "broken chord",
      "broken chords",
    ],
    short: tx(
      "Las notas de un acorde tocadas una tras otra, en lugar de a la vez",
      "A chord's notes played one after another instead of together",
    ),
    example: {
      notes: "C3:0.5, G3:0.5, C4:0.5, E4:0.5, G4:0.5, C5:0.5, E5:1",
      key: "C major",
      tempo: 96,
    },
    ear: true,
    topic: "form.textures",
    see: ["alberti-bass", "prelude"],
  },
  {
    id: "alberti-bass",
    category: "texture",
    title: tx("Bajo de Alberti", "Alberti bass"),
    forms: ["bajo de alberti", "bajo alberti", "alberti bass", "alberti"],
    short: tx(
      "Acompañamiento que recorre el acorde en el orden grave–agudo–medio–agudo",
      "An accompaniment going through the chord low–high–middle–high",
    ),
    body: tx(
      "Por Domenico Alberti, que lo usó mucho hacia 1730; es la izquierda típica del Clasicismo (Mozart, Haydn): mantiene el acorde en movimiento sin cargar el grave.",
      "After Domenico Alberti, who used it a lot around 1730; it is the typical Classical left hand (Mozart, Haydn): it keeps the chord moving without weighing down the bass.",
    ),
    example: {
      notes:
        "C3:0.5 E5:1, G3:0.5, E3:0.5 G5:1, G3:0.5, C3:0.5 E5:2, G3:0.5, E3:0.5, G3:0.5 | B2:0.5 D5:1, G3:0.5, D3:0.5 F5:1, G3:0.5, C3:0.5 C5:2, G3:0.5, E3:0.5, G3:0.5",
      key: "C major",
      tempo: 84,
    },
    ear: true,
    topic: "form.textures",
    see: ["arpeggio"],
  },
  {
    id: "ostinato",
    category: "texture",
    title: tx("Ostinato", "Ostinato"),
    forms: ["ostinato", "ostinatos", "ostinati"],
    short: tx(
      "Figura que se repite sin parar a la misma altura mientras lo demás cambia",
      "A figure repeated over and over at the same pitch while everything else changes",
    ),
    body: tx(
      "Si está en el bajo se llama *basso ostinato*: las chaconas y pasacalles barrocos se construyen sobre uno. El [riff](#glossary/riff) del jazz y del rock es un ostinato.",
      "In the bass it is a *basso ostinato*: Baroque chaconnes and passacaglias are built on one. The [riff](#glossary/riff) of jazz and rock is an ostinato.",
    ),
    see: ["riff", "pedal-point"],
  },
  {
    id: "pedal-point",
    category: "texture",
    title: tx("Nota pedal", "Pedal point"),
    forms: [
      "nota pedal",
      "notas pedal",
      "pedal de tónica",
      "pedal de dominante",
      "pedal",
      "pedal point",
      "tonic pedal",
      "dominant pedal",
    ],
    short: tx(
      "Nota larga o repetida, casi siempre en el bajo, que sigue sonando mientras los acordes cambian encima",
      "A long or repeated note, usually in the bass, that keeps sounding while the chords change above it",
    ),
    example: {
      notes: "G2:4 G3 B3 D4 =V, G3 C4 E4 =I64, G3 B3 D4 F4 =V7, G3 B3 D4 =V",
      key: "C major",
      tempo: 72,
      caption: tx("Pedal de dominante: Sol en el bajo.", "Dominant pedal: G in the bass."),
    },
    ear: true,
    topic: "tones.pedal",
    see: ["coda", "ostinato"],
  },
  {
    id: "counterpoint",
    category: "texture",
    title: tx("Contrapunto", "Counterpoint"),
    forms: [
      "contrapunto",
      "contrapuntos",
      "contrapuntístico",
      "contrapuntística",
      "counterpoint",
      "contrapuntal",
    ],
    short: tx(
      "Varias melodías independientes que suenan a la vez y encajan entre sí",
      "Several independent melodies sounding together and fitting each other",
    ),
    topic: "form.textures",
    see: ["polyphony", "fugue", "imitation"],
  },
  {
    id: "imitation",
    category: "texture",
    title: tx("Imitación y canon", "Imitation and canon"),
    forms: ["imitación", "imitaciones", "canon", "cánones", "imitation", "imitative", "imitativo"],
    short: tx(
      "Una voz repite poco después lo que acaba de tocar otra, a la misma altura o a otra",
      "One voice repeats a little later what another has just played, at the same pitch or another",
    ),
    body: tx(
      "Si la segunda voz copia a la primera de principio a fin, la pieza es un *canon*, como *Frère Jacques*. La fuga empieza siempre por imitación: cada voz entra con el mismo sujeto.",
      "When the second voice copies the first from beginning to end, the piece is a *canon*, like *Frère Jacques*. A fugue always starts by imitation: each voice comes in with the same subject.",
    ),
    see: ["counterpoint", "fugue", "stretto"],
  },
  {
    id: "homophony",
    category: "texture",
    title: tx("Homofonía", "Homophony"),
    forms: ["homofonía", "homofónico", "homofónica", "homophony", "homophonic"],
    short: tx(
      "Textura de una melodía principal sobre acordes que la acompañan",
      "A texture of one main tune over the chords that accompany it",
    ),
    topic: "form.textures",
    see: ["polyphony"],
  },
  {
    id: "polyphony",
    category: "texture",
    title: tx("Polifonía", "Polyphony"),
    forms: ["polifonía", "polifónico", "polifónica", "polyphony", "polyphonic"],
    short: tx(
      "Textura de varias voces con la misma importancia, cada una con su propia línea",
      "A texture of several voices of equal weight, each with its own line",
    ),
    topic: "form.textures",
    see: ["counterpoint", "homophony"],
  },
  {
    id: "tremolo",
    category: "texture",
    title: tx("Trémolo", "Tremolo"),
    forms: ["trémolo", "trémolos", "tremolo", "tremolos", "tremolando"],
    short: tx(
      "Repetición muy rápida de una nota, o alternancia rápida entre dos notas o acordes",
      "Very fast repetition of a note, or fast alternation between two notes or chords",
    ),
    example: {
      notes:
        "C3:0.25 C4:0.25, E4:0.25 G4:0.25, C3:0.25 C4:0.25, E4:0.25 G4:0.25, C3:0.25 C4:0.25, E4:0.25 G4:0.25, C3:0.25 C4:0.25, E4:0.25 G4:0.25 | C3:2 C4:2 E4:2 G4:2",
      key: "C major",
      tempo: 72,
    },
    ear: true,
  },
  {
    id: "moto-perpetuo",
    category: "texture",
    title: tx("Moto perpetuo", "Moto perpetuo"),
    forms: ["moto perpetuo", "perpetuum mobile"],
    short: tx(
      "Pieza o pasaje de notas rápidas e iguales que no se detiene",
      "A piece or passage of fast, even notes that never stops",
    ),
    body: tx(
      "El *Solfeggietto* de C. P. E. Bach es un moto perpetuo de semicorcheas que pasan de una mano a otra.",
      "C. P. E. Bach's *Solfeggietto* is a moto perpetuo of sixteenths passed from one hand to the other.",
    ),
  },
  {
    id: "inner-voice",
    category: "texture",
    title: tx("Voz interna", "Inner voice"),
    forms: [
      "voz interna",
      "voces internas",
      "voz interior",
      "voces interiores",
      "inner voice",
      "inner voices",
    ],
    short: tx(
      "Una voz entre el bajo y la melodía, como el contralto o el tenor de un coral",
      "A voice between the bass and the tune, like the alto or tenor of a chorale",
    ),
    topic: "voices.intro",
    see: ["line-cliche", "counterpoint"],
  },
  {
    id: "register",
    category: "texture",
    title: tx("Registro", "Register"),
    forms: ["registro", "registros", "register", "registers"],
    short: tx(
      "La zona de alturas en que suena algo: grave, media o aguda",
      "The range of pitches something sounds in: low, middle or high",
    ),
  },
];

const melody: readonly Term[] = [
  {
    id: "ornament",
    category: "melody",
    title: tx("Adorno (ornamento)", "Ornament"),
    forms: [
      "adorno",
      "adornos",
      "ornamento",
      "ornamentos",
      "ornamentación",
      "ornament",
      "ornaments",
      "ornamentation",
      "ornamented",
    ],
    short: tx(
      "Nota o grupo de notas que embellecen una nota principal, a menudo escritos con un signo",
      "A note or group of notes decorating a main note, often written with a sign",
    ),
    see: ["trill", "mordent", "turn", "cadenza"],
  },
  {
    id: "trill",
    category: "melody",
    title: tx("Trino", "Trill"),
    forms: ["trino", "trinos", "trill", "trills"],
    short: tx(
      "Alternancia rápida de una nota con la de encima durante toda su duración",
      "Fast alternation of a note with the one above it for its whole length",
    ),
    body: tx(
      "Se escribe *tr* sobre la nota. En el Barroco y el Clasicismo suele empezar por la nota de arriba y acabar con un pequeño giro.",
      "It is written *tr* over the note. In Baroque and Classical music it usually starts on the upper note and ends with a little turn.",
    ),
    example: {
      notes: "E5:0.25, D5:0.25, E5:0.25, D5:0.25, E5:0.25, D5:0.25, C#5:0.25, D5:0.25 | D5:2",
      key: "D minor",
      tempo: 66,
    },
    ear: true,
    see: ["ornament", "mordent"],
  },
  {
    id: "mordent",
    category: "melody",
    title: tx("Mordente", "Mordent"),
    forms: ["mordente", "mordentes", "mordent", "mordents"],
    short: tx(
      "Adorno rápido: la nota, su vecina de arriba o de abajo, y otra vez la nota",
      "A quick ornament: the note, its upper or lower neighbour, and the note again",
    ),
    example: {
      notes: "C5:0.125, D5:0.125, C5:1.75, E5:0.125, D5:0.125, E5:1.75",
      key: "C major",
      tempo: 72,
    },
    see: ["trill", "ornament"],
  },
  {
    id: "turn",
    category: "melody",
    title: tx("Grupeto", "Turn (gruppetto)"),
    forms: ["grupeto", "grupetos", "gruppetto", "grupetto"],
    short: tx(
      "Adorno de cuatro notas que gira alrededor de la principal: arriba, ella, abajo y ella",
      "A four-note ornament circling the main note: above, the note, below, the note",
    ),
    example: {
      notes: "D5:0.25, C5:0.25, B4:0.25, C5:0.25, E5:2",
      key: "C major",
      tempo: 66,
    },
    see: ["ornament", "mordent"],
  },
  {
    id: "glissando",
    category: "melody",
    title: tx("Glissando", "Glissando"),
    forms: ["glissando", "glissandi", "glis.", "gliss."],
    short: tx(
      "Deslizamiento rápido por todas las notas entre dos alturas; al piano, arrastrando el dedo por las teclas",
      "A fast slide through every note between two pitches; on the piano, by dragging a finger over the keys",
    ),
  },
  {
    id: "chromaticism",
    category: "melody",
    title: tx("Cromatismo", "Chromaticism"),
    forms: ["cromatismo", "cromatismos", "chromaticism"],
    short: tx(
      "Uso de notas ajenas a la escala de la tonalidad, a menudo moviéndose por semitono",
      "The use of notes outside the key's scale, often moving by half step",
    ),
    topic: "chromatic.secondary",
    see: ["line-cliche", "passing-diminished"],
  },
  {
    id: "cadenza",
    category: "melody",
    title: tx("Floritura (cadenza)", "Cadenza (fioritura)"),
    forms: ["cadenza", "cadenzas", "floritura", "florituras", "fioritura", "fioriture"],
    short: tx(
      "Pasaje virtuoso y libre de ritmo, a menudo en notas pequeñas, que adorna un punto de la melodía",
      "A free, virtuosic passage, often in small notes, decorating a point of the tune",
    ),
    body: tx(
      "No confundir con la [cadencia](#cadences.authentic), el final de una frase. En los nocturnos de Chopin, las florituras de la derecha imitan los adornos de una soprano.",
      "Not to be confused with a [cadence](#cadences.authentic), the close of a phrase. In Chopin's nocturnes, the right hand's flourishes imitate a soprano's ornaments.",
    ),
    see: ["bel-canto", "nocturne"],
  },
  {
    id: "bel-canto",
    category: "melody",
    title: tx("Bel canto", "Bel canto"),
    forms: ["bel canto", "belcanto"],
    short: tx(
      "El canto de la ópera italiana de principios del XIX: legato, melodías largas y adornos virtuosos",
      "Early 19th-century Italian opera singing: legato, long melodies and virtuosic ornaments",
    ),
    body: tx(
      "Bellini y Donizetti son sus maestros; Chopin lo llevó al piano en sus [nocturnos](#glossary/nocturne).",
      "Bellini and Donizetti are its masters; Chopin brought it to the piano in his [nocturnes](#glossary/nocturne).",
    ),
    see: ["nocturne", "cadenza"],
  },
];

const rhythm: readonly Term[] = [
  {
    id: "syncopation",
    category: "rhythm",
    title: tx("Síncopa", "Syncopation"),
    forms: [
      "síncopa",
      "síncopas",
      "sincopado",
      "sincopada",
      "sincopados",
      "sincopadas",
      "syncopation",
      "syncopated",
    ],
    short: tx(
      "Acento en una parte débil que se prolonga sobre la fuerte siguiente",
      "An accent on a weak part that carries over the next strong one",
    ),
    example: {
      notes: "C3:2 C4:0.5, D4:1, E4:0.5, C3:2 F4:0.5, G4:1, A4:0.5 | C3:4 C5:4",
      key: "C major",
      tempo: 96,
    },
    ear: true,
    see: ["offbeat", "ragtime"],
  },
  {
    id: "offbeat",
    category: "rhythm",
    title: tx("Contratiempo", "Offbeat"),
    forms: ["contratiempo", "contratiempos", "offbeat", "off-beat", "offbeats"],
    short: tx(
      "Nota o acento en la segunda mitad de un tiempo, con silencio en la primera",
      "A note or accent on the second half of a beat, with silence on the first",
    ),
    see: ["syncopation", "swing"],
  },
  {
    id: "triplet",
    category: "rhythm",
    title: tx("Tresillo", "Triplet"),
    forms: ["tresillo", "tresillos", "triplet", "triplets"],
    short: tx("Tres notas en el tiempo de dos", "Three notes in the time of two"),
    example: {
      notes: "C4:0.333, D4:0.333, E4:0.334, F4:0.333, G4:0.333, A4:0.334, G4:2",
      key: "C major",
      tempo: 80,
    },
    ear: true,
    see: ["swing", "hemiola"],
  },
  {
    id: "hemiola",
    category: "rhythm",
    title: tx("Hemiolia", "Hemiola"),
    forms: ["hemiolia", "hemiola", "hemiolas"],
    short: tx(
      "Dos compases de tres que suenan como tres de dos, por cómo caen los acentos",
      "Two bars of three that sound like three bars of two, through where the accents fall",
    ),
    body: tx(
      "Es típica de las cadencias barrocas en 3/4 (la zarabanda, el minueto): los dos últimos compases se ensanchan y frenan la llegada a la tónica.",
      "It is typical of Baroque cadences in 3/4 (sarabande, minuet): the last two bars broaden and slow the arrival on the tonic.",
    ),
    see: ["sarabande", "triplet"],
  },
  {
    id: "fermata",
    category: "rhythm",
    title: tx("Calderón", "Fermata"),
    forms: ["calderón", "calderones", "fermata", "fermatas"],
    short: tx(
      "Signo que alarga una nota o un silencio lo que quiera el intérprete",
      "A sign that holds a note or rest as long as the player wishes",
    ),
  },
];

const tempo: readonly Term[] = [
  {
    id: "lento",
    category: "tempo",
    title: tx("Lento", "Lento"),
    forms: ["lento"],
    short: tx(
      "Despacio y muy tranquilo, unos 40–60 tiempos por minuto",
      "Slow and very calm, about 40–60 beats a minute",
    ),
    see: ["adagio", "andante"],
  },
  {
    id: "adagio",
    category: "tempo",
    title: tx("Adagio", "Adagio"),
    forms: ["adagio"],
    short: tx("Lento y reposado, unos 55–75 por minuto", "Slow and at ease, about 55–75 a minute"),
    see: ["lento", "andante"],
  },
  {
    id: "andante",
    category: "tempo",
    title: tx("Andante", "Andante"),
    forms: ["andante"],
    short: tx(
      "Al paso, caminando: unos 75–105 por minuto",
      "At a walking pace: about 75–105 a minute",
    ),
    see: ["adagio", "moderato"],
  },
  {
    id: "moderato",
    category: "tempo",
    title: tx("Moderato", "Moderato"),
    forms: ["moderato"],
    short: tx(
      "Ni rápido ni lento, unos 100–120 por minuto",
      "Neither fast nor slow, about 100–120 a minute",
    ),
    see: ["andante", "allegro"],
  },
  {
    id: "allegro",
    category: "tempo",
    title: tx("Allegro", "Allegro"),
    forms: ["allegro", "allegretto"],
    short: tx(
      "Rápido y alegre, unos 120–160 por minuto",
      "Fast and lively, about 120–160 a minute",
    ),
    see: ["moderato", "presto"],
  },
  {
    id: "presto",
    category: "tempo",
    title: tx("Presto", "Presto"),
    forms: ["presto", "prestissimo"],
    short: tx("Muy rápido, por encima de 170 por minuto", "Very fast, above 170 a minute"),
    see: ["allegro"],
  },
  {
    id: "ritardando",
    category: "tempo",
    title: tx("Ritardando", "Ritardando"),
    forms: ["ritardando", "rit.", "ritenuto", "rallentando", "rall."],
    short: tx("Ir frenando poco a poco", "Slowing down little by little"),
    see: ["accelerando", "a-tempo"],
  },
  {
    id: "accelerando",
    category: "tempo",
    title: tx("Accelerando", "Accelerando"),
    forms: ["accelerando", "accel.", "en animant", "animando", "stringendo"],
    short: tx("Ir acelerando poco a poco", "Speeding up little by little"),
    see: ["ritardando"],
  },
  {
    id: "a-tempo",
    category: "tempo",
    title: tx("A tempo (tempo I)", "A tempo (tempo I)"),
    forms: ["a tempo", "tempo i", "tempo primo"],
    short: tx(
      "Volver al tempo de antes, o al del principio, después de un cambio",
      "Return to the previous tempo, or the opening one, after a change",
    ),
    see: ["ritardando", "rubato"],
  },
  {
    id: "senza-tempo",
    category: "tempo",
    title: tx("Senza tempo", "Senza tempo"),
    forms: ["senza tempo", "senza misura", "ad libitum", "ad lib."],
    short: tx(
      "Sin pulso fijo: el intérprete toca el pasaje con libertad",
      "Without a steady beat: the player takes the passage freely",
    ),
    see: ["rubato", "cadenza"],
  },
  {
    id: "rubato",
    category: "tempo",
    title: tx("Rubato", "Rubato"),
    forms: ["rubato", "tempo rubato"],
    short: tx(
      "Estirar y adelantar el tempo con libertad para dar forma a la frase",
      "Stretching and pushing the tempo freely to shape the phrase",
    ),
    see: ["senza-tempo"],
  },
  {
    id: "agitato",
    category: "tempo",
    title: tx("Agitato", "Agitato"),
    forms: ["agitato"],
    short: tx("Agitado, inquieto", "Agitated, restless"),
  },
  {
    id: "calmato",
    category: "tempo",
    title: tx("Calmato", "Calmato"),
    forms: ["calmato", "calmando"],
    short: tx("Calmado, o calmándose poco a poco", "Calm, or calming down little by little"),
  },
  {
    id: "con-forza",
    category: "tempo",
    title: tx("Con forza", "Con forza"),
    forms: ["con forza"],
    short: tx("Con fuerza y energía", "With force and energy"),
  },
  {
    id: "morendo",
    category: "tempo",
    title: tx("Morendo", "Morendo"),
    forms: ["morendo"],
    short: tx(
      "Muriéndose: apagándose a la vez en volumen y en tempo",
      "Dying away, both in volume and in tempo",
    ),
    see: ["diminuendo", "ritardando"],
  },
  {
    id: "espressivo",
    category: "tempo",
    title: tx("Espressivo", "Espressivo"),
    forms: ["espressivo", "espress.", "expressif", "très expressif", "con espressione"],
    short: tx(
      "Con expresión, dando forma y sentimiento a cada frase",
      "Expressively, shaping each phrase with feeling",
    ),
    see: ["cantabile", "rubato"],
  },
  {
    id: "cantabile",
    category: "tempo",
    title: tx("Cantabile", "Cantabile"),
    forms: ["cantabile", "cantando"],
    short: tx(
      "Como si se cantara: la melodía ligada y destacada sobre el acompañamiento",
      "As if sung: the tune smooth and brought out above the accompaniment",
    ),
    see: ["legato", "bel-canto"],
  },
  {
    id: "dolce",
    category: "tempo",
    title: tx("Dolce", "Dolce"),
    forms: ["dolce"],
    short: tx("Dulce, suave y delicado", "Sweetly, softly and delicately"),
  },
];

const dynamics: readonly Term[] = [
  {
    id: "dynamics",
    category: "dynamics",
    title: tx("Dinámica", "Dynamics"),
    forms: ["dinámica", "dinámicas", "matices", "dynamics"],
    short: tx(
      "El volumen al que se toca y cómo cambia, escrito con letras italianas y reguladores",
      "How loud the music is played and how that changes, written with Italian letters and hairpins",
    ),
    body: tx(
      md`
        De más suave a más fuerte: *ppp*, *pp* (pianissimo), *p* (piano), *mp* (mezzo piano),
        *mf* (mezzo forte), *f* (forte), *ff* (fortissimo) y *fff*. Los reguladores (< y >) piden
        [crescendo](#glossary/crescendo) o [diminuendo](#glossary/diminuendo).
      `,
      md`
        From softest to loudest: *ppp*, *pp* (pianissimo), *p* (piano), *mp* (mezzo piano), *mf*
        (mezzo forte), *f* (forte), *ff* (fortissimo) and *fff*. Hairpins (< and >) ask for a
        [crescendo](#glossary/crescendo) or a [diminuendo](#glossary/diminuendo).
      `,
    ),
    see: ["forte", "pianissimo", "crescendo"],
  },
  {
    id: "forte",
    category: "dynamics",
    title: tx("Forte", "Forte"),
    forms: ["forte", "fortissimo", "ff", "fff", "ffff"],
    short: tx(
      "Fuerte; con dos o tres letras, muy fuerte o lo más fuerte posible",
      "Loud; with two or three letters, very loud or as loud as possible",
    ),
    see: ["dynamics", "pianissimo"],
  },
  {
    id: "pianissimo",
    category: "dynamics",
    title: tx("Pianissimo", "Pianissimo"),
    forms: ["pianissimo", "pianísimo", "pp", "ppp", "pppp"],
    short: tx(
      "Muy suave; con tres letras, lo más suave posible",
      "Very soft; with three letters, as soft as possible",
    ),
    see: ["dynamics", "forte"],
  },
  {
    id: "sforzando",
    category: "dynamics",
    title: tx("Sforzando", "Sforzando"),
    forms: ["sforzando", "sforzato", "sfz", "sfff"],
    short: tx(
      "Un golpe fuerte y súbito en una sola nota o acorde",
      "A sudden strong attack on a single note or chord",
    ),
    see: ["accent"],
  },
  {
    id: "crescendo",
    category: "dynamics",
    title: tx("Crescendo", "Crescendo"),
    forms: ["crescendo", "crescendos", "cresc."],
    short: tx("Ir subiendo de volumen poco a poco", "Getting louder little by little"),
    see: ["diminuendo", "dynamics"],
  },
  {
    id: "diminuendo",
    category: "dynamics",
    title: tx("Diminuendo", "Diminuendo"),
    forms: ["diminuendo", "decrescendo", "dim.", "decresc."],
    short: tx("Ir bajando de volumen poco a poco", "Getting softer little by little"),
    see: ["crescendo", "morendo"],
  },
  {
    id: "staccato",
    category: "dynamics",
    title: tx("Staccato (picado)", "Staccato"),
    forms: ["staccato", "staccatos", "picado", "picados", "picada", "picadas"],
    short: tx(
      "Notas cortas y separadas, escritas con un punto encima",
      "Short, detached notes, written with a dot above",
    ),
    see: ["legato", "accent"],
  },
  {
    id: "legato",
    category: "dynamics",
    title: tx("Legato", "Legato"),
    forms: ["legato"],
    short: tx(
      "Notas unidas, sin corte entre ellas, a menudo bajo una ligadura",
      "Notes joined with no gap between them, often under a slur",
    ),
    see: ["staccato", "cantabile"],
  },
  {
    id: "accent",
    category: "dynamics",
    title: tx("Acento", "Accent"),
    // "Acentuada" / "accented" describe a note on a strong beat (an accented passing tone), not
    // this sign: they are left out.
    forms: ["acento", "acentos", "accent", "accents", "marcato"],
    short: tx(
      "Signo (>) que pide destacar una nota tocándola más fuerte que las de alrededor",
      "A sign (>) asking for a note to stand out, played louder than those around it",
    ),
    see: ["sforzando", "syncopation"],
  },
  {
    id: "sustain-pedal",
    category: "dynamics",
    title: tx("Pedal de resonancia", "Sustain pedal"),
    forms: ["pedal de resonancia", "pedal derecho", "sustain pedal", "damper pedal", "ped."],
    short: tx(
      "Levanta los apagadores del piano: las notas siguen sonando al soltarlas",
      "It lifts the piano's dampers: notes keep sounding once released",
    ),
    body: tx(
      "Se escribe *Ped.* donde se pisa y un asterisco o el final de una línea donde se suelta; *½ Ped.* pide pisarlo a medias, para un poco de resonancia sin emborronar.",
      "It is written *Ped.* where it goes down and an asterisk or the end of a line where it comes up; *½ Ped.* asks for half pedal, some resonance without blurring.",
    ),
    see: ["legato"],
  },
];

/** Every term, by category. */
export const TERMS: readonly Term[] = [
  ...jazz,
  ...form,
  ...texture,
  ...melody,
  ...rhythm,
  ...tempo,
  ...dynamics,
];

const BY_ID = new Map(TERMS.map((term) => [term.id, term]));

export function termById(id: string): Term | undefined {
  return BY_ID.get(id);
}
