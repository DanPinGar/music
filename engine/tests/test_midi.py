import struct

import pytest

from segno_engine.artifacts import Note, Notes, Pedal, Pedals
from segno_engine.midi import TICKS_PER_BEAT, midi_bytes, parse_pitch, pitch_name


def note(pitch: int, onset: float, offset: float, hand: str | None) -> Note:
    return Note.model_validate(
        {
            "id": f"n_{pitch}_{onset}",
            "pitch": pitch,
            "onset": onset,
            "offset": offset,
            "hand": hand,
            "confidence": 1.0,
            "sources": ["vision"],
        }
    )


def read_tracks(data: bytes) -> tuple[int, list[list[tuple[int, bytes]]]]:
    """Ticks per beat and each track's (absolute tick, event) pairs."""
    assert data[:4] == b"MThd"
    _, kind, count, division = struct.unpack(">IHHH", data[4:14])
    assert kind == 1
    position = 14
    tracks: list[list[tuple[int, bytes]]] = []
    for _ in range(count):
        assert data[position : position + 4] == b"MTrk"
        (length,) = struct.unpack(">I", data[position + 4 : position + 8])
        body = data[position + 8 : position + 8 + length]
        position += 8 + length
        events: list[tuple[int, bytes]] = []
        index = tick = 0
        while index < len(body):
            delta = 0
            while True:
                byte = body[index]
                index += 1
                delta = (delta << 7) | (byte & 0x7F)
                if not byte & 0x80:
                    break
            tick += delta
            if body[index] == 0xFF:
                size = body[index + 2]
                events.append((tick, body[index : index + 3 + size]))
                index += 3 + size
            else:
                events.append((tick, body[index : index + 3]))
                index += 3
        tracks.append(events)
    return division, tracks


def test_writes_a_track_per_hand_at_the_notes_times() -> None:
    notes = Notes(
        notes=(
            note(60, 0.0, 0.5, "R"),
            note(36, 0.25, 2.0, "L"),
            note(60, 0.5, 0.75, "R"),  # repeated: ends and starts on the same tick
        )
    )
    division, (conductor, right, left) = read_tracks(midi_bytes(notes))

    assert division == TICKS_PER_BEAT
    assert conductor[0] == (0, b"\xff\x51\x03\x07\xa1\x20")  # 500 000 us a beat: 120 bpm
    assert right[0] == (0, b"\xff\x03\x0aRight hand")
    assert right[1:-1] == [
        (0, b"\x90\x3c\x50"),
        (960, b"\x80\x3c\x00"),
        (960, b"\x90\x3c\x50"),
        (1440, b"\x80\x3c\x00"),
    ]
    assert left[1:-1] == [(480, b"\x91\x24\x50"), (3840, b"\x81\x24\x00")]
    assert right[-1][1] == left[-1][1] == b"\xff\x2f\x00"


def test_puts_notes_without_a_hand_in_one_track() -> None:
    _, tracks = read_tracks(midi_bytes(Notes(notes=(note(64, 1.0, 1.5, None),))))
    assert len(tracks) == 2
    assert tracks[1][0] == (0, b"\xff\x03\x05Piano")


def test_each_channel_gets_the_pedals_once() -> None:
    notes = Notes(
        notes=(note(60, 0.0, 1.0, "R"), note(36, 0.0, 1.0, "L"), note(64, 0.5, 1.0, None))
    )
    pedals = Pedals(
        pedals=(
            Pedal(pedal="sustain", onset=0.0, offset=1.0),
            Pedal(pedal="soft", onset=0.5, offset=0.75),
        )
    )
    _, (_, right, left, piano) = read_tracks(midi_bytes(notes, pedals))
    controls = [
        [(tick, event) for tick, event in track if event[0] & 0xF0 == 0xB0]
        for track in (right, left, piano)
    ]
    assert controls[0] == [
        (0, b"\xb0\x40\x7f"),
        (960, b"\xb0\x43\x7f"),
        (1440, b"\xb0\x43\x00"),
        (1920, b"\xb0\x40\x00"),
    ]
    assert controls[1][0] == (0, b"\xb1\x40\x7f")
    assert controls[2] == []  # Channel 1's pedals are in the right hand's track.
    # The pedal goes down after the note it holds starts, and up after the note ends.
    assert right[1:3] == [(0, b"\x90\x3c\x50"), (0, b"\xb0\x40\x7f")]
    assert right[-3:-1] == [(1920, b"\x80\x3c\x00"), (1920, b"\xb0\x40\x00")]


def test_pedals_without_notes_have_a_track() -> None:
    pedals = Pedals(pedals=(Pedal(pedal="sustain", onset=0.5, offset=1.0),))
    _, tracks = read_tracks(midi_bytes(Notes(notes=()), pedals))
    assert tracks[1][1:-1] == [(960, b"\xb0\x40\x7f"), (1920, b"\xb0\x40\x00")]


def test_names_pitches() -> None:
    assert [pitch_name(pitch) for pitch in (21, 60, 61, 108)] == ["A0", "C4", "C#4", "C8"]
    assert [parse_pitch(text) for text in ("A0", "c4", "F#1", "Bb2", "60", "C-1")] == [
        21,
        60,
        30,
        46,
        60,
        0,
    ]
    for wrong in ("H2", "C", "", "C#", "128", "G#9"):
        with pytest.raises(ValueError, match="not a"):
            parse_pitch(wrong)
