"""Falling-notes videos drawn from known notes, for the tests and the evaluation.

Rendering notes whose times are known gives perfect reference data in any quantity, in varied
styles: keyboard size and margins, colours, speeds, backgrounds, outlines, rounded corners,
shading, glow where notes are played, a filmed keyboard (unevenly lit, hands over it), and the
frame rate and compression of the encoded file.
"""

import subprocess
from collections.abc import Callable, Iterator, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

import numpy as np
from numpy.typing import NDArray

from segno_engine.media import Image, MediaError, VideoInfo, find_tool, scale_width

type Rgb = tuple[int, int, int]
type HandName = Literal["L", "R"]

BLACK_PITCH_CLASSES = frozenset({1, 3, 6, 8, 10})
# How far each black key sits from the gap between its white keys, in white-key widths.
BLACK_OFFSETS = {1: -0.1, 3: 0.1, 6: -0.12, 8: 0.0, 10: 0.12}
SKIN = (96, 66, 52)


def is_black(pitch: int) -> bool:
    return pitch % 12 in BLACK_PITCH_CLASSES


@dataclass(frozen=True)
class SynthNote:
    pitch: int
    onset: float
    offset: float
    hand: HandName


@dataclass(frozen=True)
class Style:
    width: int = 1280
    height: int = 720
    fps: float = 30.0
    lowest: int = 21
    highest: int = 108
    margin: float = 0.0
    """Empty space left and right of the keyboard, as a fraction of the width."""
    keyboard_height: float = 0.2
    """Height of the keyboard, as a fraction of the frame's."""
    speed: float = 0.35
    """How fast the notes fall, in frame heights per second."""
    left: tuple[Rgb, Rgb] = ((110, 170, 230), (30, 100, 190))
    """Left-hand colours, for notes on white keys and on black keys."""
    right: tuple[Rgb, Rgb] = ((150, 225, 60), (80, 150, 20))
    background: Literal["dark", "gradient", "photo", "painting"] = "photo"
    outline: Rgb | None = (20, 30, 60)
    rounded: bool = True
    glow: bool = True
    lit_keys: bool = True
    falling: bool = True
    """Whether notes fall towards the keyboard (or only light up its keys)."""
    grid: bool = True
    top_line: Rgb | None = (190, 30, 30)
    shading: float = 0.0
    """How much darker notes are on their right than on their left (0: flat colour), as when a
    renderer lights them from one side."""
    gap: float = 0.0
    """Rows left empty at the end of each note, so that a note repeated straight away still
    shows apart without outlines (as Synthesia and pianoREADER draw them)."""
    light: float = 0.0
    """How much dimmer the keyboard is at its left end than at its right (0: evenly lit), as
    on a filmed piano."""
    hands: bool = False
    """Two hands moving over the keyboard and hiding some of its keys, as on a filmed piano."""
    seed: int = 0


@dataclass
class _Geometry:
    hit: int
    """First row of the keys: notes sound when they reach it."""
    spans: dict[int, tuple[int, int]] = field(default_factory=dict[int, tuple[int, int]])
    """Each key's columns."""


def _geometry(style: Style) -> _Geometry:
    hit = round(style.height * (1 - style.keyboard_height))
    whites = [pitch for pitch in range(style.lowest, style.highest + 1) if not is_black(pitch)]
    left = style.width * style.margin
    key_width = style.width * (1 - 2 * style.margin) / len(whites)
    geometry = _Geometry(hit=hit)
    for index, pitch in enumerate(whites):
        geometry.spans[pitch] = (
            round(left + index * key_width),
            round(left + (index + 1) * key_width),
        )
        if is_black(pitch + 1) and pitch + 1 <= style.highest:
            centre = left + (index + 1 + BLACK_OFFSETS[(pitch + 1) % 12]) * key_width
            half = 0.29 * key_width
            geometry.spans[pitch + 1] = (round(centre - half), round(centre + half))
    return geometry


