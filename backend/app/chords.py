"""Chord detection: beat-synced chroma + major/minor template matching,
plus Krumhansl-Schmuckler key estimation. Pure-audio, no network.
"""
import numpy as np
import librosa
import scipy.ndimage

NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]

# Krumhansl-Kessler key profiles
MAJOR_PROFILE = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
MINOR_PROFILE = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])


def _chord_templates():
    """24 binary triad templates (12 maj + 12 min), L2-normalised."""
    maj = np.array([1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0], dtype=float)
    minor = np.array([1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0], dtype=float)
    labels, templates = [], []
    for root in range(12):
        labels.append(NOTE_NAMES[root])
        templates.append(np.roll(maj, root))
    for root in range(12):
        labels.append(NOTE_NAMES[root] + "m")
        templates.append(np.roll(minor, root))
    T = np.array(templates)
    T /= np.linalg.norm(T, axis=1, keepdims=True)
    return labels, T


CHORD_LABELS, CHORD_TEMPLATES = _chord_templates()


def detect_key(chroma_mean: np.ndarray) -> str:
    best, best_score = "C major", -np.inf
    for root in range(12):
        for profile, mode in ((MAJOR_PROFILE, "major"), (MINOR_PROFILE, "minor")):
            score = np.corrcoef(np.roll(profile, root), chroma_mean)[0, 1]
            if score > best_score:
                best_score = score
                best = f"{NOTE_NAMES[root]} {mode}"
    return best


def detect_chords(audio_path: str) -> dict:
    y, sr = librosa.load(audio_path, sr=22050, mono=True)

    # Harmonic component only — percussion smears the chroma.
    y_harm = librosa.effects.harmonic(y, margin=4)
    chroma = librosa.feature.chroma_cqt(y=y_harm, sr=sr)
    # Temporal smoothing knocks out transients.
    chroma = scipy.ndimage.median_filter(chroma, size=(1, 9))

    key = detect_key(chroma.mean(axis=1))

    # Beat-synchronous aggregation.
    tempo, beats = librosa.beat.beat_track(y=y, sr=sr)
    if len(beats) < 4:  # fallback: fixed 0.5s grid
        hop_frames = int(0.5 * sr / 512)
        beats = np.arange(0, chroma.shape[1], max(hop_frames, 1))
    duration = float(len(y) / sr)
    beat_times = librosa.frames_to_time(beats, sr=sr)
    # sync() splits at the given frames → len(beats)+1 segments; segment i spans
    # seg_times[i] .. seg_times[i+1].
    chroma_sync = librosa.util.sync(chroma, beats, aggregate=np.median)
    seg_times = np.concatenate([[0.0], beat_times, [duration]])

    # Score every beat against the 24 templates.
    norms = np.linalg.norm(chroma_sync, axis=0, keepdims=True)
    norms[norms == 0] = 1
    scores = CHORD_TEMPLATES @ (chroma_sync / norms)
    best_idx = scores.argmax(axis=0)
    best_score = scores.max(axis=0)

    # Low correlation or low energy → no-chord.
    energy = chroma_sync.sum(axis=0)
    energy_thresh = 0.1 * np.median(energy[energy > 0]) if (energy > 0).any() else 0
    labels = [
        "N" if (best_score[i] < 0.5 or energy[i] <= energy_thresh) else CHORD_LABELS[best_idx[i]]
        for i in range(len(best_idx))
    ]

    # Smooth single-beat blips: if a beat differs from identical neighbours, absorb it.
    for i in range(1, len(labels) - 1):
        if labels[i - 1] == labels[i + 1] != labels[i]:
            labels[i] = labels[i - 1]

    # Merge consecutive identical labels into [start, end) segments.
    segments = []
    seg_start, seg_label = 0.0, labels[0] if labels else "N"
    for i in range(1, len(labels)):
        if labels[i] != seg_label:
            segments.append({"start": round(seg_start, 3),
                             "end": round(float(seg_times[i]), 3),
                             "chord": seg_label})
            seg_start, seg_label = float(seg_times[i]), labels[i]
    segments.append({"start": round(seg_start, 3), "end": round(duration, 3), "chord": seg_label})
    # Drop zero-length and leading/trailing "N" noise segments shorter than a beat.
    segments = [s for s in segments if s["end"] - s["start"] > 0.05]

    bpm = float(np.atleast_1d(tempo)[0]) if tempo is not None else None
    return {"key": key, "bpm": round(bpm, 1) if bpm else None, "chords": segments}
