"""Rivlea local processing worker. All operations produce new files in a private run directory."""
import collections
import hashlib
import itertools
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path


def check(condition, message):
    if not condition:
        raise ValueError(message)


def safe_leaf(name):
    leaf = re.sub(r'[\\/:*?"<>|\x00-\x1f]', "_", name).strip(" .")[:140]
    if re.fullmatch(r"(?i)(con|prn|aux|nul|com\d|lpt\d)(\..*)?", leaf):
        leaf = "_" + leaf
    check(leaf and not leaf.lower().startswith("client_secret"), "Unsafe output filename.")
    return leaf


def summarize(text):
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+|\n+", text) if len(s.strip()) >= 20]
    terms = lambda line: re.findall(r"\b\w{5,}\b", line.lower())
    counts = collections.Counter(terms(text))
    def score(i):
        words = terms(sentences[i])
        return sum(counts[w] for w in set(words)) / max(1, len(words))**0.7
    best = sorted(range(len(sentences)), key=score, reverse=True)[:4]
    return "\n".join(sentences[i] for i in sorted(best))[:2400] or text[:700]


def scan_text(text):
    patterns = {
        "Email addresses": r"[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}",
        "Possible payment or account numbers": r"\b(?:\d[ -]?){13,19}\b",
        "Phone numbers": r"(?<!\w)\+\d{1,3}[ .()-]*(?:\d[ .()-]*){8,13}",
        "Possible passwords or keys": r"(?i)(?:password|api[_ -]?key|client_secret|access_token|authorization)\s*[:=]|BEGIN [\w ]*PRIVATE KEY|gh[pour]_\w{20,}|AIza\w{25,}",
    }
    return ", ".join(f"{k} ({len(items)})" for k, pattern in patterns.items()
                     if (items := re.findall(pattern, text))) or "No pattern matches. Review manually."


def embedding_tools(models, visual=False):
    import numpy as np
    import onnxruntime as ort
    from tokenizers import Tokenizer
    family = "clip" if visual else "minilm"
    config = models / (family+".json")
    check(config.is_file(), "Run scripts/install-tools.ps1 -WithAI to install the search models.")
    tokenizer = Tokenizer.from_file(str(config))
    tokenizer.no_padding()
    tokenizer.enable_truncation(max_length=77 if visual else 256)
    def session(name):
        file = models / (name+".onnx")
        check(file.is_file(), "Missing model. Run scripts/install-tools.ps1 -WithAI.")
        settings = ort.SessionOptions()
        settings.intra_op_num_threads = 3
        return ort.InferenceSession(str(file),sess_options=settings,providers=["CPUExecutionProvider"])
    language=session("clip-text" if visual else "minilm")
    vision=session("clip-vision") if visual else None
    def unit(v):
        return v / max(1e-8,np.linalg.norm(v))
    def words(phrase):
        ids = np.asarray([tokenizer.encode(phrase).ids],dtype=np.int64)
        values = {"input_ids":ids}
        if not visual:
            values.update(attention_mask=np.ones_like(ids),token_type_ids=np.zeros_like(ids))
        vec=language.run(None,values)[0][0]
        return unit(vec if visual else vec.mean(axis=0))
    def picture(path):
        from PIL import Image,ImageOps
        image=ImageOps.exif_transpose(Image.open(path)).convert("RGB")
        im=ImageOps.fit(image,(224,224),method=Image.Resampling.BICUBIC)
        pix=np.asarray(im,dtype=np.float32)/255.
        vals=(pix-[.48145466,.4578275,.40821073])/[.26862954,.26130258,.27577711]
        out=vision.run(None,{"pixel_values":vals.transpose(2,0,1)[None].astype("float32")})[0]
        return unit(out[0])
    return words,picture



