"""Optional offline tests using only generated files and the installed Rivlea models."""
import runpy, tempfile, base64, zipfile, os
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from pypdf import PdfWriter
from pypdf.generic import DictionaryObject, DecodedStreamObject, NameObject

api = runpy.run_path(str(Path(__file__).parents[1] / "src-tauri/src/relay_tools.py"))
reader = api["document_preview"]
models = Path(os.environ["LOCALAPPDATA"]) / "app.relay.drive/models"
def vec(blob):
    return np.frombuffer(base64.b64decode(blob), "<f4")

with tempfile.TemporaryDirectory(prefix="rivlea-discovery-") as work:
    tmp = Path(work)
    for ext, member in [("docx","word/document.xml"),("pptx","ppt/slides/slide1.xml"),("xlsx","xl/sharedStrings.xml")]:
        doc = tmp / ("note."+ext)
        with zipfile.ZipFile(doc, "w") as z:
            z.writestr(member,'<document><t>project</t><t>proposal</t></document>')
            z.writestr("unrelated.xml","<t>no</t>")
        assert reader(doc) == "project proposal"
    pdf = tmp/"meeting.pdf"
    writer = PdfWriter()
    page = writer.add_blank_page(width=500, height=500)
    def dictionary(**values):
        return DictionaryObject({NameObject("/"+k):NameObject("/"+v) if isinstance(v,str) else v for k,v in values.items()})
    page[NameObject("/Resources")] = dictionary(Font=dictionary(F1=dictionary(Type="Font",Subtype="Type1",BaseFont="Helvetica")))
    mark=DecodedStreamObject()
    mark.set_data(b"BT /F1 12 Tf 32 128 Td (annual holiday plans) Tj ET")
    page[NameObject("/Contents")]=mark
    writer.write(str(pdf))
    assert "holiday plans" in reader(pdf)
    entries=[]
    for name, label in [("A","a puppy playing with a ball"),("B","financial revenue and tax reports")]:
        f=tmp/(name+".txt")
        f.write_text(label)
        entries.append(dict(path=str(f),excerpt=label,document=False,kind="meaning"))
    for i,color in enumerate(["red","blue"]):
        img=Image.new("RGB",(224,224),"white")
        ImageDraw.Draw(img).ellipse((20,20,204,204),fill=color)
        path=tmp/(str(i)+".png")
        img.save(path)
        entries.append(dict(path=str(path),document=False,kind="image"))
    rows = api["search_worker"](dict(models=str(models),entries=entries))["results"]
    for kind,q,index,dims in [("meaning","dog chasing toys",0,384),("image","a red circle",2,512)]:
        query=vec(api["search_worker"](dict(models=str(models),kind=kind,query=q))["vector"])
        scores=[float(np.dot(query,vec(row["vector"]))) for row in rows[index:index+2]]
        print(kind, len(query), scores)
        assert len(query)==dims and scores[0]>scores[1]
    print("Office, PDF, MiniLM and CLIP fixtures passed")