def _smooth_noise(
    rng: np.random.Generator, height: int, width: int, cells: int
) -> NDArray[np.float32]:
    """Smooth random values in 0..1: a coarse grid of random values, bilinearly enlarged."""
    rows, columns = max(2, cells * height // width), max(2, cells)
    grid = rng.random((rows, columns)).astype(np.float32)
    y = np.linspace(0, rows - 1, height, dtype=np.float32)
    x = np.linspace(0, columns - 1, width, dtype=np.float32)
    y0 = np.minimum(y.astype(np.int64), rows - 2)
    x0 = np.minimum(x.astype(np.int64), columns - 2)
    fy, fx = (y - y0)[:, None], (x - x0)[None, :]
    top = grid[y0][:, x0] * (1 - fx) + grid[y0][:, x0 + 1] * fx
    bottom = grid[y0 + 1][:, x0] * (1 - fx) + grid[y0 + 1][:, x0 + 1] * fx
    return (top * (1 - fy) + bottom * fy).astype(np.float32)


def _background(style: Style, rows: int) -> NDArray[np.float32]:
    rng = np.random.default_rng(style.seed)
    shape = (rows, style.width)
    if style.background == "dark":
        image = np.broadcast_to(np.array([28, 28, 34], np.float32), (*shape, 3)).copy()
    elif style.background == "gradient":
        fade = np.linspace(0, 1, rows, dtype=np.float32)[:, None, None]
        image = np.broadcast_to(
            np.array([10, 12, 30], np.float32) * (1 - fade)
            + np.array([40, 30, 70], np.float32) * fade,
            (*shape, 3),
        ).copy()
    elif style.background == "photo":
        shade = 30 + 110 * (
            0.7 * _smooth_noise(rng, *shape, 6) + 0.3 * _smooth_noise(rng, *shape, 40)
        )
        image = np.repeat(shade[..., None], 3, axis=2)
    else:
        channels = [20 + 120 * _smooth_noise(rng, *shape, 5) for _ in range(3)]
        image = np.stack(channels, axis=-1)
    if style.grid:
        geometry = _geometry(style)
        for pitch, (start, _) in geometry.spans.items():
            if pitch % 12 in (0, 5):
                image[:, start] = image[:, start] * 0.6 + 110 * 0.4
    return image.astype(np.float32)


def _block(
    image: NDArray[np.float32],
    columns: tuple[int, int],
    top: float,
    bottom: float,
    colour: NDArray[np.float32],
    radius: float,
) -> None:
    """Paints a rectangle with rounded corners whose top and bottom fall between rows,
    blending the rows it only partly covers. `colour` is one colour, or one for each column."""
    start, end = columns
    rows = image.shape[0]
    first, last = max(0, int(np.floor(top))), min(rows, int(np.ceil(bottom)))
    if last <= first or end <= start:
        return
    body_first = max(first, int(np.ceil(top + radius)))
    body_last = min(last, int(np.floor(bottom - radius)))
    if body_last > body_first:
        image[body_first:body_last, start:end] = colour
    else:
        body_first = body_last = last
    for row in [*range(first, body_first), *range(max(body_last, body_first), last)]:
        cover = min(row + 1.0, bottom) - max(float(row), top)
        if cover <= 0:
            continue
        inset = 0.0
        if radius > 0:
            middle = row + 0.5
            distance = min(middle - top, bottom - middle)
            if distance < radius:
                inset = radius - np.sqrt(max(0.0, radius**2 - (radius - distance) ** 2))
        left, right = start + round(inset), end - round(inset)
        if right > left:
            part = colour if colour.ndim == 1 else colour[left - start : right - start]
            image[row, left:right] = image[row, left:right] * (1 - cover) + part * cover


def _glow_sprite(radius: int) -> NDArray[np.float32]:
    y, x = np.mgrid[-radius : radius + 1, -radius : radius + 1].astype(np.float32)
    distance = np.sqrt(x**2 + (y * 1.6) ** 2) / radius
    sprite = np.clip(1 - distance, 0, 1) ** 2
    spikes = np.clip(1 - np.abs(x) / 2.5, 0, 1) * np.clip(1 + y / radius, 0, 1) * (y < 0)
    return np.clip(sprite + 0.6 * spikes * (np.abs(x) % 5 < 2), 0, 1)


class Renderer:
    """Draws the frames of a falling-notes video of `notes`."""

    def __init__(self, notes: Sequence[SynthNote], style: Style, duration: float) -> None:
        self.notes = sorted(notes, key=lambda note: (note.onset, note.pitch))
        self.style = style
        self.duration = duration
        self.geometry = _geometry(style)
        hit = self.geometry.hit
        self.speed = style.speed * style.height
        self.background = _background(style, hit)
        self.keyboard = self._keyboard()
        white_width = min(
            end - start
            for pitch, (start, end) in self.geometry.spans.items()
            if not is_black(pitch)
        )
        self.white_width = white_width
        self.glow = _glow_sprite(max(4, round(0.9 * white_width)))
        self.radius = 0.2 * white_width if style.rounded else 0.0
        # About 2 pixels on a 1080p video's 37-pixel white keys.
        self.outline = max(1, round(0.055 * white_width))

    @property
    def info(self) -> VideoInfo:
        return VideoInfo(self.style.width, self.style.height, self.style.fps, self.duration)

    def _keyboard(self) -> NDArray[np.float32]:
        style, geometry = self.style, self.geometry
        rows = style.height - geometry.hit
        image = np.broadcast_to(np.array([12, 12, 14], np.float32), (rows, style.width, 3)).copy()
        for pitch, (start, end) in geometry.spans.items():
            if not is_black(pitch):
                image[:, start:end] = (250, 250, 238)
                image[:, start] = (90, 90, 90)
        for pitch, (start, end) in geometry.spans.items():
            if is_black(pitch):
                black_rows = round(0.63 * rows)
                image[:black_rows, start:end] = (22, 22, 24)
                image[black_rows - max(2, rows // 30) : black_rows, start:end] = (70, 70, 74)
        if style.light:
            fade = 1 - style.light * np.linspace(1, 0, style.width, dtype=np.float32)
            image *= fade[None, :, None]
        return image

    def _colour(self, pitch: int, hand: HandName) -> NDArray[np.float32]:
        pair = self.style.left if hand == "L" else self.style.right
        return np.array(pair[1] if is_black(pitch) else pair[0], np.float32)

    def frame(self, index: int) -> Image:
        style, geometry = self.style, self.geometry
        time = index / style.fps
        hit = geometry.hit
        play = self.background.copy()
        if style.grid:
            # A line every two seconds, falling with the notes.
            for line in np.arange(np.ceil(time / 2) * 2, time + hit / self.speed, 2.0):
                row = round(hit - (line - time) * self.speed)
                if 0 <= row < hit:
                    play[row] = play[row] * 0.5 + 120 * 0.5
        sounding: list[SynthNote] = []
        visible = [
            note
            for note in self.notes
            if note.onset - time <= hit / self.speed and note.offset > time
        ]
        # Notes on black keys are drawn over those on white keys.
        for note in sorted(visible, key=lambda note: is_black(note.pitch)):
            if note.onset <= time:
                sounding.append(note)
            if not style.falling:
                continue
            bottom = hit - (note.onset - time) * self.speed
            top = hit - (note.offset - time) * self.speed + style.gap
            start, end = geometry.spans[note.pitch]
            if not is_black(note.pitch):
                start, end = start + 1, end - 1
            colour = self._colour(note.pitch, note.hand)
            if style.outline is not None:
                line = self.outline
                _block(
                    play,
                    (start, end),
                    top,
                    bottom,
                    np.array(style.outline, np.float32),
                    self.radius,
                )
                _block(
                    play,
                    (start + line, end - line),
                    top + line,
                    bottom - line,
                    self._shaded(colour, end - start - 2 * line),
                    max(0.0, self.radius - line),
                )
            else:
                _block(
                    play, (start, end), top, bottom, self._shaded(colour, end - start), self.radius
                )
        if style.glow:
            for note in sounding:
                start, end = geometry.spans[note.pitch]
                self._add_glow(play, (start + end) // 2, hit, index + note.pitch)
        if style.top_line is not None:
            play[hit - 3 : hit] = style.top_line
        keyboard = self.keyboard.copy()
        if style.lit_keys:
            for note in sorted(sounding, key=lambda note: is_black(note.pitch)):
                start, end = geometry.spans[note.pitch]
                colour = self._colour(note.pitch, note.hand)
                if is_black(note.pitch):
                    keyboard[: round(0.63 * keyboard.shape[0]), start:end] = colour
                else:
                    self._light_white_key(keyboard, note.pitch, colour)
        frame = np.concatenate([play, keyboard], axis=0)
        if style.hands:
            self._add_hands(frame, time)
        return np.clip(np.rint(frame), 0, 255).astype(np.uint8)

    def _shaded(self, colour: NDArray[np.float32], columns: int) -> NDArray[np.float32]:
        """`colour` across `columns`, darker to the right by the style's shading."""
        if not self.style.shading or columns <= 1:
            return colour
        fade = 1 - self.style.shading * np.linspace(0, 1, columns, dtype=np.float32)
        return (colour[None, :] * fade[:, None]).astype(np.float32)

    def _add_hands(self, frame: NDArray[np.float32], time: float) -> None:
        """Two hands from below the keyboard, their fingers over the white keys, each moving to
        and fro a little more than its width: the keys where it rests are hidden in most
        frames, though not in all."""
        style, hit = self.style, self.geometry.hit
        rows = style.height - hit
        y, x = np.mgrid[hit : style.height, 0 : style.width].astype(np.float32)
        across = 2.5 * self.white_width
        keyboard = frame[hit:]
        for home, pace in ((0.3, 0.9), (0.66, 0.7)):
            centre = style.width * home + 1.1 * across * np.sin(pace * time + 3 * home)
            distance = np.sqrt(
                ((x - centre) / across) ** 2 + ((y - style.height) / (0.55 * rows)) ** 2
            )
            cover = np.clip((1 - distance) * 6, 0, 1)[..., None]
            keyboard[...] = keyboard * (1 - cover) + np.array(SKIN, np.float32) * cover

    def _light_white_key(
        self, keyboard: NDArray[np.float32], pitch: int, colour: NDArray[np.float32]
    ) -> None:
        start, end = self.geometry.spans[pitch]
        black_rows = round(0.63 * keyboard.shape[0])
        keyboard[black_rows:, start + 1 : end] = colour
        # Above the black keys' ends, only the part between them.
        upper = keyboard[:black_rows, start + 1 : end]
        white = np.all(upper > 200, axis=-1)
        upper[white] = colour

    def _add_glow(self, play: NDArray[np.float32], x: int, hit: int, phase: int) -> None:
        sprite = self.glow * (0.75 + 0.25 * np.sin(phase * 1.7))
        radius = sprite.shape[0] // 2
        top, left = hit - radius, x - radius
        rows = slice(max(0, top), min(hit, top + sprite.shape[0]))
        columns = slice(max(0, left), min(play.shape[1], left + sprite.shape[1]))
        alpha = sprite[
            rows.start - top : rows.stop - top, columns.start - left : columns.stop - left, None
        ]
        region = play[rows, columns]
        play[rows, columns] = region + (255 - region) * alpha


class SyntheticVideo:
    """A rendered video read like a file (a `FrameSource`), without encoding it."""

    def __init__(self, renderer: Renderer) -> None:
        self.renderer = renderer

    @property
    def info(self) -> VideoInfo:
        return self.renderer.info

    def samples(self, count: int, progress: Callable[[float], None] | None = None) -> list[Image]:
        frames = self.info.frame_count
        drawn: list[Image] = []
        for index in range(count):
            drawn.append(self.renderer.frame(round((index + 0.5) * frames / count)))
            if progress is not None:
                progress(len(drawn) / count)
        return drawn

    def bands(self, top: int, bottom: int, width: int, batch: int) -> Iterator[Image]:
        frames: list[Image] = []
        for index in range(self.info.frame_count):
            frames.append(scale_width(self.renderer.frame(index)[top:bottom], width))
            if len(frames) == batch:
                yield np.stack(frames)
                frames = []
        if frames:
            yield np.stack(frames)


def encode(renderer: Renderer, path: Path, bitrate: str = "6M") -> None:
    """Writes the video as H.264 (OpenH264) in an MP4 file, like a downloaded video."""
    style = renderer.style
    command = [
        str(find_tool("ffmpeg")),
        "-v",
        "error",
        "-y",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-s",
        f"{style.width}x{style.height}",
        "-r",
        f"{style.fps}",
        "-i",
        "pipe:0",
        "-c:v",
        "libopenh264",
        "-b:v",
        bitrate,
        "-pix_fmt",
        "yuv420p",
        str(path),
    ]
    process = subprocess.Popen(command, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    assert process.stdin is not None
    for index in range(renderer.info.frame_count):
        process.stdin.write(renderer.frame(index).tobytes())
    _, error = process.communicate()
    if process.returncode != 0:
        raise MediaError(f"ffmpeg could not encode {path}: {error.decode(errors='replace')}")


def random_piece(
    seed: int, seconds: float, lowest: int = 21, highest: int = 108
) -> list[SynthNote]:
    """A piece for two hands with what makes transcription hard: chords, clusters of
    neighbouring keys, repeated notes with and without gaps, fast runs, staccato and long
    notes, and the keyboard's ends."""
    rng = np.random.default_rng(seed)
    beat = 60 / rng.uniform(70, 150)
    notes: list[SynthNote] = []

    def clamp(pitch: int) -> int:
        return int(min(highest, max(lowest, pitch)))

    def add(pitch: int, onset: float, length: float, hand: HandName, legato: bool = False) -> None:
        share = 1.0 if legato else float(rng.choice([0.9, 0.75, 0.45]))
        notes.append(SynthNote(clamp(pitch), onset, onset + max(0.05, length * share), hand))

    # Right hand: melody, chords, repeated notes, runs and clusters.
    time = 0.6
    while time < seconds - 0.5:
        kind = rng.choice(
            ["melody", "chord", "repeat", "run", "cluster", "rest"],
            p=[0.4, 0.2, 0.1, 0.12, 0.08, 0.1],
        )
        centre = int(rng.integers(60, 86))
        if kind == "melody":
            for _ in range(int(rng.integers(3, 8))):
                length = beat * float(rng.choice([0.5, 1, 1, 1.5, 2]))
                add(centre + int(rng.integers(-5, 6)), time, length, "R")
                time += length
        elif kind == "chord":
            length = beat * float(rng.choice([1, 2, 3]))
            for interval in rng.choice(
                [0, 3, 4, 7, 9, 12], size=int(rng.integers(2, 5)), replace=False
            ):
                add(centre + int(interval), time, length, "R")
            time += length
        elif kind == "repeat":
            length = beat * float(rng.choice([0.25, 0.5]))
            legato = bool(rng.random() < 0.5)
            for _ in range(int(rng.integers(3, 7))):
                add(centre, time, length, "R", legato=legato)
                time += length
        elif kind == "run":
            step = int(rng.choice([-1, 1]))
            for index in range(int(rng.integers(6, 14))):
                add(centre + step * index, time, beat / 4, "R", legato=True)
                time += beat / 4
        elif kind == "cluster":
            length = beat * float(rng.choice([1, 2]))
            for semitone in range(int(rng.integers(2, 5))):
                add(centre + semitone, time, length, "R")
            time += length
        else:
            time += beat * float(rng.choice([0.5, 1]))

    # Left hand: bass and chords, sometimes stride, sometimes held.
    time = 0.6
    while time < seconds - 0.5:
        kind = rng.choice(["stride", "arpeggio", "held", "low"], p=[0.35, 0.3, 0.25, 0.1])
        root = int(rng.integers(36, 52))
        if kind == "stride":
            for _ in range(2):
                add(root - 12, time, beat, "L")
                for interval in (12, 16, 19):
                    add(root + interval, time + beat, beat, "L")
                time += 2 * beat
        elif kind == "arpeggio":
            for interval in (0, 7, 12, 16, 12, 7):
                add(root + interval, time, beat / 2, "L", legato=True)
                time += beat / 2
        elif kind == "held":
            length = beat * float(rng.choice([2, 4]))
            for interval in (0, 7, 16):
                add(root + interval, time, length, "L", legato=True)
            time += length
        else:
            add(lowest + int(rng.integers(0, 4)), time, beat * 2, "L")
            time += beat * 2

    return _playable(notes, seconds)


def _playable(notes: list[SynthNote], seconds: float) -> list[SynthNote]:
    """Without two notes on one key at once (a key shows one note): a note cuts the one before
    it short, or is dropped when it would leave that one too short."""
    kept: dict[int, list[SynthNote]] = {}
    for note in sorted(notes, key=lambda note: (note.onset, note.pitch)):
        if note.offset > seconds:
            continue
        same = kept.setdefault(note.pitch, [])
        if same and same[-1].offset > note.onset:
            previous = same[-1]
            if note.onset - previous.onset < 0.05 or note.onset <= previous.onset:
                continue
            same[-1] = SynthNote(previous.pitch, previous.onset, note.onset, previous.hand)
        same.append(note)
    return sorted(
        (note for same in kept.values() for note in same), key=lambda note: (note.onset, note.pitch)
    )