def document_preview(path):
    """Extract bounded text locally, without running macros or following links."""
    import zipfile
    import xml.etree.ElementTree as ET
    suffix = path.suffix.lower()
    if suffix == ".pdf":
        from pypdf import PdfReader
        reader = PdfReader(path, strict=False)
        if reader.is_encrypted:
            raise ValueError("Password protected document")
        parts = []
        for page in itertools.islice(reader.pages, 32):
            parts.append((page.extract_text() or "")[:16384])
            if sum(map(len, parts)) >= 65536:
                break
        return "\n".join(parts)[:65536]

    patterns = {".docx":r"word/document\.xml",
                ".pptx":r"ppt/slides/slide\d+\.xml",
                ".xlsx":r"xl/(sharedStrings|worksheets/sheet\d+)\.xml"}
    parts, size = [], 0
    with zipfile.ZipFile(path) as doc:
        for info in doc.infolist():
            if not re.fullmatch(patterns[suffix], info.filename):
                continue
            if size + info.file_size > 8 * 1024 * 1024:
                raise ValueError("Document text too large")
            size += info.file_size
            raw = doc.read(info)
            if b"<!doctype" in raw.lower() or b"\x00" in raw:
                raise ValueError("Unsupported markup")
            root = ET.fromstring(raw)
            parts.extend(node.text for node in root.iter()
                         if node.tag.split("}")[-1] == "t" and node.text)
            if sum(map(len, parts)) >= 65536:
                break
    return " ".join(parts)[:65536]


def search_worker(req):
    import base64
    from functools import lru_cache
    @lru_cache(maxsize=2)
    def model(kind):
        return embedding_tools(Path(req["models"]), kind == "image")

    def encode(v):
        return base64.b64encode(v.astype("<f4").tobytes()).decode("ascii")

    if "query" in req:
        words, _ = model(req["kind"])
        return {"vector":encode(words(req["query"]))}
    rows = []
    for f in req["entries"]:
        path = Path(f["path"])
        result = {}
        text = f.get("excerpt", "")
        if f["document"]:
            try:
                text = document_preview(path).replace("\x00", "")
                result["body"] = text
                if not text.strip():
                    result["skipped"] = True
            except Exception:
                result["skipped"] = True
        kind = f.get("kind")
        if kind:
            words, picture = model(kind)
            try:
                if kind == "image":
                    from PIL import Image
                    with Image.open(path) as im:
                        if im.width * im.height > 32000000:
                            raise ValueError("Large image")
                    result["vector"] = encode(picture(path))
                else:
                    label = path.stem.replace("_", " ").replace("-", " ")
                    result["vector"] = encode(words(label + " " + text[:4096]))
            except Exception:
                result["skipped"] = True
        rows.append(result)
    return {"results":rows}

