"""Rhythm + structure analysis: beat grid, downbeats (4/4 assumed) and song
sections (intro / verse / chorus …) for looping and the beat-synced click.
Pure-audio, no network.
"""
import string

import numpy as np
import librosa
import scipy.ndimage

SR = 22050
HOP = 512


def _downbeat_phase(y: np.ndarray, beats: np.ndarray) -> int:
    """Pick which of every 4 beats is the "1". Kicks and bass notes land on
    downbeats far more than on other beats, so score each phase by low-band
    onset strength (plus a little harmonic-change novelty)."""
    if len(beats) < 8:
        return 0
    low = librosa.onset.onset_strength(
        y=y, sr=SR, hop_length=HOP, fmax=200, n_mels=32)
    chroma = librosa.feature.chroma_cqt(y=y, sr=SR, hop_length=HOP)
    change = np.r_[0, np.linalg.norm(np.diff(chroma, axis=1), axis=0)]
    low = low / (low.max() or 1)
    change = change / (change.max() or 1)
    score = low + 0.5 * change
    b = np.clip(beats, 0, len(score) - 1)
    return int(np.argmax([score[b[p::4]].mean() for p in range(4)]))


def _segment_bounds(feat: np.ndarray, n_beats: int, duration: float) -> list[int]:
    """Beat indices where sections start (always includes 0)."""
    k = int(np.clip(round(duration / 22), 3, 12))
    k = min(k, max(1, n_beats // 8))
    if k < 2:
        return [0]
    bounds = librosa.segment.agglomerative(feat, k)
    return sorted(set(int(b) for b in bounds) | {0})


def _snap(idx: int, downbeat_idx: np.ndarray) -> int:
    if len(downbeat_idx) == 0:
        return idx
    return int(downbeat_idx[np.argmin(np.abs(downbeat_idx - idx))])


def analyze(audio_path: str) -> dict:
    y, _ = librosa.load(audio_path, sr=SR, mono=True)
    duration = float(len(y) / SR)

    tempo, beats = librosa.beat.beat_track(y=y, sr=SR, hop_length=HOP)
    beats = np.asarray(beats, dtype=int)
    bpm = float(np.atleast_1d(tempo)[0]) if tempo is not None else 0.0
    if len(beats) < 8:
        return {"bpm": round(bpm, 1) or None, "beats": [], "downbeats": [],
                "sections": [{"start": 0.0, "end": round(duration, 3),
                              "label": "Song", "group": "A"}]}

    beat_times = librosa.frames_to_time(beats, sr=SR, hop_length=HOP)
    phase = _downbeat_phase(y, beats)
    downbeat_idx = np.arange(phase, len(beats), 4)

    # ---- sections: beat-synced timbre + harmony + loudness ------------------
    y_harm = librosa.effects.harmonic(y, margin=3)
    chroma = librosa.feature.chroma_cqt(y=y_harm, sr=SR, hop_length=HOP)
    mfcc = librosa.feature.mfcc(y=y, sr=SR, hop_length=HOP, n_mfcc=13)
    rms = librosa.feature.rms(y=y, hop_length=HOP)
    n = min(chroma.shape[1], mfcc.shape[1], rms.shape[1])
    chroma, mfcc, rms = chroma[:, :n], mfcc[:, :n], rms[:, :n]
    b = beats[beats < n]
    sync = lambda f: librosa.util.sync(f, b, aggregate=np.median)[:, 1:]  # drop pre-beat
    c_s, m_s, r_s = sync(chroma), sync(mfcc), sync(rms)
    # Normalise each block so neither dominates the clustering.
    m_n = (m_s - m_s.mean(axis=1, keepdims=True)) / (m_s.std(axis=1, keepdims=True) + 1e-6)
    c_n = c_s / (np.linalg.norm(c_s, axis=0, keepdims=True) + 1e-6)
    feat = np.vstack([m_n[1:] * 0.6, c_n * 2.0])
    feat = scipy.ndimage.median_filter(feat, size=(1, 8))

    nb = feat.shape[1]
    raw = _segment_bounds(feat, nb, duration)
    starts = sorted(set(_snap(i, downbeat_idx) for i in raw) | {0})
    # Merge sections shorter than 2 bars into their predecessor.
    merged = [starts[0]]
    for s in starts[1:]:
        if s - merged[-1] >= 8:
            merged.append(s)
    starts = merged
    ends = starts[1:] + [nb]

    # ---- group similar sections (A, B, A, C …) -----------------------------
    seg_feat, seg_energy = [], []
    for s, e in zip(starts, ends):
        v = np.r_[c_n[:, s:e].mean(axis=1) * 2.0, m_n[1:, s:e].mean(axis=1) * 0.6]
        seg_feat.append(v / (np.linalg.norm(v) + 1e-6))
        seg_energy.append(float(r_s[0, s:e].mean()) if e > s else 0.0)
    groups: list[int] = []
    reps: list[np.ndarray] = []
    for v in seg_feat:
        sims = [float(v @ r) for r in reps]
        if sims and max(sims) > 0.9:
            groups.append(int(np.argmax(sims)))
        else:
            reps.append(v)
            groups.append(len(reps) - 1)

    letters = string.ascii_uppercase
    count = {g: groups.count(g) for g in set(groups)}
    energy_by_group = {g: np.mean([seg_energy[i] for i in range(len(groups)) if groups[i] == g])
                       for g in set(groups)}
    repeated = [g for g in count if count[g] > 1]
    chorus = max(repeated, key=lambda g: energy_by_group[g]) if repeated else None
    verse = None
    others = [g for g in repeated if g != chorus]
    if others:
        verse = max(others, key=lambda g: count[g])
    median_e = float(np.median(seg_energy)) if seg_energy else 0.0
    n_single = sum(1 for g in count if count[g] == 1)

    def t_at(beat_i: int) -> float:
        return 0.0 if beat_i <= 0 else float(beat_times[min(beat_i, len(beat_times) - 1)])

    sections = []
    for i, (s, e, g) in enumerate(zip(starts, ends, groups)):
        start = t_at(s)
        end = duration if i == len(starts) - 1 else t_at(e)
        if g == chorus:
            label = "Chorus"
        elif g == verse:
            label = "Verse"
        elif i == 0 and count[g] == 1 and seg_energy[i] < median_e:
            label = "Intro"
        elif i == len(starts) - 1 and count[g] == 1 and seg_energy[i] < median_e:
            label = "Outro"
        elif count[g] == 1 and n_single == 1 and 0 < i < len(starts) - 1:
            label = "Bridge"
        else:
            label = f"Part {letters[g % 26]}"
        sections.append({"start": round(start, 3), "end": round(end, 3),
                         "label": label, "group": letters[g % 26]})

    # Number repeats: Verse 1, Verse 2 …
    totals: dict[str, int] = {}
    for s in sections:
        totals[s["label"]] = totals.get(s["label"], 0) + 1
    seen: dict[str, int] = {}
    for s in sections:
        if totals[s["label"]] > 1:
            seen[s["label"]] = seen.get(s["label"], 0) + 1
            s["label"] = f"{s['label']} {seen[s['label']]}"

    return {
        "bpm": round(bpm, 1),
        "beats": [round(float(t), 3) for t in beat_times],
        "downbeats": [round(float(beat_times[i]), 3) for i in downbeat_idx],
        "sections": sections,
    }


def stems_to_wav(track_dir, stems: list[str], out_path) -> None:
    """Sum the stems back into one mono wav (the source wav isn't kept)."""
    import subprocess
    from .paths import FFMPEG_EXE

    args = [FFMPEG_EXE, "-y", "-loglevel", "error"]
    for s in stems:
        args += ["-i", str(track_dir / "stems" / f"{s}.m4a")]
    inputs = "".join(f"[{i}:a]" for i in range(len(stems)))
    args += ["-filter_complex", f"{inputs}amix=inputs={len(stems)}:normalize=0,aformat=channel_layouts=mono[m]",
             "-map", "[m]", "-ar", str(SR), str(out_path)]
    subprocess.run(args, check=True, capture_output=True)
