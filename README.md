# StemStage 🎛️

Paste a **YouTube / Spotify / Apple Music** link → get a practice-room stem console:

![StemStage player — per-stem knobs, section & chord strips, waveform lanes](docs/screenshot.jpg)

- **Stem mixer** — per-instrument volume faders with mute/solo (vocals, drums, bass, guitar, piano, other)
- **Synced lyrics** — Apple-Music-style auto-scrolling lyrics that follow playback (click a line to seek)
- **Chords** — auto-detected from the audio, shown on a scrolling ribbon + big "now playing" chord
- **Transpose** — shift the whole song ±6 semitones; chord names and key re-spell to match
- **Speed** — 50–150% without changing pitch (combines with transpose)
- **Song map + looping** — auto-detected sections (intro / verse / chorus …); drag to loop any
  range, set A/B points, or click a section with Loop on to loop it
- **Click track + count-in** — a metronome that follows the song's detected beat grid, with
  accented downbeats, and an optional one-bar count-in
- **Upload your own files** — drop any MP3/WAV/FLAC/M4A/video instead of pasting a link
- **AI lyrics** — Whisper transcribes the isolated vocal stem when LRCLIB has nothing (or the
  match is wrong); timed and click-to-seek like synced lyrics
- **Downloads** — your mix (faders + transpose + speed baked in, Rubber Band quality) or every
  stem in a zip

Shortcuts: `Space` play/pause · `L` loop · `M` click · `[` / `]` loop start/end ·
`,` / `.` slower/faster · `←` / `→` ±5 s

Spotify / Apple Music links are resolved to metadata (no DRM ripping) and the matching audio is
fetched from YouTube. Everything is cached in `backend/library/` — reopening a song is instant.

## Desktop app (recommended)

Double-click **StemStage** on the desktop. It opens in its own window (Electron — same
tech as WhatsApp/Discord desktop), starts the Python engine in the background with no
console windows, and shuts it down when you close the window. Everything runs locally.

- Shortcut target: `desktop\node_modules\electron\dist\electron.exe "<repo>\desktop"`,
  icon `desktop\icon.ico`.
- After changing anything in `frontend/`, rebuild the app's UI once:
  `cd frontend && npm run build:desktop` (writes `frontend/out/`, which the app serves).

## Setup (first time)

**Prerequisites:** Python 3.12, Node.js 20+, and **FFmpeg** on your `PATH`
(`ffmpeg -version` should work). An NVIDIA GPU is strongly recommended for fast
stem separation; CPU works but is several minutes per song.

```bash
# 1. clone
git clone https://github.com/amrutanshudash08/stemstage.git
cd stemstage

# 2. backend
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate    macOS/Linux: source .venv/bin/activate

# install torch FIRST, matched to your machine:
#   NVIDIA GPU (CUDA 12.6):
pip install torch torchaudio torchcodec --index-url https://download.pytorch.org/whl/cu126
#   CPU-only:
#   pip install torch torchaudio torchcodec
pip install -r requirements.txt
cd ..

# 3. frontend
cd frontend
npm install
cd ..
```

> The repo ships source only — the Python venv, downloaded model weights, the
> `backend/library/` cache and heavy binaries in `backend/bin/` are **not**
> included (see `.gitignore`); they're created/downloaded on first run.

## Run it (dev servers)

Two servers:

```powershell
# backend (FastAPI, port 8000)
cd backend
.venv\Scripts\python.exe -m uvicorn app.main:app --port 8000

# frontend (Next.js, port 3000)
cd frontend
npm run dev
```

Then open http://localhost:3000.

### Optional: passcode gate + public tunnel

To put a passcode in front of the app, set `STEMSTAGE_PASSCODE` before starting the
backend (unset = open). To expose your local GPU backend to a deployed frontend, copy
`start-live-server.example.bat` to `start-live-server.bat`, set your passcode, drop
`cloudflared.exe` (or ngrok) into `backend/bin/`, and point the frontend at the printed
URL via `NEXT_PUBLIC_API_BASE` (see `frontend/.env.example`).

## Performance note (ASUS + G-Helper)

Stem separation (Demucs) uses your **NVIDIA GPU** when available — a song takes well under a
minute. If G-Helper is in **Eco mode** the dGPU is hidden and separation falls back to CPU
(several minutes per song). Flip to Standard/Optimized mode before splitting for best speed.

## Stack

- **backend/** — Python 3.12 (`uv` venv): FastAPI, yt-dlp, Demucs (`htdemucs_6s` / `htdemucs`),
  librosa chord / key / beat / section analysis, LRCLIB lyrics, faster-whisper AI lyrics. Needs FFmpeg on `PATH`.
- **frontend/** — Next.js 16 + Tailwind 4 + Tone.js (per-stem players on one transport, master
  PitchShift for transpose, bypassed at 0 semitones).

First separation downloads Demucs model weights (~1 GB) into the torch cache; the first AI-lyrics
run downloads the Whisper `small` model (~500 MB). Tracks split before the song-map feature get
analysed automatically the first time you open them (~20–30 s).

## License

Code is released under the [MIT License](LICENSE). The app is a practice tool — it does
not host or distribute any music, and **you are responsible for what you download** and for
complying with the terms of the services you fetch from.