def process(request):
    if request.get("op") == "index":
        return search_worker(request)
    op = request["op"]
    opts = request["options"]
    files = [Path(p) for p in request["files"]]
    out = Path(request["out"])
    models = Path(request["models"])
    generated, notes = [], []
    text = str(opts.get("text", "")).strip()[:120]
    password = str(opts.get("password", "")).encode("utf8")
    check(files or op in {"capture", "record"}, "Add files to the shelf first.")
    check(all(p.is_file() for p in files), "Select regular files.")
    check(len(files) <= 500, "Choose up to 500 files.")

    def new(name):
        check(len(generated) < 1000, "Process fewer than 1,000 outputs at a time.")
        target = out / safe_leaf(name)
        i = 1
        while target.exists() or target in generated:
            i += 1
            target = out / f"{Path(safe_leaf(name)).stem} ({i}){Path(name).suffix}"
        generated.append(target)
        return target

    def write(name, value):
        new(name).write_text(value, encoding="utf-8")

    def number(k, default, low, high):
        n = float(opts.get(k) or default)
        check(low <= n <= high, f"Check the {k} value.")
        return n

    if op in {"zip", "lock"}:
        import pyzipper
        check(len(set(p.name.casefold() for p in files)) == len(files), "Two files have the same name. Rename one first.")
        with pyzipper.AESZipFile(new((text or "Rivlea archive") + ".zip"), "x", compression=pyzipper.ZIP_DEFLATED) as archive:
            if op == "lock":
                check(len(password) >= 12, "Use at least 12 characters.")
                archive.setpassword(password)
                archive.setencryption(pyzipper.WZ_AES, nbits=256)
            for path in files:
                archive.write(path, path.name)
    elif op in {"tar","gzip"}:
        import gzip
        import shutil
        import tarfile
        if op=="tar":
            check(len(set(p.name.casefold() for p in files))==len(files),"Choose files with different names.")
            with tarfile.open(new((text or "Collection")+".tar"),"x",dereference=True) as archive:
                for path in files:
                    archive.add(path,arcname=path.name,recursive=False)
        else:
            for path in files:
                with path.open("rb") as src, gzip.open(new(path.name+".gz"),"xb") as target:
                    shutil.copyfileobj(src,target,262144)
    elif op=="encoding":
        encodings={"utf-8","utf-8-sig","utf-16","cp1252","cp1256"}
        src=opts.get("sourceEncoding","utf-8-sig")
        dest=opts.get("encoding","utf-8")
        check(src in encodings and dest in encodings,"Unsupported encoding.")
        for path in files:
            check(path.stat().st_size<=16*1024**2,"Choose text files up to 16 MiB.")
            new(path.stem+".txt").write_bytes(path.read_bytes().decode(src).encode(dest))
    elif op == "unpack":
        remaining = 2 * 1024**3
        def unpack(name, chunks):
            nonlocal remaining
            parts = name.replace("\\","/").split("/")
            check(not any(x in {".", "..", ""} or ":" in x for x in parts), "Skipped unsafe archive. Check its paths.")
            with new(parts[-1]).open("xb") as f:
                for block in chunks:
                    remaining -= len(block)
                    check(remaining >= 0, "Extraction exceeds the 2 GB safe limit.")
                    f.write(block)
        for path in files:
            if path.suffix.lower() == ".zip":
                import pyzipper
                with pyzipper.AESZipFile(path) as archive:
                    if password:
                        archive.setpassword(password)
                    for member in archive.infolist():
                        if not member.is_dir():
                            check((member.external_attr >> 16) & 0o170000 != 0o120000,"ZIP contains a symbolic link.")
                            check(member.file_size <= remaining, "Extraction exceeds 2 GB.")
                            with archive.open(member) as f:
                                unpack(member.filename, iter(lambda: f.read(262144), b""))
            elif path.name.lower().endswith((".tar",".tar.gz",".tgz")):
                import tarfile
                with tarfile.open(path,mode="r|*") as archive:
                    for member in archive:
                        if member.isdir():
                            continue
                        check(member.isreg() and not member.issparse() and member.size<=remaining,"Unsupported TAR entry, link or size.")
                        with archive.extractfile(member) as src:
                            unpack(member.name,iter(lambda:src.read(262144),b""))
            elif path.suffix.lower()==".gz":
                import gzip
                with gzip.open(path,"rb") as src:
                    unpack(path.stem,iter(lambda:src.read(262144),b""))
            else:
                check(path.suffix.lower() in {".rar", ".7z"}, "Select ZIP, TAR, GZIP, RAR or 7z files.")
                os.environ["LIBARCHIVE"] = str(Path(os.environ["SystemRoot"]) / "System32" / "archiveint.dll")
                import libarchive
                with libarchive.file_reader(str(path)) as archive:
                    for member in archive:
                        if member.isdir:
                            continue
                        check(member.isfile and not member.issym and not member.islnk, "Archive contains a link or special file.")
                        unpack(member.pathname, member.get_blocks())
        check(generated, "This archive contains no supported files.")
    elif op in {"merge", "split", "pages"}:
        from pypdf import PdfReader, PdfWriter
        writer = PdfWriter()
        for path in files:
            pdf = PdfReader(path)
            check(not pdf.is_encrypted, "Unlock the PDF first.")
            if op == "split":
                check(len(pdf.pages) <= 1000, "Choose a smaller PDF.")
                for i, page in enumerate(pdf.pages, 1):
                    part = PdfWriter()
                    part.add_page(page)
                    part.write(str(new(f"{path.stem} - {i:03d}.pdf")))
            elif op == "pages":
                check(re.fullmatch(r"\d+(-\d+)?(,\s*\d+(-\d+)?)*", text), "Enter pages like 1-3, 5.")
                for interval in text.split(","):
                    bounds = [int(x) for x in interval.split("-")]
                    check(1 <= bounds[0] <= bounds[-1] <= len(pdf.pages), "Page range outside PDF.")
                    for i in range(bounds[0]-1, bounds[-1]):
                        writer.add_page(pdf.pages[i])
            else:
                for page in pdf.pages:
                    writer.add_page(page)
        if op != "split":
            writer.write(str(new("Selected pages.pdf" if op=="pages" else "Merged.pdf")))
    elif op in {"image", "label", "strip", "cutout", "similar", "compare", "capture", "imagepdf"}:
        from PIL import Image, ImageOps, ImageDraw, ImageFont
        Image.MAX_IMAGE_PIXELS = 40_000_000
        if op == "capture":
            from PIL import ImageGrab
            time.sleep(3)
            ImageGrab.grab(all_screens=True).save(new("Screen.png"))
        elif op == "compare":
            check(len(files) == 2, "Add exactly two images.")
            result = Image.new("RGB", (2410, 1200), "#18191e")
            for i, p in enumerate(files):
                im = ImageOps.exif_transpose(Image.open(p))
                im.thumbnail((1200, 1200))
                result.paste(im, (i*1210+(1200-im.width)//2, (1200-im.height)//2))
            result.save(new("Comparison.png"))
        elif op == "imagepdf":
            images = []
            for path in files:
                im = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
                im.thumbnail((2400, 2400))
                images.append(im)
                check(sum(i.width*i.height for i in images) <= 80000000, "Split your images into smaller groups.")
            images[0].save(new("Photos.pdf"), save_all=True, append_images=images[1:])
        elif op == "similar":
            hashes = []
            for path in files:
                gray = ImageOps.exif_transpose(Image.open(path)).convert("L").resize((9, 8))
                h = sum((gray.getpixel((x, y)) < gray.getpixel((x+1,y))) << (y*8+x) for x in range(8) for y in range(8))
                hashes.append((path, h))
            for (a,x),(b,y) in itertools.combinations(hashes, 2):
                if (x ^ y).bit_count() <= 7:
                    notes.append(f"{a.name}  ⇄  {b.name}")
                    if len(notes) >= 100:
                        break
            if not notes:
                notes.append("No visually similar pairs found.")
        else:
            if op == "cutout":
                import onnxruntime as ort
                import numpy as np
                model = models / "u2netp.onnx"
                check(model.is_file(), "Install the background removal model first.")
                session = ort.InferenceSession(str(model), providers=["CPUExecutionProvider"])
            for path in files:
                im = ImageOps.exif_transpose(Image.open(path)).convert("RGBA")
                im.info.clear()
                if op == "label":
                    check(text, "Enter the watermark or caption text.")
                    draw = ImageDraw.Draw(im, "RGBA")
                    font = ImageFont.truetype(str(Path(os.environ["SystemRoot"])/"Fonts"/"arial.ttf"), max(12, min(im.width//22, im.width//max(4,len(text)))))
                    x, y = im.width*.95, im.height*.92
                    box = draw.textbbox((x,y),text,font=font,anchor="rs")
                    draw.rounded_rectangle([box[0]-6,box[1]-6,box[2]+6,box[3]+6],4,fill=(12,12,12,200))
                    draw.text((x,y),text,fill="white",font=font,anchor="rs")
                elif op == "cutout":
                    data = np.array(im.convert("RGB").resize((320,320),Image.Resampling.LANCZOS), dtype=np.float32)
                    data = ((data / max(1.,data.max()) - [.485,.456,.406]) / [.229,.224,.225]).astype("float32")
                    mask = session.run(None,{session.get_inputs()[0].name:data.transpose(2,0,1)[None,:]})[0][0,0]
                    mask = (255*(mask-mask.min()) / max(.000001, float(np.ptp(mask)))).astype("uint8")
                    im.putalpha(Image.fromarray(mask).resize(im.size,Image.Resampling.LANCZOS))
                fmt = opts.get("format","png") if op=="image" else "png"
                check(fmt in {"png","jpg","webp","bmp","ico","tiff","gif","avif"}, "Unsupported image format.")
                if op == "image":
                    px = int(number("width",1920,64,8192))
                    turn=int(opts.get("rotation",0))
                    check(turn in {0,90,180,270},"Choose a right-angle rotation.")
                    if turn:
                        im=im.rotate(-turn,expand=True)
                    if opts.get("flip")=="horizontal":
                        im=ImageOps.mirror(im)
                    if opts.get("flip")=="vertical":
                        im=ImageOps.flip(im)
                    if opts.get("square"):
                        edge=min(im.size)
                        im=ImageOps.fit(im,(edge,edge))
                    if fmt=="ico":
                        px=min(px,256)
                    im.thumbnail((px,px), Image.Resampling.LANCZOS)
                if fmt in {"jpg","bmp"}:
                    canvas = Image.new("RGB",im.size,"white")
                    canvas.paste(im,mask=im.getchannel("A"))
                    im = canvas
                im.save(new(path.stem+"."+fmt),quality=int(number("quality",86,5,100)))
    elif op in {"hash","duplicates"}:
        groups = collections.defaultdict(list)
        for path in files:
            with path.open("rb") as f:
                digest = hashlib.file_digest(f,"sha256").hexdigest()
            groups[digest].append(path.name)
            if op=="hash":
                notes.append(f"{path.name}\n{digest}")
        if op=="duplicates":
            notes = ["  =  ".join(names) for names in groups.values() if len(names)>1] or ["No byte-for-byte matches."]
        write("Checksums.txt" if op=="hash" else "Duplicates.txt","\n".join(notes))
    elif op in {"vision", "classify"}:
        words,picture=embedding_tools(models, True)
        if op=="vision":
            check(text,"Describe what to look for.")
            query=words(text)
            rankings=sorted([(float(picture(p) @ query),p.name) for p in files],reverse=True)
            notes=[f"{name}   ·   {score:.3f}" for score,name in rankings]
        else:
            labels = [s.strip() for s in text.split(",") if s.strip()] if text else ["landscape","food","person","animal","building","product","vehicle","artwork","screenshot","document"]
            check(2<=len(labels)<=20,"Enter 2 to 20 labels, separated by commas.")
            vectors = [(words("a photo of "+s),s) for s in labels]
            for path in files:
                image=picture(path)
                labels_ranked=sorted([(float(image @ vec),s) for vec,s in vectors],reverse=True)
                notes.append(f"{path.name} → {labels_ranked[0][1]}  ·  {labels_ranked[1][1]}")
        write("Image matches.txt","\n".join(notes))
    elif op in {"semantic", "ocr", "summary", "private", "text", "name", "find"}:
        if op=="semantic":
            check(text, "Enter a description.")
            words,_=embedding_tools(models)
            query=words(text)
            matches=[]
        engine = None
        for path in files:
            suffix = path.suffix.lower()
            if suffix==".pdf":
                from pypdf import PdfReader
                data = "\n".join(p.extract_text() or "" for p in PdfReader(path).pages)
            elif suffix in {".png",".jpg",".jpeg",".webp",".bmp",".tiff"}:
                from rapidocr_onnxruntime import RapidOCR
                from PIL import Image,ImageOps
                import numpy as np
                if engine is None:
                    engine = RapidOCR(intra_op_num_threads=2,inter_op_num_threads=1)
                img = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
                img.thumbnail((2000,2000))
                lines,_ = engine(np.asarray(img)[:,:,::-1].copy())
                data = "\n".join(row[1] for row in (lines or []))
            else:
                check(suffix in {".txt",".md",".csv",".json",".log",".srt",".vtt",".html"}, "Choose a text document, PDF or image.")
                check(path.stat().st_size<=10_000_000,"Choose a smaller text file.")
                data = path.read_text(encoding="utf-8-sig",errors="replace")
            if not data.strip():
                notes.append(path.name+" • No text found. Scanned PDFs need OCR on the page images.")
                continue
            if op=="semantic":
                chunks=[data[i:i+620] for i in range(0,min(64000,len(data)),540)]
                score,quote=max((float(words(chunk) @ query),chunk[:160]) for chunk in chunks)
                matches.append((score,path.name,quote))
            elif op=="private":
                notes.append(f"{path.name} • {scan_text(data)}")
            elif op=="find":
                check(text,"Enter a search phrase.")
                pos = data.lower().find(text.lower())
                if pos>=0:
                    notes.append(f"{path.name} • {data[max(0,pos-45):pos+120]}")
            elif op=="name":
                terms = [w for w in re.findall(r"\b\w{4,}\b",data.lower()) if w not in {"this","with","from","they","that","your","have","will","were","about","into","more","only","what"}]
                names = "-".join(k for k,_ in collections.Counter(terms).most_common(4))[:90]
                notes.append(f"{path.name} → {(names or path.stem)+path.suffix}")
            else:
                result = summarize(data) if op=="summary" else data
                write(path.stem+".txt",result)
                notes.append(f"{path.name}\n{result[:800]}")
        if op=="semantic":
            notes=[f"{name} · {score:.3f}\n{snippet}" for score,name,snippet in sorted(matches,reverse=True)]+notes
        if not notes:
            notes.append("No matches.")
    elif op in {"video","sound","cleanvideo","record","transcribe"}:
        exe = request["ffmpeg"]
        check(exe, "Install FFmpeg on PATH and restart Rivlea.")
        def run(args):
            p = subprocess.run(args,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,
                               creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0),timeout=3500)
            check(p.returncode==0,"Check the media, codecs, time range and tool installation.")
        base = [exe,"-nostdin","-hide_banner","-loglevel","error","-n"]
        if op=="record":
            duration = int(number("duration",10,1,120))
            time.sleep(3)
            run(base+["-f","gdigrab","-framerate","24","-i","desktop","-t",str(duration),"-an","-vf","scale=trunc(iw/2)*2:trunc(ih/2)*2","-c:v","libx264","-preset","ultrafast","-pix_fmt","yuv420p",str(new("Recording.mp4"))])
        for path in ([] if op=="record" else files):
            check(path.suffix.lower() in {".avi",".mkv",".mov",".webm",".mp4",".m4v",".mp3",".m4a",".wav",".flac",".ogg",".aac",".opus",".webm"},"Select video or audio files.")
            args = base+["-protocol_whitelist","file,pipe","-format_whitelist","mov,matroska,webm,avi,mp3,wav,ogg,flac,aac","-i",str(path),"-map_metadata","-1","-map_chapters","-1"]
            if op=="transcribe":
                model = models / "ggml-base.bin"
                check(request["whisper"] and model.is_file(),"Install whisper-cli and ggml-base.bin first.")
                tmp = out / "speech.wav"
                run(args+["-vn","-ar","16000","-ac","1",str(tmp)])
                target = new(path.stem+".srt")
                run([request["whisper"],"-m",str(model),"-l","auto","-f",str(tmp),"-osrt","-of",str(target)[:-4]])
                tmp.unlink(missing_ok=True)
            elif op=="sound":
                fmt=opts.get("audio","mp3")
                codecs={"mp3":"libmp3lame","wav":"pcm_s16le","flac":"flac","aac":"aac","m4a":"aac","ogg":"libvorbis","opus":"libopus"}
                check(fmt in codecs,"Select a supported audio format.")
                rate=int(number("rate",48000,8000,96000))
                check(rate in {22050,44100,48000,96000},"Unsupported sample rate.")
                args+=["-vn","-c:a",codecs[fmt],"-ar",str(48000 if fmt=="opus" else rate),"-ac",str(int(number("channels",2,1,2)))]
                if fmt not in {"wav","flac"}:
                    args+=["-b:a",str(int(number("kbps",160,48,320)))+"k"]
                run(args+[str(new(path.stem+"."+fmt))])
            elif op=="cleanvideo":
                run(args+["-c","copy",str(new(path.name))])
            else:
                args+=["-ss",str(number("start",0,0,86400))]
                if opts.get("duration"):
                    args+=["-t",str(number("duration",1,0.1,86400))]
                crop = {"original":"","square":"crop='min(iw,ih)':'min(iw,ih)',","portrait":"crop='min(iw,ih*9/16)':'min(ih,iw*16/9)',"}[opts.get("crop","original")]
                fmt=opts.get("video","mp4")
                check(fmt in {"mp4","mov","mkv","webm","avi","gif"},"Select a supported video format.")
                width=int(number("width",1920,64,8192))
                vf=crop+f"scale='trunc(min(iw,{width})/2)*2':-2"
                if opts.get("fps") or fmt=="gif":
                    vf+=",fps="+str(int(number("fps",12,1,60)))
                quality=int(number("crf",23,16,35))
                args+=["-vf",vf]
                if fmt=="gif":
                    args+=["-an","-loop","0"]
                else:
                    if fmt=="webm":
                        args+=["-c:v","libvpx-vp9","-b:v","0","-crf",str(quality),"-deadline","good","-cpu-used","4"]
                    elif fmt=="avi":
                        args+=["-c:v","mpeg4","-q:v","5"]
                    else:
                        codec=opts.get("codec","libx264")
                        check(codec in {"libx264","libx265"},"Unsupported codec.")
                        args+=["-c:v",codec,"-crf",str(quality),"-preset","fast"]
                    args+=["-pix_fmt","yuv420p"]
                    if opts.get("mute"):
                        args+=["-an"]
                    else:
                        args+=["-c:a",{"webm":"libopus","avi":"libmp3lame"}.get(fmt,"aac")]
                    if fmt in {"mp4","mov"}:
                        args+=["-movflags","+faststart"]
                run(args+[str(new(path.stem+"."+fmt))])
    else:
        raise ValueError("Unknown tool.")
    return {"files":[str(p) for p in generated],"notes":"\n\n".join(notes)[:12000]}


if __name__ == "__main__":
    import contextlib
    with contextlib.redirect_stdout(sys.stderr):
        try:
            result = process(json.load(sys.stdin))
        except ValueError as exc:
            result = {"error":str(exc)[:230]}
        except ModuleNotFoundError:
            result = {"error":"Missing local dependency. Reinstall Rivlea’s local tools pack."}
        except Exception as exc:
            result = {"error":"Processing failed. Check the input format, password and available space. ("+type(exc).__name__+")"}
    print(json.dumps(result, ensure_ascii=True))
