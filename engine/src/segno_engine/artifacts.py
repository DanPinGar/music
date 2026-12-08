"""Artifacts the engine writes: versioned JSON documents, one JSON Schema each.

The schemas in the repository's `schemas/artifacts/` are generated from these models
(`segno-engine schemas`), and a test fails when they are out of date. Times are seconds from
the start of the video; positions are pixels of the video frame (ADR 0002).

`keyboard/v1` and `notes/v1` are frozen (Phase 1B): readers refuse fields they do not know,
so any change to them, even a new optional field, takes a new version.
"""

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class Artifact(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        frozen=True,
        validate_by_name=True,
        validate_by_alias=True,
        serialize_by_alias=True,
    )


# keyboard/v1


class Key(Artifact):
    """One key of the keyboard drawn in the video."""

    pitch: Annotated[int, Field(ge=0, le=127, description="MIDI note number (60 is middle C).")]
    black: bool
    left: float = Field(description="x of the key's left edge.")
    right: float = Field(description="x of the key's right edge.")


class Keyboard(Artifact):
    """Where the keyboard is in the video, and which key is which."""

    schema_: Literal["keyboard/v1"] = Field(default="keyboard/v1", alias="schema")
    width: int = Field(gt=0, description="Width of the frame the positions refer to.")
    height: int = Field(gt=0, description="Height of the frame the positions refer to.")
    top: float = Field(description="y of the keys' top edge, where falling notes start sounding.")
    black_bottom: float = Field(description="y where the black keys end.")
    bottom: float = Field(description="y of the keys' bottom edge.")
    keys: tuple[Key, ...] = Field(description="Every key, lowest pitch first.")


# notes/v1

type Hand = Literal["L", "R"]
type NoteSource = Literal["vision", "audio"]


class Note(Artifact):
    id: str = Field(description='Unique within the document, as "n_0412".')
    pitch: Annotated[int, Field(ge=0, le=127, description="MIDI note number.")]
    onset: float = Field(ge=0, description="When the note starts, in seconds.")
    offset: float = Field(ge=0, description="When the note ends, in seconds.")
    velocity: Annotated[int, Field(ge=1, le=127)] | None = Field(
        default=None, description="How hard it was played; null when unknown (vision alone)."
    )
    hand: Hand | None = Field(default=None, description="null when the hands are not told apart.")
    track: int | None = Field(
        default=None,
        ge=0,
        description="Colour the video drew the note in, numbered from the lowest-pitched one.",
    )
    confidence: Annotated[float, Field(ge=0, le=1, description="0 = a guess, 1 = certain.")]
    sources: tuple[NoteSource, ...] = Field(min_length=1, description="What found the note.")


class Notes(Artifact):
    """The notes played in a video."""

    schema_: Literal["notes/v1"] = Field(default="notes/v1", alias="schema")
    notes: tuple[Note, ...] = Field(description="By onset, then pitch.")


# notes/v2: as notes/v1, and a note may come from the user, who added or corrected it in the
# note editor. The core writes the user's revisions in it; it reads both.

type NoteSourceV2 = Literal["vision", "audio", "user"]


class NoteV2(Note):
    sources: tuple[NoteSourceV2, ...] = Field(  # type: ignore[assignment]
        min_length=1, description="What found the note: user for notes added or corrected by hand."
    )


class NotesV2(Artifact):
    """The notes played in a video, some perhaps added or corrected by the user."""

    schema_: Literal["notes/v2"] = Field(default="notes/v2", alias="schema")
    notes: tuple[NoteV2, ...] = Field(description="By onset, then pitch.")


# pedals/v1

type PedalKind = Literal["sustain", "soft"]


class Pedal(Artifact):
    """A pedal held down."""

    pedal: PedalKind = Field(description="sustain (MIDI controller 64) or soft (67).")
    onset: float = Field(ge=0, description="When it is pressed, in seconds.")
    offset: float = Field(ge=0, description="When it is let go, in seconds.")


class Pedals(Artifact):
    """The pedals heard in a video's sound, on the time of its notes."""

    schema_: Literal["pedals/v1"] = Field(default="pedals/v1", alias="schema")
    pedals: tuple[Pedal, ...] = Field(description="By onset.")


# beats/v1


class BeatGrid(Artifact):
    """The beats and bars of a video's sound."""

    schema_: Literal["beats/v1"] = Field(default="beats/v1", alias="schema")
    beats: tuple[float, ...] = Field(description="Seconds of each beat, in order.")
    downbeats: tuple[float, ...] = Field(
        description="The beats heard starting a bar, in order: a bar may be heard longer or "
        "shorter than the others."
    )
    beats_per_bar: Annotated[int, Field(ge=1, le=16, description="The most common bar length.")]
    first_bar: int = Field(
        ge=0,
        description="Index in beats of the beat that starts bar 1, the bars then following "
        "every beats_per_bar beats; the beats before it are a pickup.",
    )


# sections/v1


class Section(Artifact):
    start: float = Field(ge=0, description="Seconds.")
    end: float = Field(ge=0, description="Seconds.")
    label: str = Field(
        pattern="^[A-Z]+$", description="A, B, C…: sections with the same label sound alike."
    )


class Sections(Artifact):
    """The sections of a piece, as its sound suggests them."""

    schema_: Literal["sections/v1"] = Field(default="sections/v1", alias="schema")
    sections: tuple[Section, ...] = Field(
        description="One after another, from the start of the sound to its end."
    )


ARTIFACTS: dict[str, type[Artifact]] = {
    "keyboard.v1": Keyboard,
    "notes.v1": Notes,
    "notes.v2": NotesV2,
    "pedals.v1": Pedals,
    "beats.v1": BeatGrid,
    "sections.v1": Sections,
}


def json_schema(model: type[Artifact]) -> dict[str, Any]:
    """The JSON Schema of an artifact, as committed in `schemas/artifacts/`."""
    return {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        **model.model_json_schema(by_alias=True, mode="serialization"),
    }
