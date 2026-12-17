"""Run using the optional tools environment. All inputs are disposable fixtures."""
from pathlib import Path
import tempfile, subprocess, json, sys, shutil, zipfile
from PIL import Image, ImageDraw, ImageFont
from pypdf import PdfReader
import py7zr

source = (Path(__file__).resolve().parents[1] / "src-tauri/src/relay_tools.py").read_text(encoding='utf-8-sig')
models = Path(sys.prefix).parent / 'models'
with tempfile.TemporaryDirectory() as folder:
    root = Path(folder)
    def run(op, files, fail=False, **opts):
        out=Path(tempfile.mkdtemp(dir=root))
        request = {"op":op,"options":opts,"files":list(map(str,files)), "out":str(out),
                   "models":str(models),"ffmpeg":shutil.which("ffmpeg"),"whisper":str(Path(sys.prefix)/"whisper"/"whisper-cli.exe")}
        proc = subprocess.run([sys.executable,"-I","-X","utf8","-c",
                               "import sys,json; source=sys.stdin.readline(); exec(compile(json.loads(source),'relay_tools.py','exec'))"],
                              input=json.dumps(source)+"\n"+json.dumps(request),capture_output=True,text=True,encoding="utf-8",cwd=out,timeout=120)
        result=json.loads(proc.stdout)
        assert ("error" in result)==fail, (op,result,proc.stderr[:200])
        print(op, "rejected" if fail else "ok",flush=True)
        return [Path(p) for p in result.get("files",[])],result.get("notes","")

    txt=root/"draft.txt"
    txt.write_text("The launch includes a private preview and a short guide. Test mail user@example.org", encoding="utf-8")
    assert "Email" in run("private",[txt])[1]
    for op in ["summary","name","find","hash","duplicates"]:
        assert run(op,[txt],text="launch")[1]
    password = "dummy-test-passphrase"
    for op in ["zip","lock"]:
        archive=run(op,[txt],password=password)[0][0]
        if op=="lock":
            run("unpack",[archive],fail=True,password="wrong")
        assert run("unpack",[archive],password=password)[0][0].read_bytes()==txt.read_bytes()
    archive=root/"bad.zip"
    with zipfile.ZipFile(archive,"w") as z:
        z.writestr("../escape.txt","x")
    run("unpack",[archive],fail=True)
    assert not (root/"escape.txt").exists()
    archive=root/"data.7z"
    with py7zr.SevenZipFile(archive,"w") as z:
        z.write(txt,arcname="draft.txt")
    assert run("unpack",[archive])[0][0].read_bytes()==txt.read_bytes()
    pic=root/"example.png"
    image=Image.new("RGB",(640,250),"white")
    ImageDraw.Draw(image).text((38,65),"RELAY STUDIO",font=ImageFont.truetype("arial.ttf",70),fill="black")
    image.save(pic)
    original=pic.read_bytes()
    assert "RELAY" in run("ocr",[pic])[1].upper()
    if (models / "u2netp.onnx").exists():
        assert Image.open(run("cutout",[pic])[0][0]).mode=="RGBA"
    for op in ["label","image","strip","compare","similar"]:
        run(op,[pic,pic],text="Proof")
    pdf=run("imagepdf",[pic])[0][0]
    both=run("merge",[pdf,pdf])[0][0]
    assert len(PdfReader(both).pages)==2
    assert len(run("split",[both])[0])==2
    assert len(PdfReader(run("pages",[both],text="2")[0][0]).pages)==1
    if (models / "clip-vision.onnx").exists():
        assert "example.png" in run("vision",[pic],text="text on a white background")[1]
        assert "example.png" in run("classify",[pic])[1]
        other=root/"other.txt"
        other.write_text("Rain falls across the fields and the river rises in winter.")
        assert run("semantic",[other,txt],text="confidential product preview")[1].startswith("draft.txt")
    assert original==pic.read_bytes()
    if shutil.which("ffmpeg"):
        mp4=root/"clip.mp4"
        subprocess.run(["ffmpeg","-loglevel","error","-f","lavfi","-i","color=blue:s=320x240:d=2","-f","lavfi","-i","sine=frequency=440:duration=2","-c:v","libx264","-c:a","aac",str(mp4)],check=True)
        for op in ["sound","video","cleanvideo"]:
            assert run(op,[mp4],start=.2,duration=1,crop="portrait")[0][0].stat().st_size>0
        if (models/"ggml-base.bin").exists() and (Path(sys.prefix)/"whisper"/"whisper-cli.exe").exists():
            assert run("transcribe",[mp4])[0][0].exists()
    for op in ["tar","gzip"]:
        packed=run(op,[txt])[0][0]
        assert run("unpack",[packed])[0][0].read_bytes()==txt.read_bytes()
    assert run("encoding",[txt],encoding="utf-16")[0][0].read_text(encoding="utf-16")==txt.read_text()
    import tarfile
    archive=root/"link.tar"
    with tarfile.open(archive,"w") as arch:
        entry=tarfile.TarInfo("bad")
        entry.type=tarfile.SYMTYPE
        entry.linkname="../escape.txt"
        arch.addfile(entry)
    run("unpack",[archive],fail=True)
    for fmt in ["bmp","gif","tiff","ico","jpg","png","webp"]:
        out=run("image",[pic],format=fmt,rotation=90,flip="horizontal",width=128)[0][0]
        with Image.open(out) as im:
            assert max(im.size)<=128
    if shutil.which("ffmpeg"):
        for fmt in ["wav","flac","aac","m4a","ogg","opus"]:
            assert run("sound",[mp4],audio=fmt)[0][0].stat().st_size>0
        for fmt in ["gif","avi","mov","mkv","webm"]:
            assert run("video",[mp4],video=fmt,width=160,duration=.5)[0][0].stat().st_size>0
print("All local tool checks passed.")
