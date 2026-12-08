"""Standard MIDI files from notes (and pedals): one track per hand, at 120 beats per minute so
a beat is half a second whatever the music's tempo (the notes keep their real times).

The format is small enough to write directly: a header chunk, then one chunk per track of
events separated by variable-length delta times.
"""

import struct
from collections.abc import Sequence
from pathlib import Path

from segno_engine.artifacts import Note, Notes, Pedal, Pedals

TICKS_PER_BEAT = 960
SECONDS_PER_BEAT = 0.5
VELOCITY = 80
"""For notes whose velocity is unknown."""
NAMES = ("C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B")
CONTROLLERS = {"sustain": 64, "soft": 67}
# At the same tick: notes end (a repeated note), pedals rise, notes start, pedals go down (a
# pedal changed just after the note it is to hold, as a pianist does).
NOTE_OFF, PEDAL_UP, NOTE_ON, PEDAL_DOWN = range(4)


def write_midi(notes: Notes, path: Path, pedals: Pedals | None = None) -> None:
    """Writes the notes as a type 1 MIDI file: the right hand on channel 1, the left on 2, each
    with the pedals."""
    path.write_bytes(midi_bytes(notes, pedals))


def midi_bytes(notes: Notes, pedals: Pedals | None = None) -> bytes:
    tempo = round(SECONDS_PER_BEAT * 1_000_000).to_bytes(3, "big")
    tracks = [_track([(0, b"\xff\x51\x03" + tempo)])]
    parts = [
        ("Right hand", 0, [note for note in notes.notes if note.hand == "R"]),
        ("Left hand", 1, [note for note in notes.notes if note.hand == "L"]),
        ("Piano", 0, [note for note in notes.notes if note.hand is None]),
    ]
    pressed = pedals.pedals if pedals else ()
    pedalled: set[int] = set()
    for name, channel, part in parts:
        if part:
            # The first track of each channel holds its pedals.
            held = () if channel in pedalled else pressed
            pedalled.add(channel)
            tracks.append(_track(_events(name, channel, part, held)))
    if pressed and not pedalled:
        tracks.append(_track(_events("Piano", 0, [], pressed)))
    header = b"MThd" + struct.pack(">IHHH", 6, 1, len(tracks), TICKS_PER_BEAT)
    return header + b"".join(tracks)


def _events(
    name: str, channel: int, notes: Sequence[Note], pedals: Sequence[Pedal] = ()
) -> list[tuple[int, bytes]]:
    title = name.encode("ascii")
    timed: list[tuple[int, int, int, bytes]] = []
    for note in notes:
        start, end = _ticks(note.onset), _ticks(note.offset)
        velocity = note.velocity or VELOCITY
        timed.append((start, NOTE_ON, note.pitch, bytes([0x90 | channel, note.pitch, velocity])))
        off = bytes([0x80 | channel, note.pitch, 0])
        timed.append((max(end, start + 1), NOTE_OFF, note.pitch, off))
    for pedal in pedals:
        start, end = _ticks(pedal.onset), _ticks(pedal.offset)
        controller = CONTROLLERS[pedal.pedal]
        down = bytes([0xB0 | channel, controller, 127])
        timed.append((start, PEDAL_DOWN, controller, down))
        up = bytes([0xB0 | channel, controller, 0])
        timed.append((max(end, start + 1), PEDAL_UP, controller, up))
    timed.sort()
    named = (0, b"\xff\x03" + _variable(len(title)) + title)
    return [named, *((tick, message) for tick, _, _, message in timed)]


def _track(events: list[tuple[int, bytes]]) -> bytes:
    body = bytearray()
    now = 0
    for tick, message in events:
        body += _variable(tick - now) + message
        now = tick
    body += b"\x00\xff\x2f\x00"  # end of track
    return b"MTrk" + struct.pack(">I", len(body)) + bytes(body)


def _variable(value: int) -> bytes:
    """A MIDI variable-length quantity: 7 bits per byte, the last byte without the top bit."""
    groups = [value & 0x7F]
    value >>= 7
    while value:
        groups.append(0x80 | (value & 0x7F))
        value >>= 7
    return bytes(reversed(groups))


def _ticks(seconds: float) -> int:
    return round(seconds / SECONDS_PER_BEAT * TICKS_PER_BEAT)


def pitch_name(pitch: int) -> str:
    """'C4' for 60."""
    return f"{NAMES[pitch % 12]}{pitch // 12 - 1}"


def parse_pitch(text: str) -> int:
    """A MIDI note number from '60', 'C4', 'F#1' or 'Bb2'."""
    text = text.strip()
    if text.lstrip("-").isdigit():
        pitch = int(text)
    else:
        letter, rest = text[:1].upper(), text[1:]
        if not letter or letter not in "CDEFGAB":
            raise ValueError(f"not a note: {text!r}")
        semitone = NAMES.index(letter)
        if rest[:1] in ("#", "♯"):
            semitone, rest = semitone + 1, rest[1:]
        elif rest[:1] in ("b", "♭"):
            semitone, rest = semitone - 1, rest[1:]
        if not rest.lstrip("-").isdigit():
            raise ValueError(f"not a note: {text!r}")
        pitch = 12 * (int(rest) + 1) + semitone
    if not 0 <= pitch <= 127:
        raise ValueError(f"not a MIDI note: {text!r}")
    return pitch
