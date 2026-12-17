"""Exercise the actual isolated worker on generated 1080p PNGs."""
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter
import json
import subprocess
import sys
from PIL import Image, ImageDraw

source = (Path(__file__).resolve().parents[1] / "src-tauri/src/relay_tools.py").read_text(encoding="utf-8-sig")
with TemporaryDirectory(prefix="relay-benchmark-") as directory:
    root = Path(directory)
    assert root.resolve().parent == root.parent.resolve()
    out = root / "results"
    out.mkdir()
    files = []
    for i in range(12):
        image = Image.new("RGB", (1920, 1080), (37, i * 10, 180))
        ImageDraw.Draw(image).ellipse((100, 100, 820, 820), fill="white")
        path = root / f"input-{i}.png"
        image.save(path)
        files.append(str(path))
    payload = dict(models=str(root), files=files, out=str(out), op="image", options=dict(format="jpg", quality=86))
    start = perf_counter()
    result = subprocess.run(
        [sys.executable, "-I", "-X", "utf8", "-c",
         "import sys,json; source=sys.stdin.readline(); exec(compile(json.loads(source),'relay_tools.py','exec'))"],
        input=json.dumps(source) + "\n" + json.dumps(payload), capture_output=True,
        text=True, encoding="utf-8", cwd=out, timeout=120, check=True,
    )
    elapsed = perf_counter() - start
    outputs = json.loads(result.stdout)
    assert len(outputs.get("files", [])) == len(files), outputs
    for name in outputs["files"]:
        with Image.open(name) as converted:
            assert converted.format == "JPEG"
            converted.verify()
    print(f"{len(files)} PNG to JPEG in {elapsed:.2f} s including process startup, {len(files)/elapsed:.1f} images/s")
