"""Run with the existing captions virtualenv after installing ai-edge-litert==2.4.0."""

import hashlib
from pathlib import Path
import sys
from urllib.request import urlopen

from recognize import YAMNET_SHA256

URL = "https://storage.googleapis.com/mediapipe-models/audio_classifier/yamnet/float32/1/yamnet.tflite"
MAX_BYTES = 5 * 1024 * 1024


def install(runtime_root):
    from ai_edge_litert.interpreter import Interpreter

    target = runtime_root / "speech-models" / "reference-audio" / "yamnet.tflite"
    if target.exists():
        model = target.read_bytes()
    else:
        with urlopen(URL, timeout=45) as response:
            model = response.read(MAX_BYTES + 1)
    if len(model) > MAX_BYTES or hashlib.sha256(model).hexdigest() != YAMNET_SHA256:
        raise ValueError("Unexpected YAMNet model. Existing runtime files were preserved.")
    Interpreter(model_content=model, num_threads=2).allocate_tensors()
    if not target.exists():
        target.parent.mkdir(parents=True, exist_ok=True)
        with target.open("xb") as output:
            output.write(model)
    return target


if __name__ == "__main__":
    if len(sys.argv) != 2 or not Path(sys.argv[1]).is_dir():
        raise SystemExit("Pass the existing Commerce runtime directory.")
    print(install(Path(sys.argv[1]).resolve()))
