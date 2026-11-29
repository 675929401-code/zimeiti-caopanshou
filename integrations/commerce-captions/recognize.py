from pathlib import Path
import hashlib
import json
import sys
import wave
import numpy as np

RATE = 16000
YAMNET_SHA256 = "4d8b4a53282dc83ef04e3e7dbc4fbc98082e34e44ed798e16c3a0cdd4c584faf"
MUSIC_CLASS = 132  # AudioSet /m/04rlf, Music


def timed_phrases(segment):
    """Keep word-driven timing inside the recognizer's original segment."""
    group = []
    rows = []

    def finish():
        if not group:
            return
        text = "".join(word.word for word in group).strip()
        start = round(max(segment.start, group[0].start), 3)
        end = round(min(segment.end, group[-1].end), 3)
        if text and end > start:
            rows.append(dict(start=start, end=end, text=text))
        group.clear()

    for word in segment.words or []:
        if not word.word.strip() or word.end <= word.start:
            continue
        if group and (word.start - group[-1].end >= .28 or len("".join(item.word for item in group)) >= 18):
            finish()
        group.append(word)
        if word.word.rstrip().endswith((",", "，", ".", "。", "?", "？", "!", "！")):
            finish()
    finish()
    return rows


def transcribe(audio, model_path, language, fine_timing=False):
    from faster_whisper import WhisperModel

    model = WhisperModel(
        model_path, device="cpu", compute_type="int8", cpu_threads=3,
        num_workers=1, local_files_only=True,
    )
    parts, info = model.transcribe(
        audio, language=None if language == "auto" else language,
        beam_size=3, vad_filter=True, word_timestamps=fine_timing,
        condition_on_previous_text=False,
    )
    rows = []
    for part in parts:
        if not part.text.strip() or part.end <= part.start:
            continue
        phrases = timed_phrases(part) if fine_timing else []
        rows.extend(phrases or [dict(start=round(part.start, 3), end=round(part.end, 3), text=part.text.strip())])
    return dict(language=info.language, rows=rows)


def suggest_music(audio, model_path):
    from ai_edge_litert.interpreter import Interpreter

    model = Path(model_path).read_bytes()
    if hashlib.sha256(model).hexdigest() != YAMNET_SHA256:
        raise ValueError("unexpected music model")
    detector = Interpreter(model_content=model, num_threads=2)
    detector.allocate_tensors()
    input_tensor = detector.get_input_details()[0]
    output_tensor = detector.get_output_details()[0]
    window = int(input_tensor["shape"][0])
    hop = window // 2
    groups = []
    streak = []

    def finish():
        if len(streak) >= 2 or (len(audio) < 2 * hop and streak and streak[0][2] >= 0.85):
            start, end = round(streak[0][0], 3), round(streak[-1][1], 3)
            if groups and start <= groups[-1]["end"] + 0.001:
                groups[-1]["end"] = end
            else:
                groups.append(dict(start=start, end=end))
        streak.clear()

    for start in range(0, len(audio), hop):
        end = min(len(audio), start + window)
        if end - start < min(hop, len(audio)):
            break
        sample = np.zeros(window, dtype=np.float32)
        sample[:end - start] = audio[start:end]
        detector.set_tensor(input_tensor["index"], sample)
        detector.invoke()
        score = float(detector.get_tensor(output_tensor["index"])[0, MUSIC_CLASS])
        if score >= 0.60:
            streak.append((start / RATE, end / RATE, score))
        else:
            finish()
    finish()
    return {"status": "suggested" if groups else "uncertain", "ranges": groups}


def main():
    language = sys.argv[2]
    reference_model = sys.argv[3] if len(sys.argv) > 3 else None
    if language not in ("auto", "zh", "en", "th", "vi"):
        raise ValueError("language")
    with wave.open("audio.wav") as wav:
        limit = 60.3 if reference_model else 300
        if not 0 < wav.getnframes() / wav.getframerate() <= limit:
            raise ValueError("duration")
        if (wav.getnchannels(), wav.getsampwidth(), wav.getframerate()) != (1, 2, RATE):
            raise ValueError("audio format")
        audio = np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2").astype(np.float32) / 32768.0
    if reference_model:
        try:
            transcript = transcribe(audio, sys.argv[1], language, fine_timing=True)
            speech = {**transcript, "status": "suggested" if transcript["rows"] else "uncertain"}
        except Exception as error:
            print(f"speech inference unavailable: {type(error).__name__}", file=sys.stderr)
            speech = {"status": "unavailable", "rows": []}
        try:
            music = suggest_music(audio, reference_model)
        except Exception as error:
            print(f"music inference unavailable: {type(error).__name__}", file=sys.stderr)
            music = {"status": "unavailable", "ranges": []}
        report = {"speech": speech, "music": music}
    else:
        report = transcribe(audio, sys.argv[1], language)
    Path("segments.json").write_text(json.dumps(report, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main()
