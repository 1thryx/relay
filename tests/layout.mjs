import { createServer } from "vite";
// Synthetic records stay inside this loopback-only test server. No production imports.
function samplePdf() {
  let out = "%PDF-1.5\n";
  const offsets = [];
  const stream =
    "0.39 0.36 0.94 rg 25 30 250 86 re f\n1 1 1 rg 50 50 160 10 re f 50 80 130 10 re f\n";
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 150] /Resources <<>> /Contents 4 0 R >>",
    "<< /Length " + stream.length + " >>\nstream\n" + stream + "endstream",
  ];
  for (const [i, o] of objs.entries()) {
    offsets.push(out.length);
    out += i + 1 + " 0 obj\n" + o + "\nendobj\n";
  }
  const offset = out.length;
  out +=
    "xref\n0 5\n0000000000 65535 f \n" +
    offsets.map((n) => String(n).padStart(10, "0") + " 00000 n \n").join("") +
    "trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n" +
    offset +
    "\n%%EOF\n";
  return Buffer.from(out).toString("base64");
}
const sim = `
const {set,go,root,get}=await import('/src/store.ts');
let account={id:"fixture",name:"Studio",email:"studio@example.org",full:true,quota:{usage:"1010267150",limit:"2000000000"}}
const ready=()=>{if(!get().ready)return setTimeout(ready,10)
 set({accounts:[account],active:account.id,local:{...get().local,pins:[[root,{name:'Project files',id:'abc'}]]}})
 const x=new URLSearchParams(location.search), view=x.get("view")||"Automations";
 go(view);
 if(x.has("welcome"))set({accounts:[],active:"",configured:true,builtInGoogle:true})
 if(x.has("support"))set({section:x.get('support')})
 if(x.has('identities'))set({modal:'account',accounts:[account,{...account,id:'second',alias:'Studio work',email:'work@example.invalid'}]});if(x.has('pdf')){const f=window.relayFixtures.files[2];set({modal:'preview',selected:[f],files:[f]})}
 if(x.has('tasks'))set({transfers:[{id:'local-queue',batch:'test-batch',owner:account.id,created:Date.now(),kind:'upload',state:'Uploading',size:800,done:100,speed:22,name:'Large new version of the studio delivery.zip'}],work:[{id:'work',kind:'Cloud Bridge',name:'Copy and verify batch',state:'Running',created:Date.now()}]});
 if(view==='Quick Share'&&!x.has('welcome')){
   const jobs=['Project presentation.pdf','Full length interview.mp4','Design assets.zip','An extremely long file name that must never overlap the transfer actions or status in a narrow window.png'].map((name,i)=>({name,id:'transfer'+i,owner:account.id,created:Date.now(),size:345678,done:345678,state:'Completed',kind:'upload',path:name,link:'https://example.invalid/'+i}));
   set({transfers: jobs});
   if (x.has('wideNav')) set({settings:{...get().settings,sidebar:310,font:16}, destination:{name:'A really long destination folder name to verify clipping',id:'long'}});
   if(x.has('collapsed'))set({settings:{...get().settings,collapsed:true}})
 }
 if(x.has('light'))set({settings:{...get().settings,theme:'Relay Light',font:16}});const bench=()=>{let el=document.querySelector(x.has('welcome')?'.googleCTA':view==='Quick Share'?'.dropzone':x.has('rule')?'.recipes button':view==='Settings'?'.settings':view==='Storage'?'.usageChart':view==='Global Search'?'.logRow':'.bench');if(!el&&performance.now()<7000)return setTimeout(bench,20);
 if(x.has("advanced"))document.querySelector("details.captureOptions summary")?.click(); if(x.has("rule"))document.querySelector(".recipes button")?.click()

 setTimeout(async()=>{
 let issues=[]; const clickLabel=label=>[...document.querySelectorAll('.bench button')].find(b=>b.textContent.trim()===label)?.click();const renderFrame=()=>new Promise(r=>setTimeout(r,90));
 const changeOption=async(label,value)=>{
   const sel=document.querySelector('[aria-label="'+label+'"]');
   if(sel){sel.value=value;sel.dispatchEvent(new Event('change',{bubbles:true}));await renderFrame()}
   if(sel?.value!==value)issues.push('missing option '+label)
 };
 if(x.has('mirror')){
   await changeOption('Direction','mirror')
   document.querySelector('.bench summary')?.click();await renderFrame()
   if(!document.body.innerText.includes('Speed limit'))issues.push('missing speed limit')
   if(!document.body.innerText.includes('Review local deletions'))issues.push('missing mirror review')
 }
 if(x.has('defaults')){
   Array.from(document.querySelectorAll('.settingsGrid .menu button')).find(b=>b.textContent.trim()==='Storage Analysis')?.click();await renderFrame();
   if(!document.body.innerText.includes('Days without activity'))issues.push('missing storage defaults')
 }
 if(x.has('semantic')){
   document.querySelector('.indexPanel summary')?.click()
   await changeOption('Local search type','image')
   document.querySelector('[aria-label="More file actions"]')?.click();await renderFrame()
   if(!document.querySelector('.hitActions')||!document.body.innerText.includes('Search locally'))issues.push('missing local query or cloud actions')
 }
 if(x.has('map')){
   document.querySelector('.indexPanel summary')?.click();await renderFrame();clickLabel('Folder map');await renderFrame()
   if(!document.querySelector('.mapNav')||!(document.querySelector('.fileMap')||document.body.innerText.includes('No visible file sizes')))issues.push('missing folder map')
 }
 if(x.has('route')){
   clickLabel('Add route');await renderFrame()
   if(!document.querySelector('.routeCard')||!document.querySelector('.flowNode')||!document.querySelector('.stepOverview'))issues.push('missing route or overview')
 }
 if(x.has('restore')){clickLabel('Restore from backup');await renderFrame();if(!document.querySelector('input[name=next]'))issues.push('restore form missing')}
 if(x.has('conflict')){clickLabel('Browse');await renderFrame();document.querySelector('.syncRecursive input')?.click();document.querySelector('.bench summary')?.click();await renderFrame();clickLabel('Preview changes');await renderFrame();const pick=document.querySelector('.syncChange select');if(pick){pick.value='both';pick.dispatchEvent(new Event('change',{bubbles:true}));await renderFrame()}if(!document.querySelector('.syncChange')||!document.body.innerText.includes('Clear choices'))issues.push('missing conflict decisions')}
 if(x.has('connected')){clickLabel('Find connections');await renderFrame();clickLabel('Select 2');await renderFrame();if(!document.querySelector('.cloudFind')||!document.body.innerText.includes('2 items selected'))issues.push('missing provider selection')}
 if(x.has('tasks')){let sel=document.querySelector('[aria-label="Group tasks"]');if(sel){sel.value='Batch';sel.dispatchEvent(new Event('change',{bubbles:true}));await renderFrame()} if(!document.querySelector('.activityGroup')||!document.querySelector('.activityJob progress'))issues.push('missing task groups')}
 if(document.title!=='Rivlea'||document.querySelector('.statusLine'))issues.push('old branding or footer')
 const box=s=>document.querySelector(s)?.getBoundingClientRect();
 const brand=box('.brand > span'); if(brand&&brand.height>box('header').height-3)issues.push('wrapped window title')
 const body=box('.shell');
 if(body&&Math.abs(body.bottom-innerHeight)>1)issues.push('unused footer gap')
 if(x.has('welcome')){
   const btn=box('.googleCTA')
   if(!btn || btn.bottom>innerHeight || !document.body.innerText.includes('Sign in with Google') || document.body.innerText.includes('Download a Desktop') || document.querySelector('.side'))issues.push('first-run sign-in')
   if(x.has('disclosure')){
     document.querySelector('.scopeLink')?.click();await renderFrame()
     if(!document.querySelector('.scopeInfo'))issues.push('missing privacy details')
   }
 }else if(view==='Quick Share'){
   if(!box('.dropzone')||!box('.quick .choose')||!box('.quick .options'))issues.push('missing upload controls');
   if(x.has('collapsed')&&!box('.account .idAvatar')?.width)issues.push('missing collapsed avatar');
   for(const [first,second] of [['.brand','.historyControls'],['.searchbar','.titleTools'],['.titleTools','.window-actions'],['.dropzone .art','.dropContent'],['.pagehead h1','.pagehead > .row'],['.account','nav[aria-label=Workspace]'],['nav[aria-label=Workspace]','.side .bottom'],['.dropzone','.options'],['.options','.recent']]){
    const a=box(first),b=box(second);
    if(a&&b&&Math.min(a.right,b.right)>Math.max(a.left,b.left)+1&&Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top)+1)issues.push('overlap '+first)
   }
 }

 if(x.has('identities')&&document.querySelectorAll('.idPick').length!==2)issues.push('missing account switcher')
 if(view==='Vault'&&!document.querySelector('.vaultRoom'))issues.push('missing vault')
 if(x.has('advanced')&&!document.querySelector('.captureOptions[open]'))issues.push('missing advanced capture')
 const nav=document.querySelector('nav[aria-label=Workspace]');
 const selected=nav?.querySelector('button[aria-current=page]')?.getBoundingClientRect();
 if(selected){const frame=nav.getBoundingClientRect(); if(selected.top<frame.top-1||selected.bottom>frame.bottom+1)issues.push('active navigation clipped')}

 if(view==="Capture"){
   try{
     const {render,cropBox}=await import('/src/Capture.tsx')
     const canvas=document.createElement('canvas');canvas.width=canvas.height=24
     const g=canvas.getContext('2d');g.fillStyle='red';g.fillRect(0,0,24,24)
     const box=cropBox(canvas,[{op:'Crop',points:[{x:35,y:21},{x:1,y:-4}]}]); if(box.w!==23||box.h!==21||box.x!==1||box.y!==0)issues.push('crop bounds'); const initial=await createImageBitmap(canvas)
     render(canvas,initial,[{op:'Redact',color:'white',width:1,text:'',points:[{x:15,y:15},{x:5,y:5}]}])
     const out=await createImageBitmap(await new Promise(r=>canvas.toBlob(r,'image/png')))
     g.clearRect(0,0,24,24);g.drawImage(out,0,0)
     if(g.getImageData(8,8,1,1).data.join()!=='0,0,0,255'||g.getImageData(1,1,1,1).data.join()!=='255,0,0,255')issues.push('PNG redaction')
     initial.close();out.close()
   }catch{issues.push("capture renderer failed")}
 }
  if(x.has("support")&&!document.querySelector(".supportSection"))issues.push("missing beta settings")
  if(!document.querySelector(".workspace,.firstPage"))issues.push("failed to render"); if(x.has("rule")&&!document.querySelector(".flowNode"))issues.push("missing workflow"); if(view==="Storage"&&!document.querySelector(".usageChart"))issues.push("missing storage"); if(view==="Global Search"&&!document.querySelector(".logRow"))issues.push("missing results");
 for(const sel of ['.bench','.well','.shelfGrid','.toolLayout','.legend','.tabs30','.page','.app','header','.side','.shelfDrop','.flowEditor','.switchRow','.inputTray','.summaryGrid','.toolChoices','.bridgeSetup','.toolDetail','.railGroup','.logRow','.quick','.quick .options','.quick .autolink','.quick .job','.quick .choose','.quick .pagehead','.dropContent','.brand','.railGroup','.window-actions','.canvasFrame','.captureStart','.settingsGrid','.vaultRoom','.idPanel','.idPick','.vaultKey','.pairFilters','.captureOptions','.mapNav','.semanticTools','.hitActions','.routeCard','.routeRules','.indexPanel','.firstPage','.firstGrid','.firstCopy','.signIn','.scopeInfo','.supportSection','.supportRow'])for(const n of document.querySelectorAll(sel)){
 if(n.scrollWidth-n.clientWidth>3)issues.push(sel+"+"+(n.scrollWidth-n.clientWidth))}
 let b=document.querySelector('.workspace,.firstPage');
 if(!b||b.clientHeight<200)issues.push('small viewport '+b?.clientHeight)
 const msg={view: view+(x.has('support')?' '+x.get('support'):x.has('welcome')?x.has('disclosure')?' disclosure':' welcome':x.has('defaults')?' defaults':x.has('map')?' map':x.has('semantic')?' semantic':x.has('route')?' route':x.has('mirror')?' mirror':x.has('restore')?' restore':x.has('tasks')?' grouped':x.has('conflict')?' review':x.has('connected')?' batch':x.has('wideNav')?' wide rail':x.has('collapsed')?' collapsed':x.has('rule')?' editor':x.has('identities')?' accounts':x.has('advanced')?' recording':''),w:innerWidth,issues}
 if(parent!==window)parent.postMessage(msg,location.origin)
 },580)}
 bench()
};ready()
`;
const data = `
window.relayPDF=Uint8Array.from(atob("${samplePdf()}"),c=>c.charCodeAt(0)).buffer;
const entries=Array.from({length:22},(_,i)=>({name:['Storyboard.png','Social preview.mp4','Delivery notes.pdf','Album.zip','Screenshot.png','Notes.md'][i%6],id:'i'+i,parents:['folder'],modifiedTime:i%3===0?"2025-01-01":"2026-12-16",mimeType:['image/png','video/mp4','application/pdf','application/zip','image/png','text/markdown'][i%6],size:String([15014080,44058257,2003558,35532729,15014080,88925][i%6]),md5Checksum:i%6===0||i%6===4?'same':'unique'+i}))
entries.push({id:"folder",name:"Studio",mimeType:"application/vnd.google-apps.folder"})
window.relayFixtures={files:entries.map(f=>({...f,owner:'fixture'}))}
`;
const matrix = `<body><pre style="font-size:16px" id="status"></pre><script>
const all=[760,890,1040,1200,1540].flatMap(w=>['Quick Share&welcome','Quick Share&welcome&disclosure','Settings&support=Local%20tools','Settings&support=Updates','Settings&support=Feedback','Global Search&semantic','Automations&rule&route','Storage&map','Folder Sync&mirror','Settings&defaults','Quick Share','Quick Share&wideNav','Quick Share&collapsed','Drop Shelf','File Tools','Storage','Automations','Automations&rule','Cloud Bridge','Cloud Bridge&connected','Vault&restore','Activity&tasks','Folder Sync&conflict','Capture','Capture&advanced','Vault','Settings&identities','Global Search','Folder Sync','Activity','Settings'].map(v=>[w,v+(w===890?'&light':'')]));
all.push([380,"Drop Shelf&quick"],[380,"Quick Share&quick"])
let issueCount=0
function step(){
 if(!all.length){document.getElementById('status').innerText+='Total issues '+issueCount;return;}
 let [w,v]=all.shift(),iframe=document.createElement('iframe');iframe.width=w;iframe.height=w===380?470:v.includes('wideNav')?560:600;iframe.style='position:absolute;left:-3000px;top:0;border:none';iframe.src='/?view='+v;
 onmessage=({data,origin})=>{if(origin!==location.origin||!data.issues)return;let d=data;document.getElementById('status').innerText+=d.w+' '+d.view+' '+(d.issues.join(', ')||'OK')+'\\n';issueCount+=d.issues.length;iframe.remove();step()}
 document.body.append(iframe)
}step()</script>`;
const server = await createServer({
  root: process.cwd(),
  server: {
    port: 14928,
    host: "127.0.0.1",
    strictPort: true,
    watch: null,
    hmr: false,
  },
  plugins: [
    {
      name: "desktop-only-fixtures",
      enforce: "pre",
      transform(code, id) {
        if (id.endsWith("/src/Layout.tsx"))
          return code.replace("{native && (", "{true && (");
        if (id.endsWith("/src/Capture.tsx"))
          return code.replace("function render(", "export function render(");
        if (id.endsWith("/src/Storage.tsx"))
          return code
            .replace("!active || !native", "!active")
            .replace(
              /const off = listen[\s\S]*?async function build/,
              "const off=Promise.resolve(()=>{});async function build",
            );
        if (id.endsWith("/src/GlobalSearch.tsx"))
          return code.replaceAll("if (!native) return;", "");
        if (id.endsWith("/src/store.ts"))
          return code
            .replaceAll("\r\n", "\n")
            .replace(
              "return invoke<T>(name, { uid: get().active, ...data });",
              "return {} as T;",
            )
            .replace(
              "if (!native)\n    throw Error(",
              'if(name==="cloud")return (data.action==="remotes"?[{name:"Studio",kind:"webdav"},{name:"Archive",kind:"drive"}]:[{Name:"Images",IsDir:true},{Name:"Demo.mov",IsDir:false,Size:1000}]) as T;if(name==="pick")return ["Test folder"] as T;if(name==="reconcile")return {digest:"review",count:0,rows:[{name:"Drafts/Very-long-local-file-name-for-testing-narrow-windows.png",action:"Conflict",choices:["local","drive","both"]}]} as T;if(name==="preview_file")return window.relayPDF as T;if(name==="drive_action")return {storageQuota:{usage:"1010267150",limit:"2000000000"}} as T;if(name==="catalog")return {...window.relayFixtures,usage:[],at:Date.now(),partial:false,cached:true} as T;if(name==="local_index")return {files:[],meta:{count:0,at:Date.now(),semantic:true,content:true,visual:true}} as T; if(!native)throw Error(',
            );
      },
      transformIndexHtml(html) {
        return html.replace(
          "</body>",
          "<script>" +
            data +
            '</script><script type="module">' +
            sim +
            "</script></body>",
        );
      },
      configureServer(v) {
        v.middlewares.use((req, res, next) => {
          if (req.url === "/checks") {
            res.setHeader("Content-Type", "text/html");
            res.end(matrix);
          } else next();
        });
      },
    },
  ],
});
await server.listen();
console.log("Test views running on 14928");
setTimeout(() => server.close().then(() => process.exit()), 1300000);
