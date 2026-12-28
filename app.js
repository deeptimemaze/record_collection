const APP_VERSION=136,APP_DATE='25 Dec 2026';
/* a cover that won't load: try its small size (data-sm), else take the picture away (data-gone). One listener for every
   picture, because the security policy in index.html doesn't allow event handlers written into the page's HTML. */
document.addEventListener('error',e=>{const i=e.target;if(!i||i.tagName!='IMG')return;
  if(i.dataset.sm){i.src=i.dataset.sm;delete i.dataset.sm}else if(i.hasAttribute('data-gone'))i.remove()},true);
const COVER_CACHE='vinyl-covers-2'; // must match COVERS in sw.js
const DEFAULT_LOCS=[
 {id:'kallax',name:'Kallax shelf',mode:'grid',cols:3,rows:4,cap:0,formats:['lp']},
 {id:'case7',name:'7" case',mode:'grid',cols:1,rows:1,cap:200,formats:['s7']},
 {id:'string',name:'String Pocket',mode:'units',cols:1,stack:8,rows:3,w:78,h:20,d:15,cap:0,formats:['cd']}];
let locs=[],recs=[],view='rec',q='',selLoc=null,selSec=null,lim=100,staged=null,
    sel={lp:1,s7:1,cd:1,shellac:0,cass:0,other:0};
const CATS={lp:'LP, 12" and 10"',s7:'7"',shellac:'Shellac (78 rpm)',cd:'CD and MiniDisc',cass:'Cassette',other:'Other (boxes, etc.)'};
const SHORT={lp:'LP / 12"',s7:'7"',shellac:'Shellac',cd:'CD',cass:'Cassette',other:'Other'};
const GENRES=['Alternative','Ambient','Blues','Classical','Comedy','Country','Drum n Bass','EBM','Electronic','Folk','Funk / Soul','Gospel','Hip Hop','IDM','Industrial','Jazz','Metal','New Wave','Pop','R&B','Reggae','Rock','Soundtrack / Cast','Spoken Word','World'];
// extra Discogs columns kept as text: [field, header pattern, export header]
const XF=[['label',/^label$/,'Label'],['catno',/^catalog#?$/,'Catalog#'],['folder',/^collectionfolder$/,'CollectionFolder'],
  ['shop',/^collection bought at$/,'Collection Bought at'],['bought',/^collection date$/,'Collection Date'],
  ['mc',/^collection media condition$/,'Collection Media Condition'],['sc',/^collection sleeve condition$/,'Collection Sleeve Condition'],
  ['dnote',/^collection notes$/,'Collection Notes'],['cty',/^country$/,'Country']];
// "Electronic (Vinyl)" → Electronic; artist folders (*Kraftwerk) and Uncategorized are not genres
const folderGenre=f=>!f||/^\*|^uncategori[sz]ed$|^all$/i.test(f.trim())?'':f.replace(/\s*\((vinyl|cd|lp|7"?|cass(ette)?|shellac)\)\s*$/i,'').trim();
const fmtToks=f=>String(f||'').split(',').map(t=>t.trim()).filter(Boolean);
// speed: exact from Discogs when looked up, otherwise only where the format leaves no doubt
function rpmGuess(f){const t=fmtToks(f),first=(t[0]||'').replace(/^\d+x/i,'');
  if(first=='Shellac')return '78';if(first=='LP')return '33';if(first=='7"')return '45';
  if((first=='12"'||first=='10"')&&t.includes('LP'))return '33';return ''}
const rpmOf=r=>r.rpmX||rpmGuess(r.fmt);
// tempo: r.bpm is confirmed (tapped, or a suggestion you accepted); r.bpmSug is the looked-up suggestion; r.bpmT the per-track lookups
const is12=r=>{const t=fmtToks(r.fmt);return /^(\d+x)?(12"|10")$/.test(t[0]||'')&&!t.includes('LP')};
const bpmOf=r=>r.bpm?{v:r.bpm,sure:true}:r.bpmSug?{v:r.bpmSug,sure:false}:null;
const bpmTxt=b=>b?(b.sure?'':'~')+Math.round(b.v)+' BPM':'';
const BPMBINS=[[0,90],[90,100],[100,110],[110,120],[120,125],[125,130],[130,140],[140,160],[160,999]];
const binName=([a,z])=>a==0?'Under 90':z==999?'160 and up':`${a}–${z}`;
const binOf=r=>{const b=bpmOf(r);return b?BPMBINS.findIndex(([a,z])=>b.v>=a&&b.v<z):-1};
const RPMS=['33','45','78','16'],rpmTxt=v=>v.split('/').map(x=>x=='33'?'33⅓':x).join(' / ')+' rpm';
const isVinyl=r=>r.cat=='lp'||r.cat=='s7'||r.cat=='shellac';
const FTAGS={RE:'Reissue',RP:'Repress',RM:'Remastered',Ltd:'Limited',Promo:'Promo',Mono:'Mono','180':'180 g',Gat:'Gatefold',Num:'Numbered',RSD:'Record Store Day',
  Unofficial:'Unofficial',Pic:'Picture disc',Box:'Box set','S/Edition':'Special edition',Dlx:'Deluxe',TP:'Test pressing',Quad:'Quadraphonic',Club:'Club edition',Smplr:'Sampler'};
const COLOURS=new Set(['Red','Blu','Gre','Whi','Cle','Yel','Ora','Pur','Pin','Gol','Sil','Bro','Gry','Mar','Spl','Tra','Pnk','Vio','Tur','Mag','Cya']);
function fmtTags(f){const t=fmtToks(f),n=parseInt((t[0]||'').match(/^(\d+)x/i)?.[1]),out=[];
  if(n>1)out.push(n+' discs');t.forEach(x=>{if(FTAGS[x])out.push(FTAGS[x])});
  // Discogs cuts free-text descriptions to three letters (Red, Blu, Cle...); only meaningful as colours on vinyl
  if(/^(\d+x)?(LP|7"|10"|12"|Shellac)$/.test(t[0]||'')&&t.some(x=>COLOURS.has(x)))out.push('Coloured');return [...new Set(out)]}
const cond=s=>{const m=String(s||'').match(/\(([^)]+)\)/);return m?m[1].split(/\s+or\s+/)[0]:String(s||'')};
const uniqList=s=>[...new Set(String(s||'').split(/\s*,\s*/).filter(Boolean))].join(', ');
const $=s=>document.querySelector(s);
/* a link from an imported file opens only if it is a web address: a javascript: link would run code when clicked */
const webURL=u=>/^https?:\/\//i.test(String(u||'').trim())?String(u).trim():'';
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const fold=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/gi,'l').replace(/ø/gi,'o').replace(/æ/gi,'ae').replace(/ß/g,'ss').replace(/đ/gi,'d').toLowerCase();
// typing saves a moment after the last key; closing the sheet or leaving the app saves at once
let saveT=0;
const saveSoon=()=>{clearTimeout(saveT);saveT=setTimeout(()=>{saveT=0;save()},600)};
const saveNow=()=>{if(saveT){clearTimeout(saveT);saveT=0;save()}};
document.addEventListener('visibilitychange',()=>{if(document.visibilityState=='hidden')saveNow()});
// a save that doesn't fit used to fail silently; now it says so (once per session)
let saveWarned=false;
// a record as saved: no search text or sort key (rebuilt on load) and no empty fields, about half the size
const KEEP0=new Set(['price','pos','section']);
function slimRec(r){const o={};for(const k in r){const v=r[k];if(k=='k'||k=='sk'||v===''||v==null||v===false)continue;
  if(Array.isArray(v)&&!v.length)continue;if(v===0&&!KEEP0.has(k))continue;o[k]=v}return o}
function save(){try{KV.setItem('vinylRecs2',JSON.stringify(recs.map(slimRec)));KV.setItem('vinylLocs',JSON.stringify(locs))}
  catch(e){if(!saveWarned){saveWarned=true;toast("Couldn't save your changes: Crate's storage on this phone is full. See Data → App → Phone storage.",true)}}}
function toast(text,err=false){const t=document.createElement('div');t.className='toast'+(err?' err':'');t.setAttribute('role','alert');t.textContent=text;
  document.body.appendChild(t);setTimeout(()=>t.remove(),err?9000:4000)}

/* phone storage: what the app keeps on this phone, measured each time the Data tab opens.
   Text storage (records, undo, lookups, concerts) is limited to about 5 million characters per site; covers and app files
   live in the much larger cache storage. Sizes of text storage are counted in characters, about a byte each here. */
const fmtB=b=>b>=1e9?(b/1e9).toFixed(1)+' GB':b>=1e6?(b/1e6).toFixed(1)+' MB':b>=1e3?Math.round(b/1e3)+' KB':Math.round(b)+' B';
const LS_LIMIT=5e6;
async function cacheSize(name){let n=0,b=0;try{const c=await caches.open(name);for(const k of await c.keys()){const r=await c.match(k);if(r){n++;b+=(await r.blob()).size}}}catch(e){}return {n,b}}
/* Crate shares its web address (deeptimemaze.github.io) with Lifelog and Drift, and the browser only reports one total for it.
   So the total is shared out: offline files are measured exactly, and the database part (stored compressed) is split by how
   much each app's databases hold. kvF turns Crate's text sizes into the space they really take. */
const rawSz=v=>{if(v==null)return 0;if(v instanceof Blob)return v.size;if(v instanceof ArrayBuffer||ArrayBuffer.isView(v))return v.byteLength;if(typeof v=='string')return v.length;if(typeof v!='object')return 8;
  let n=0;if(Array.isArray(v)){for(const x of v)n+=rawSz(x)+1;return n}for(const k in v)n+=k.length+rawSz(v[k]);return n};
async function idbRaw(name){const d=await new Promise((res,rej)=>{const r=indexedDB.open(name);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);r.onupgradeneeded=()=>r.transaction.abort()});
  let n=0;try{for(const st of d.objectStoreNames)n+=await new Promise((res,rej)=>{let b=0;const q=d.transaction(st).objectStore(st).openCursor();
    q.onsuccess=()=>{const c=q.result;if(!c)return res(b);b+=rawSz(c.key)+rawSz(c.value);c.continue()};q.onerror=()=>rej(q.error)})}finally{d.close()}return n}
async function addrShare(est){if(!est||!indexedDB.databases)return null;
  let cAll=0,cMine=0;try{for(const k of await caches.keys()){const b=(await cacheSize(k)).b;cAll+=b;if(k.startsWith('vinyl-'))cMine+=b}}catch(e){}
  let rAll=0,rMine=0;for(const {name} of await indexedDB.databases()){if(!name)continue;const n=await idbRaw(name).catch(()=>0);rAll+=n;if(/^crate(-|$)/.test(name))rMine+=n}
  const idb=(est.usageDetails&&est.usageDetails.indexedDB!=null)?est.usageDetails.indexedDB:Math.max(0,est.usage-cAll);
  return {idbMine:rAll?idb*rMine/rAll:0,cMine}}
async function storageHTML(){
  const ls={};let lsTot=0;
  try{for(let i=0;i<KV.length;i++){const k=KV.key(i),v=KV.getItem(k)||'';ls[k]=k.length+v.length;lsTot+=ls[k]}}catch(e){}
  const g=(...ks)=>ks.reduce((t,k)=>t+(ls[k]||0),0);
  const cv='caches' in window?await cacheSize(COVER_CACHE):{n:0,b:0};
  let app=0;try{for(const k of await caches.keys())if(k.startsWith('vinyl-')&&k!==COVER_CACHE)app+=(await cacheSize(k)).b}catch(e){}
  let est=null,pers=null;try{est=await navigator.storage.estimate()}catch(e){}try{pers=await navigator.storage.persisted()}catch(e){}
  const u=getUndo(),undoB=g('vinylUndo'),lk=['vinylCov','vinylMbRel','vinylOyNone','vinylArt','vinylPlace','vinylEvt','vinylTidal'];
  const parts=[
    ['Album covers',`${cv.n} image${cv.n==1?'':'s'}`,cv.b,'var(--az)'],
    ['Records',`${recs.length.toLocaleString('en')} records, places, plays, tempos`,g('vinylRecs2'),'var(--meter)'],
    ['Undo copy',!u?'None at the moment':undoB?`From the ${undoWord(u)} on ${when(u.at)}`:'Too big to keep; lost when the app closes',undoB,'var(--mute)'],
    ['Lookups','Artists, places and events, cover and MusicBrainz links, original years (credits and samples are kept with the records)',g(...lk),'var(--p)'],
    ['App files','The saved copy for offline use',app,'var(--ink)'],
    ['Concerts and settings',`${gigs.length} concert${gigs.length==1?'':'s'}, ${locs.length} storage location${locs.length==1?'':'s'}`,lsTot-g('vinylRecs2','vinylUndo',...lk),'var(--line2)']];
  // the text parts (everything but covers and app files) at the space they really take, once the share is known
  const sh=KV.backend=='idb'?await addrShare(est).catch(()=>null):null,kvF=sh&&lsTot?sh.idbMine/lsTot:1;
  if(sh)parts.forEach(x=>{if(x[0]!='Album covers'&&x[0]!='App files')x[2]*=kvF});
  const sum=parts.reduce((t,x)=>t+x[2],0),tot=sum,others=est&&est.usage>tot?est.usage-tot:0,pct=lsTot/LS_LIMIT;
  let h=`<div class="stot"><b>${fmtB(tot)}</b><span>used by Crate${sh?'':' (about)'}</span></div>`+
    `<p class="mute" style="margin:2px 0 0">${est&&est.quota?`Of about ${fmtB(est.quota)} this browser allows. `:''}${pers===true?'Kept permanently.':pers===false?'The browser may clear it when the phone runs low on space.':''}</p>`+
    (others>1e6?`<p class="mute" style="margin:2px 0 0">Lifelog and Drift share this web address and use about ${fmtB(others)} more.</p>`:'')+
    `<div class="sbar">${parts.filter(x=>x[2]>0).map(x=>`<i style="width:${(x[2]/sum*100).toFixed(2)}%;background:${x[3]}" title="${esc(x[0])}"></i>`).join('')}</div>`+
    parts.map(([t,d,b,c])=>`<div class="srow"><span class="sw" style="background:${c}"></span><span>${esc(t)}<em>${esc(d)}</em></span><b>${fmtB(b)}</b></div>`).join('')+
    (KV.backend=='idb'?`<label>Room for your data</label><p class="mute" style="margin:0">Your records, lookups, concerts and settings (${fmtB(lsTot)}) are kept in the browser's database on this phone, which has room for far more than the 5 MB of simple storage${est&&est.quota?`: about ${fmtB(est.quota)} here, shared with the album covers`:''}.</p>`:
    `<label>Text storage limit</label><p class="mute" style="margin:0">Records, the undo copy, lookups and concerts share one space of about 5 MB. Album covers and app files are kept apart and don't count.</p>`+
    `<div class="smeter${pct>=.8?' hi':''}"><i style="width:${Math.min(100,pct*100).toFixed(1)}%"></i></div><div class="smk"><span>${fmtB(lsTot)} used</span><span>about 5 MB</span></div>`);
  if(u&&!undoB)h+=`<div class="box warn">The undo copy didn't fit, so it's only kept until the app closes.</div>`;
  if(KV.backend!='idb'&&pct>=.8)h+=`<div class="box warn"><b>${pct>=.95?'Almost full':'Getting full'}.</b>${undoB?` Dropping the undo copy frees ${fmtB(undoB)}.`:''} When it's full, changes can't be saved.</div>`;
  return h;
}
let storRun=0;
async function fillStorage(){
  const n=++storRun,h=await storageHTML(),el=$('#stor');if(!el||n!=storRun)return;el.innerHTML=h;
}
async function clearCovers(){cov={};saveCov();try{await caches.delete(COVER_CACHE)}catch(e){}dataView('Saved covers cleared. They will be fetched again as you browse.')}
function load(){
  try{recs=JSON.parse(KV.getItem('vinylRecs2')||'[]')}catch(e){recs=[]}
  try{locs=JSON.parse(KV.getItem('vinylLocs')||'null')}catch(e){locs=null}
  if(!Array.isArray(locs)||!locs.length)locs=JSON.parse(JSON.stringify(DEFAULT_LOCS));
  recs.forEach(norm);
  locs.forEach(l=>{if(l.id=='string'&&l.mode=='units'&&((l.cols==8&&!l.stack)||(l.cols==4&&l.stack==2))){l.cols=1;l.stack=8}});
  locs.forEach(l=>{if(l.mode=='units'){l.w=+l.w||78;l.h=+l.h||20;l.d=+l.d||(l.id=='string'?15:30)}
    if(l.mode=='drawers'){l.w=+l.w||40;l.h=+l.h||15;l.d=+l.d||50}});
}
function norm(r){r.fav=Math.min(3,Math.max(0,Math.round(+r.fav)||0));r.nx=+r.nx||0;r.played=r.played||'';syncPlays(r);r.da=r.da||'';r.oy=oyOK(r.oy)?r.oy:'';
  XF.forEach(([k])=>r[k]=r[k]||'');r.rating=+r.rating||0;r.price=r.price===''||r.price==null?'':+r.price;r.cur=r.cur||'';r.rpmX=r.rpmX||'';
  r.dg=Array.isArray(r.dg)?r.dg:[];r.ds=Array.isArray(r.ds)?r.ds:[];
  r.bpm=+r.bpm||0;r.bpmSug=+r.bpmSug||0;r.bpmT=Array.isArray(r.bpmT)?r.bpmT:[];prep(r)}
// search covers artist, title, comment, Discogs notes, label, catalogue number, folder and Discogs styles
function prep(r){r.k=fold([r.artist,r.title,r.comment,r.dnote,r.label,r.catno,r.folder,...(r.ds||[]),...(r.cr||[]).map(c=>c[2])].filter(Boolean).join(' '));r.sk=fold(r.artist).replace(/^the /,'')+'|'+fold(r.title)}

/* locations */
const L=id=>locs.find(l=>l.id===id);
const stk=l=>l.mode=='units'?(l.stack||1):1;
const dRows=l=>l.rows*stk(l);
const nSlots=l=>l.cols*dRows(l);
const single=l=>nSlots(l)==1;
const placed=r=>!!(r.section&&L(r.loc));
const UNIT={grid:'section',units:'shelf',drawers:'drawer'},unitOf=l=>UNIT[l.mode]||'section';
const slotLabel=(l,n)=>single(l)?'':`${unitOf(l)[0].toUpperCase()+unitOf(l).slice(1)} ${n}`;
const slotShort=(l,n)=>single(l)?'':String(n);
const inSlot=(id,n)=>recs.filter(r=>r.loc===id&&r.section===n).sort((a,b)=>a.pos-b.pos);
const defaultLoc=r=>locs.find(l=>(l.formats||[]).includes(r.cat))||locs[0];

function place(r,locId,sec,pos){
  const oL=r.loc,oS=r.section;r.loc=null;r.section=null;r.pos=null;
  if(oS)inSlot(oL,oS).forEach((x,i)=>x.pos=i+1);
  if(locId&&sec){
    const list=inSlot(locId,sec);
    const idx=Math.min(Math.max(pos||list.length+1,1),list.length+1)-1;
    list.splice(idx,0,r);
    list.forEach((x,i)=>{x.loc=locId;x.section=sec;x.pos=i+1});
  }
  save();
}
function renumberAll(){
  const g={};recs.filter(placed).forEach(r=>(g[r.loc+'|'+r.section]??=[]).push(r));
  Object.values(g).forEach(a=>a.sort((x,y)=>(x.pos||1e9)-(y.pos||1e9)).forEach((r,i)=>r.pos=i+1));
  recs.filter(r=>!placed(r)).forEach(r=>{r.loc=null;r.section=null;r.pos=null});
}

/* CSV */
async function readText(f){
  const buf=await f.arrayBuffer();let t;
  try{t=new TextDecoder('utf-8',{fatal:true}).decode(buf)}catch(e){t=new TextDecoder('windows-1252').decode(buf)}
  return t.replace(/^\uFEFF/,'').normalize('NFC');
}
function parseCSV(t){
  const first=t.split(/\r?\n/)[0]||'';
  const cnt=c=>first.split(c).length;
  const d=cnt(';')>cnt(',')?';':(cnt('\t')>cnt(',')?'\t':',');
  const rows=[];let row=[],f='',qt=false;
  for(let i=0;i<t.length;i++){
    const c=t[i];
    if(qt){if(c=='"'){if(t[i+1]=='"'){f+='"';i++}else qt=false}else f+=c}
    else if(c=='"')qt=true;
    else if(c==d){row.push(f);f=''}
    else if(c=='\n'||c=='\r'){if(c=='\r'&&t[i+1]=='\n')i++;row.push(f);rows.push(row);row=[];f=''}
    else f+=c;
  }
  if(f||row.length){row.push(f);rows.push(row)}
  return rows.filter(r=>r.some(x=>x.trim()));
}
function catOf(fmt){
  const t=(fmt.split(',')[0]||'').trim().replace(/^\d+x/i,'').toLowerCase();
  if(/^(lp|12"|10")/.test(t))return'lp';
  if(t.startsWith('7"'))return's7';
  if(t.startsWith('shellac'))return'shellac';
  if(/^(cd|hdcd|md|sacd)/.test(t))return'cd';
  if(t.startsWith('cass'))return'cass';
  return'other';
}
function stage(text){
  const rows=parseCSV(text);if(!rows.length)return null;
  const h=rows[0].map(x=>x.trim().toLowerCase());
  const ix=(...res)=>{for(const re of res){const i=h.findIndex(x=>re.test(x));if(i>=0)return i}return -1};
  let ia=ix(/^artist$/,/artist|band|performer/),it=ix(/^(title|album|name)$/,/title|album|release name/),
      iy=ix(/^(released|year)$/,/year|released/),ifm=ix(/^format$/),ir=ix(/^release_id$/,/release.?id/),
      is=ix(/^section$/),ip=ix(/^pos(ition)?$/),il=ix(/^location$/),ig=ix(/^genre$/),ic=ix(/^comments?$/),ifv=ix(/^(selected|fav(ou?rites?)?|starred?)$/),ida=ix(/^date.?added$/,/^added$/),ipl=ix(/^(last.?)?played$/),iq=ix(/^play.?next$/),ioy=ix(/^original.?(release|released|year|date)$/),body=rows.slice(1);
  const xi=XF.map(([,re])=>ix(re)),irt=ix(/^rating$/),ipr=ix(/^(collection )?price\b/),irpm=ix(/^rpm$/),idg=ix(/^discogs genres$/),ids=ix(/^discogs styles$/),ibp=ix(/^bpm$/),ibs=ix(/^bpm \(suggested\)$/),ips=ix(/^plays$/);
  const cur=ipr>=0?((rows[0][ipr].match(/\(([A-Za-z]{3})\)/)||[])[1]||'').toUpperCase():'';
  if(ia<0&&it<0){ia=0;it=1;body=rows}
  if(it<0)it=ia===0?1:0;
  const g=(r,i)=>i>=0?(r[i]||'').trim():'';
  const seen={},out=[];
  body.forEach((r,n)=>{
    const artist=g(r,ia).replace(/\s*\(\d+\)$/,''),title=g(r,it);
    if(!artist&&!title)return;
    const rid=g(r,ir)||('row'+n);seen[rid]=(seen[rid]||0)+1;
    const fmt=g(r,ifm),s=parseInt(g(r,is)),p=parseInt(g(r,ip)),lo=g(r,il);
    const lc=locs.find(l=>l.id===lo||l.name.toLowerCase()===lo.toLowerCase()),ok=il>=0&&lc&&s>=1&&s<=nSlots(lc);
    out.push({id:rid+'#'+seen[rid],artist,title,year:g(r,iy).replace(/^0$/,''),fmt,cat:ifm>=0?catOf(fmt):'lp',
      loc:ok?lc.id:null,section:ok?s:null,pos:ok&&p>0?p:null,
      genre:g(r,ig),comment:g(r,ic),fav:favOf(g(r,ifv)),
      da:g(r,ida),played:(g(r,ipl).match(/^\d{4}-\d{2}-\d{2}/)||[''])[0],nx:/^(yes|y|1|true|x)$/i.test(g(r,iq))?Date.now()+n:0,oy:(g(r,ioy).match(/^\d{4}(-\d{2}(-\d{2})?)?/)||[''])[0]});
    // price: "25", "12,50", "94 SEK (1430 JPY)" or "€33.00"; a symbol or code in the cell beats the column's currency
    const pm=g(r,ipr).match(/^([€£$])?\s*(\d+(?:[.,]\d+)?)\s*([A-Z]{3})?\b/),rt=parseInt(g(r,irt));
    const o=out[out.length-1];
    XF.forEach(([k],j)=>o[k]=g(r,xi[j]));
    o.rating=rt>=1&&rt<=5?rt:0;o.price=pm?+pm[2].replace(',','.'):'';
    o.cur=pm?(pm[3]||{'€':'EUR','£':'GBP','$':'USD'}[pm[1]]||cur):'';
    o.rpmX=/^\d+(\/\d+)*$/.test(g(r,irpm))?g(r,irpm):'';
    o.dg=g(r,idg)?g(r,idg).split(/\s*;\s*/):[];o.ds=g(r,ids)?g(r,ids).split(/\s*;\s*/):[];
    const bp=parseFloat(g(r,ibp)),bs=parseFloat(g(r,ibs));o.bpm=bp>20&&bp<400?bp:0;o.bpmSug=bs>20&&bs<400?bs:0;o.bpmT=[];if(o.bpmSug)o.bpmD=1;
    o.plays=g(r,ips).split(/\s*;\s*/).filter(d=>DAY.test(d));syncPlays(o);
    if(o.dg.length||o.rpmX)o.dd=1;
  });
  // the file's own Discogs collection columns: an import copies these exactly, empty cells included (Country is a lookup, not one of them)
  out.exact=new Set([...XF.filter(([k],j)=>k!='cty'&&xi[j]>=0).map(([k])=>k),...(irt>=0?['rating']:[]),...(ipr>=0?['price','cur']:[])]);
  return out;
}
const ridOf=r=>String(r.id).split('#')[0];
function matchOld(pick){
  const by={},nNew={};
  recs.forEach(o=>(by[ridOf(o)]??=[]).push(o));
  pick.forEach(r=>{nNew[ridOf(r)]=(nNew[ridOf(r)]||0)+1});
  const used=new Set(),pair=new Map();
  // 1: same release and same date added (identifies one particular copy)
  pick.forEach(r=>{if(!r.da)return;const o=(by[ridOf(r)]||[]).find(x=>!used.has(x)&&x.da&&x.da===r.da);if(o){used.add(o);pair.set(r,o)}});
  // 2: leftovers of the same release, in order, unless both sides carry different dates
  pick.forEach(r=>{if(pair.has(r))return;const c=by[ridOf(r)]||[];
    const o=c.find(x=>!used.has(x)&&(!x.da||!r.da||(c.length==1&&nNew[ridOf(r)]==1)));
    if(o){used.add(o);pair.set(r,o)}});
  return pair;
}
// what an import with the ticked formats would do, without changing anything
const hasWork=r=>placed(r)||r.fav||!!r.genre||!!r.comment||!!r.played||!!r.nx;
function planImport(){
  const pick=staged.filter(r=>sel[r.cat]),pair=matchOld(pick),kept=new Set(pair.values());
  const gone=recs.filter(r=>!kept.has(r)),inFile=new Set(matchOld(staged).values());
  return {pick,pair,gone,added:pick.filter(r=>!pair.has(r)),unticked:gone.filter(r=>inFile.has(r))};
}

/* undo: a copy of the collection from just before the last import or clear */
let undoMem=null;
function getUndo(){if(undoMem)return undoMem;try{return JSON.parse(KV.getItem('vinylUndo')||'null')}catch(e){return null}}
function setUndo(what,note=''){
  undoMem={what,note,at:Date.now(),n:recs.length,recs:recs.map(slimRec)};
  // kept in memory as well, in case the copy doesn't fit in storage
  try{KV.setItem('vinylUndo',JSON.stringify(undoMem))}catch(e){try{KV.removeItem('vinylUndo')}catch(e2){}}
}
function noteUndo(note){const s=getUndo();if(!s)return;s.note=note;undoMem=s;try{KV.setItem('vinylUndo',JSON.stringify(s))}catch(e){}}
function dropUndo(){undoMem=null;try{KV.removeItem('vinylUndo')}catch(e){}}
function restoreUndo(){
  const s=getUndo();if(!s)return '';
  recs=s.recs.map(r=>({...r}));recs.forEach(norm);
  // a location may have been deleted or made smaller since then
  recs.forEach(r=>{const l=L(r.loc);if(r.section&&(!l||r.section>nSlots(l))){r.loc=null;r.section=null;r.pos=null}});
  renumberAll();save();dropUndo();
  return `Undone. Your ${recs.length} records are back as they were before the ${undoWord(s)}.`;
}
const undoWord=u=>u.what=='clear'?'clear':u.what=='restore'?'restore':'import';
const when=t=>{const d=new Date(t);return `${d.getDate()} ${MON[d.getMonth()]} at ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`};

// the Selected column: A, B or C (1, 2 or 3 in older exports); Yes (and the like) from older exports is selection A
const favOf=v=>/^[123]$/.test(v=String(v||'').trim())?+v:/^[abc]$/i.test(v)?' abc'.indexOf(v.toLowerCase()):/^(yes|y|true|x|★|●)$/i.test(v)?1:0;
// fields an import never copies from the old record: search keys, placement and plays (handled above them)
const IMP_OWN=new Set(['k','sk','loc','section','pos','plays','played']);
// lookup results that belong to the release, shared by every copy of it
const REL_LK=['dd','crd','tld','rpmX','dg','ds','cty','tl','cr','bpmT','bpmSug','bpmD','oy'];
const isSet=v=>!(v===''||v==null||v===0||v===false||(Array.isArray(v)&&!v.length));
function finishImport(){
  const {pick,pair}=planImport(),EX=staged.exact||new Set();
  pick.forEach(r=>{const o=pair.get(r);if(!o)return;
    if(!placed(r)&&placed(o)){r.loc=o.loc;r.section=o.section;r.pos=o.pos}
    if(!r.genre&&o.genre)r.genre=o.genre;
    if(!r.comment&&o.comment)r.comment=o.comment;
    if(!r.fav&&o.fav)r.fav=o.fav;
    syncPlays(r,o.plays||[],o.played||'');
    if(!oyOK(r.oy)&&oyOK(o.oy))r.oy=o.oy;
    if(!r.nx&&o.nx)r.nx=o.nx;
    // Discogs collection fields in the file (where bought, price, notes...) follow it exactly, so a value moved or cleared on Discogs moves or clears here.
    // Everything else: a value in the file wins, an empty cell keeps the app's. This covers every lookup result too
    // (Discogs details and credits, samples, tempos), so an import only leaves new releases to look up
    for(const k in o){if(IMP_OWN.has(k)||EX.has(k)||!isSet(o[k])||isSet(r[k]))continue;r[k]=o[k]}});
  // a new copy of a release you already have takes that release's lookups
  const byRid=new Map();pick.forEach(r=>{if(r.dd&&!byRid.has(ridOf(r)))byRid.set(ridOf(r),r)});
  pick.forEach(r=>{const s=!r.dd&&byRid.get(ridOf(r));if(s)REL_LK.forEach(k=>{if(isSet(s[k])&&!isSet(r[k]))r[k]=s[k]})});
  // no genre yet: use the Discogs collection folder when it names a genre ("Electronic (Vinyl)" → Electronic)
  pick.forEach(r=>{if(!r.genre)r.genre=folderGenre(r.folder)||((r.dg||[])[0]||'')});
  const kept=new Set(pair.values());
  const lost=recs.filter(r=>placed(r)&&!kept.has(r)).length;
  const gone=recs.length-kept.size,old=recs.length;
  if(old)setUndo('import','');
  recs=pick;recs.forEach(prep);renumberAll();save();staged=null;
  const msg=`Imported ${recs.length} records, ${recs.filter(placed).length} placed, ${recs.filter(r=>r.genre).length} with a genre, ${recs.filter(r=>r.fav).length} selected.`+(gone?` ${gone} records that were not in the import were removed${lost?`, ${lost} of them placed`:''}.`:'');
  if(old)noteUndo(msg);
  return msg;
}
/* full backup: everything Crate keeps on this phone (the collection, every lookup, concerts, settings) in one JSON file,
   to restore on a new phone or after clearing the browser. Not the undo copy, and not the cover images: those come back by themselves */
const BK_SKIP=new Set(['vinylUndo','vinylBackupAt','vinylDgToken','vinylLogos','vinylLogoGame','vinylLogoMini']);  // the last three: left from the label logos, now removed
function backupData(){const o={};for(let i=0;i<KV.length;i++){const k=KV.key(i);if(k&&k.startsWith('vinyl')&&!BK_SKIP.has(k))o[k]=KV.getItem(k)}return o}
const bkWhen=()=>{const t=+KV.getItem('vinylBackupAt')||0;return t?when(t):''};
function exportFull(){
  saveNow();save();saveArts();savePlc();saveEvt();
  const d=new Date(),day=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  const meta={app:'Crate',kind:'full backup',version:APP_VERSION,at:d.toISOString(),records:recs.length,artists:Object.values(arts).filter(a=>a.m).length,concerts:gigs.length};
  const blob=new Blob([JSON.stringify({crate:meta,data:backupData()})],{type:'application/json'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`crate-backup-${day}.json`;document.body.appendChild(a);a.click();a.remove();
  try{KV.setItem('vinylBackupAt',String(Date.now()))}catch(e){}
  dataView(`Full backup saved as crate-backup-${day}.json (${fmtB(blob.size)}): ${recs.length} records, ${meta.artists} artists looked up, ${gigs.length} concerts.`);
}
// restoring replaces everything; if the backup doesn't fit, what was here is put back untouched
async function restoreFull(txt){
  let j=null;try{j=JSON.parse(txt)}catch(e){}
  if(!j||!j.crate||!j.data||typeof j.data!='object'||!j.data.vinylRecs2)return dataView('That file is not a Crate full backup.');
  const m=j.crate,at=Date.parse(m.at);
  if(!await ask(`Replace everything in Crate on this phone with the backup from ${isNaN(at)?'an unknown date':when(at)}? It has ${plur(+m.records||0,'record')}, ${plur(+m.artists||0,'artist')} looked up and ${plur(+m.concerts||0,'concert')}. What's here now is replaced, and covers are fetched again as you browse.`,'Restore backup',true))return;
  const old=backupData(),oldUndo=KV.getItem('vinylUndo');
  try{
    Object.keys(old).forEach(k=>KV.removeItem(k));KV.removeItem('vinylUndo');
    const ks=Object.keys(j.data).filter(k=>k.startsWith('vinyl')&&!BK_SKIP.has(k)&&typeof j.data[k]=='string');
    ks.sort((a,b)=>(b=='vinylRecs2')-(a=='vinylRecs2')||(b=='vinylLocs')-(a=='vinylLocs'));
    ks.forEach(k=>KV.setItem(k,j.data[k]));
    if(!await KV.flush())throw 'full';
  }catch(e){
    Object.keys(j.data).forEach(k=>{try{KV.removeItem(k)}catch(_){}});
    Object.entries(old).forEach(([k,v])=>{try{KV.setItem(k,v)}catch(_){}});if(oldUndo)try{KV.setItem('vinylUndo',oldUndo)}catch(_){}await KV.flush();
    return dataView("The backup didn't fit in this browser's storage, so nothing was changed.");
  }
  try{sessionStorage.setItem('crateRestored',JSON.stringify(m))}catch(e){}
  await window.CrateSync?.settle();
  location.reload();
}
function exportCSV(){
  const q=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
  // the Discogs columns keep Discogs' own names, so a Discogs export and this one read the same way
  const cur=(Object.entries(recs.reduce((m,r)=>{if(r.cur)m[r.cur]=(m[r.cur]||0)+1;return m},{})).sort((a,b)=>b[1]-a[1])[0]||['SEK'])[0];
  const lines=['Artist,Title,Released,Format,release_id,location,section,position,Genre,Comment,Selected,Date Added,Last played,Play next,Original release,'+XF.map(x=>x[2]).join(',')+`,Rating,Collection Price (${cur}),RPM,Discogs genres,Discogs styles,BPM,BPM (suggested),Plays`,
    ...recs.map(r=>[r.artist,r.title,r.year,r.fmt,r.id.split('#')[0],placed(r)?L(r.loc).name:'',placed(r)?r.section:'',placed(r)?r.pos:'',r.genre||'',r.comment||'',r.fav?SELN[r.fav]:'',r.da||'',r.played||'',r.nx?'Yes':'',oyOK(r.oy)?r.oy:'',
      ...XF.map(x=>r[x[0]]||''),r.rating||'',r.price!==''&&r.cur&&r.cur!==cur?`${r.price} ${r.cur}`:r.price,r.rpmX||'',(r.dg||[]).join('; '),(r.ds||[]).join('; '),r.bpm?Math.round(r.bpm*10)/10:'',r.bpmSug?Math.round(r.bpmSug*10)/10:'',(r.plays||[]).join('; ')].map(q).join(','))];
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob(['\uFEFF'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'}));
  a.download='vinyl-collection.csv';document.body.appendChild(a);a.click();a.remove();
}

/* UI pieces */
/* storage diagrams: oblique wireframe 3D. Fronts stay true rectangles, so the tap targets are plain buttons laid over them;
   depth recedes up and to the right. Grid sections are cubes; shelves and drawers use their real width, height and depth in cm. */
const KX=.42,KY=.27;
function geo(l,size){
  const cells=[],boxes=[];
  if(l.mode=='units'){
    const w=+l.w||78,h=+l.h||20,d=+l.d||30,R=l.rows,S=stk(l),C=l.cols,gx=w*.08,gy=h*.3;
    // tall stacks of units are laid out side by side in the small diagrams, so they stay readable
    const reflow=(size=='mini'||size=='pick')&&S>1&&S*R>6,K=reflow?Math.min(4,C*S):0;let i=0;
    for(let c=0;c<C;c++)for(let s=0;s<S;s++){
      const ox=reflow?(i%K)*(w+gx):c*(w+gx),oy=reflow?Math.floor(i/K)*(R*h+gy):s*R*h;i++;
      boxes.push({x:ox,y:oy,w,h:R*h,d});
      for(let k=0;k<R;k++)cells.push({n:c*dRows(l)+s*R+k+1,x:ox,y:oy+k*h,w,h,d});
    }
  }else if(l.mode=='drawers'){
    const w=+l.w||40,h=+l.h||15,d=+l.d||50;
    boxes.push({x:0,y:0,w:l.cols*w,h:l.rows*h,d});
    for(let r=0;r<l.rows;r++)for(let c=0;c<l.cols;c++)cells.push({n:r*l.cols+c+1,x:c*w,y:r*h,w,h,d,dr:1});
  }else{
    boxes.push({x:0,y:0,w:l.cols,h:l.rows,d:1});
    for(let r=0;r<l.rows;r++)for(let c=0;c<l.cols;c++)cells.push({n:r*l.cols+c+1,x:c,y:r,w:1,h:1,d:1});
  }
  return {cells,boxes};
}
function diagramHTML(l,o={}){
  const size=o.size||'full',hi=o.hi||new Set(),selN=o.sel||null,attr=o.attr||'data-sec',one=single(l);
  const {cells,boxes}=geo(l,size);
  // in the Storage tab the selected drawer is drawn pulled out, with its records standing front to back
  const pull=size=='full'&&l.mode=='drawers'&&selN&&!one?selN:null;
  const P=(x,y,z)=>[x+z*KX,y-z*KY],pts=[],svg=[];
  const poly=(q,cls)=>svg.push(`<polygon class="${cls}" points="${q.map(p=>p.map(v=>+v.toFixed(2)).join(',')).join(' ')}"/>`);
  const line=(p1,p2,cls)=>svg.push(`<line class="${cls}" x1="${+p1[0].toFixed(2)}" y1="${+p1[1].toFixed(2)}" x2="${+p2[0].toFixed(2)}" y2="${+p2[1].toFixed(2)}"/>`);
  const face=(x,y,w,h,z)=>[P(x,y,z),P(x+w,y,z),P(x+w,y+h,z),P(x,y+h,z)];
  // a box: back face and depth edges (dimmer), then the front face
  const box=(x,y,w,h,z,d,back,front)=>{const f=face(x,y,w,h,z),k=face(x,y,w,h,z+d);pts.push(...f,...k);
    poly(k,back);f.forEach((p,i)=>line(p,k[i],back));poly(f,front)};
  boxes.forEach(b=>box(b.x,b.y,b.w,b.h,0,b.d,'b','f'));
  // the Storage tab always leaves room for a drawer pulled all the way out, so opening one doesn't resize the drawing
  if(size=='full'&&l.mode=='drawers'&&!one)boxes.forEach(b=>pts.push(...face(b.x,b.y,b.w,b.h,-b.d*.62)));
  const pz=c=>c.n===pull?-c.d*.62:0;
  cells.forEach(c=>{
    if(c.n===pull)return;
    if(c.dr){const f=face(c.x,c.y,c.w,c.h,0);poly(f,'f');line(P(c.x+c.w*.42,c.y+c.h*.13,0),P(c.x+c.w*.58,c.y+c.h*.13,0),'k')}
    else if(!one)box(c.x,c.y,c.w,c.h,0,c.d,'i','f');
  });
  cells.filter(c=>c.n===pull||hi.has(c.n)||(c.n===selN&&!one)).forEach(c=>{
    const z=pz(c);
    if(c.n===pull){const F=face(c.x,c.y,c.w,c.h,z),B=face(c.x,c.y,c.w,c.h,z+c.d);
      poly([F[0],F[1],B[1],B[0]],'occ');poly([F[1],B[1],B[2],F[2]],'occ');poly(F,'occ')}
    box(c.x,c.y,c.w,c.h,z,c.d,'h','h');
    if(c.n===pull){
      const k=Math.min(inSlot(l.id,c.n).length,24);
      for(let j=0;j<k;j++){const zz=z+c.d*(.06+.88*(j+.5)/Math.max(k,1));poly(face(c.x+c.w*.08,c.y+c.h*.22,c.w*.84,c.h*.78,zz),j?'it':'it a')}
      line(P(c.x+c.w*.42,c.y+c.h*.13,z),P(c.x+c.w*.58,c.y+c.h*.13,z),'k');
    }
  });
  const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]),x0=Math.min(...xs),y0=Math.min(...ys),x1=Math.max(...xs),y1=Math.max(...ys);
  const pad=Math.max(x1-x0,y1-y0)*.02,VW=x1-x0+2*pad,VH=y1-y0+2*pad,ox=x0-pad,oy=y0-pad;
  const minH=Math.min(...cells.map(c=>c.h));
  let maxH={full:520,prev:230,pick:300,mini:110}[size]||520;const maxW={mini:240}[size]||560;
  if(size=='full')maxH=Math.min(1400,Math.max(maxH,VH*34/minH));
  const pxu=Math.min(maxH/VH,Math.min(maxW,345)/VW); // rough pixels per unit on a phone, for label sizes
  let t=`<div class="s3 ${size}${pull?' pulled':''}" style="aspect-ratio:${VW.toFixed(2)}/${VH.toFixed(2)};width:min(100%,${Math.round(Math.min(maxW,maxH*VW/VH))}px)">`+
    `<svg viewBox="${ox.toFixed(2)} ${oy.toFixed(2)} ${VW.toFixed(2)} ${VH.toFixed(2)}" aria-hidden="true">${svg.join('')}</svg>`;
  cells.forEach(c=>{
    const k=inSlot(l.id,c.n).length,[fx,fy]=P(c.x,c.y,pz(c)),hp=c.h*pxu,wp=c.w*pxu;
    const fs=Math.max(8,Math.min(size=='mini'?12:20,hp*.36,wp*.3)),wide=wp/hp>=2.2&&hp<44,cnt=size!='pick'&&size!='mini'&&hp>=(wide?14:26);
    const lbl=one?l.name:slotLabel(l,c.n);
    t+=`<button class="s3b${wide?' wide':''}${hi.has(c.n)?' hi':''}${selN===c.n&&!one?' sel':''}${c.n===pull?' out':''}" data-loc="${esc(l.id)}" ${attr}="${c.n}" aria-label="${esc(lbl)}: ${k} record${k==1?'':'s'}" `+
      `style="left:${((fx-ox)/VW*100).toFixed(3)}%;top:${((fy-oy)/VH*100).toFixed(3)}%;width:${(c.w/VW*100).toFixed(3)}%;height:${(c.h/VH*100).toFixed(3)}%;font-size:${fs.toFixed(1)}px">`+
      (one?'':`<span class="n">${slotShort(l,c.n)}</span>`)+(cnt||one&&size!='pick'?`<span class="c">${k}${l.cap?' / '+l.cap:''}</span>`:'')+
      (size=='full'&&l.cap?`<i class="fill" style="width:${Math.min(100,k/l.cap*100)}%"></i>`:'')+`</button>`;
  });
  return t+'</div>';
}
const gkey=r=>r.genre||'__none';
// format filter: a format category, or a speed (rpm33, rpm45, rpm78)
const fmtOK=(r,v)=>v=='all'||(v.startsWith('rpm')?rpmOf(r).split('/').includes(v.slice(3)):v.startsWith('bpm')?binOf(r)==+v.slice(3):r.cat==v);
function fmtCount(cc,...rs){rs.forEach(r=>{cc[r.cat]=(cc[r.cat]||0)+1;const v=rpmOf(r);if(v)v.split('/').forEach(x=>cc['rpm'+x]=(cc['rpm'+x]||0)+1);const b=binOf(r);if(b>=0)cc['bpm'+b]=(cc['bpm'+b]||0)+1});return cc}
// format and genre menus for Records, Pick and Timeline, with counts from the records that page draws from.
// f is that page's filter ({cat, gen}); a choice that no longer matches anything goes back to "any".
const rf={cat:'all',gen:'all'};
function filterSel(idc,idg,f,base){
  const cc={},gc={};base.forEach(r=>{fmtCount(cc,r);gc[gkey(r)]=(gc[gkey(r)]||0)+1});
  if(f.cat!='all'&&!cc[f.cat])f.cat='all';
  if(f.gen!='all'&&!gc[f.gen])f.gen='all';
  const g=Object.keys(gc).sort((a,b)=>(a=='__none')-(b=='__none')||gc[b]-gc[a]||a.localeCompare(b))
    .map(k=>`<option value="${esc(k)}"${f.gen==k?' selected':''}>${k=='__none'?'No genre':esc(k)} (${gc[k]})</option>`).join('');
  return `<div class="sel2"><select id="${idc}" aria-label="Format"><option value="all">Any format</option>${fmtOpts(cc,f.cat,true)}</select>`+
    `<select id="${idg}" aria-label="Genre"><option value="all">Any genre</option>${g}</select></div>`;
}
function fmtOpts(cc,cur,showN){
  const o=k=>`<option value="${k}"${cur==k?' selected':''}>${k.startsWith('rpm')?rpmTxt(k.slice(3)):k.startsWith('bpm')?binName(BPMBINS[+k.slice(3)])+' BPM':SHORT[k]}${showN?` (${cc[k]})`:''}</option>`;
  const a=Object.keys(SHORT).filter(k=>cc[k]).map(o).join(''),b=RPMS.map(x=>'rpm'+x).filter(k=>cc[k]).map(o).join('');
  const t=BPMBINS.map((x,i)=>'bpm'+i).filter(k=>cc[k]).map(o).join('');
  return b||t?`<optgroup label="Format">${a}</optgroup>${b?`<optgroup label="Speed">${b}</optgroup>`:''}${t?`<optgroup label="Tempo">${t}</optgroup>`:''}`:a;
}
const oyOK=v=>/^\d{4}(-\d{2}(-\d{2})?)?$/.test(v||'');
const origY=r=>oyOK(r.oy)?r.oy.slice(0,4):'';
const effY=r=>parseInt(origY(r)||r.year);
const effD=r=>oyOK(r.oy)?r.oy:String(r.year||'');
// top-right corner of a card: the BPM chip, dashed while it's only a suggestion
const bpmChip=r=>{const b=bpmOf(r);return b?`<span class="bpmc${b.sure?'':' sug'}" style="--bt:${(60/b.v).toFixed(3)}s" title="${b.sure?'Tempo':'Suggested tempo, may be half or double'}">${bpmTxt(b)}</span>`:''};
const rcolHTML=r=>{const c=bpmChip(r);return c?`<div class="rcol">${c}</div>`:''};
// the full card's Select chip: outlined when off, lime with a tick when on
// the three selections: long-press a card to step through them (and back to none); the full card picks one directly
const SELN=['Not selected','A','B','C'];
const selName=n=>n?`Selection ${SELN[n]}`:'Not selected';
const selSegHTML=r=>`<div class="seg sseg" role="radiogroup" aria-label="Selection">${[0,1,2,3].map(n=>
  `<button class="${r.fav==n?'on':''}${n?' c'+n:''}" data-fav="${esc(r.id)}" data-fs="${n}" role="radio" aria-checked="${r.fav==n}">${n?`<span class="hs h${n}"></span>`:''}${n?SELN[n]:'None'}</button>`).join('')}</div>`;
function metaHTML(r){const f=(r.fmt||'').split(',')[0].trim(),o=origY(r);
  return [o?`<strong class="oy" title="Original release year">${o}</strong>`:esc(r.year||''),esc(f),rpmOf(r)?rpmTxt(rpmOf(r)):'',esc(r.genre||'')].filter(Boolean).join(' · ')}
function thumbHTML(r){
  const disc=(rad,lab,col)=>`<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="${rad}" fill="#0e0e0e" stroke="#3f3f3f"/><circle cx="24" cy="24" r="${(rad*.64).toFixed(1)}" fill="none" stroke="#262626"/><circle cx="24" cy="24" r="${lab}" style="fill:${col}"/><circle cx="24" cy="24" r="1.3" fill="#0e0e0e"/></svg>`;
  const c=r.cat;
  const svg=c=='cd'?'<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="21" fill="#cfd4d8"/><path d="M24 5a19 19 0 0 1 19 19" fill="none" stroke="#fff" stroke-width="3" opacity=".7"/><circle cx="24" cy="24" r="10" fill="none" stroke="#a9afb4"/><circle cx="24" cy="24" r="5.5" style="fill:var(--thumb)"/></svg>'
    :c=='s7'?disc(14,4.5,'var(--p)')
    :c=='shellac'?disc(21,7,'#6b6b6b')
    :c=='cass'?'<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="5" y="11" width="38" height="26" rx="3" fill="#cfd4d8"/><circle cx="16" cy="23" r="4.5" style="fill:var(--thumb)"/><circle cx="32" cy="23" r="4.5" style="fill:var(--thumb)"/><rect x="14" y="30" width="20" height="4" rx="1" fill="#9aa0a5"/></svg>'
    :c=='other'?'<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="9" y="9" width="30" height="30" rx="4" fill="#6a6a6a"/></svg>'
    :disc(21,7.5,'var(--y)');
  const rid=ridOf(r),cv=cov[rid];
  if(!covOn())return `<span class="thumb">${svg}</span>`;
  return `<span class="thumb" data-cv="${esc(rid)}">${svg}${cv&&cv.u?`<img class="cv" src="${esc(cv.u)}" alt="" loading="lazy" crossorigin="anonymous" data-gone>`:''}</span>`;
}
function tagHTML(r){
  if(!placed(r))return '<span class="loc no">Not placed</span>';
  const l=L(r.loc),sl=slotLabel(l,r.section);
  return `<span class="loc">${esc(l.name)} · <span style="white-space:nowrap">${sl?esc(sl)+' · ':''}#${r.pos}</span></span>`;
}
const noteHTML=r=>{const n=r.comment||r.dnote;return n?`<span class="s note">✎ ${esc(n.replace(/\s+/g,' '))}</span>`:''};
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
function ago(ds){
  if(!ds)return 'Not played yet';
  const [y,m,d]=ds.split('-').map(Number),n=Math.round((Date.parse(today()+'T00:00:00Z')-Date.UTC(y,m-1,d))/864e5);
  const abs=`${d} ${MON[m-1]} ${y}`;
  return n<=0?'Played today':n==1?'Played yesterday':n<60?`Played ${n} days ago`:`Played ${abs}`;
}
// r.plays: every day the record was played (one entry per day, oldest first); r.played is the newest of them
const DAY=/^\d{4}-\d{2}-\d{2}$/;
function syncPlays(r,...more){
  r.plays=[...new Set([...(Array.isArray(r.plays)?r.plays:[]),...more.flat(),r.played].filter(d=>DAY.test(d||'')))].sort();
  r.played=r.plays[r.plays.length-1]||'';
}
// playing a record takes it off play next; taking the play back puts it back in its place in the queue
let lastPlay=null;
function markPlayed(r){if(r.played==today())return;syncPlays(r,today());r.nxWas=r.nx||0;r.nx=0;lastPlay=r.id;save()}
function unPlay(r){r.plays=(r.plays||[]).slice(0,-1);r.played='';syncPlays(r);if(r.nxWas&&!r.nx)r.nx=r.nxWas;delete r.nxWas;if(lastPlay==r.id)lastPlay=null;save()}
const playedToday=r=>r.played==today();
// the play buttons, the same on the record sheet, under Pick and in Play next: off = outlined, on = lime with a tick
const playBtns=r=>`<div class="qact"><button class="chip${playedToday(r)?' on':''}" data-play="${esc(r.id)}" aria-pressed="${playedToday(r)}">${playedToday(r)?'✓ Played today':'Played today'}</button><button class="chip${r.nx?' on':''}" data-qt="${esc(r.id)}" aria-pressed="${!!r.nx}">${r.nx?'✓ In play next':'Add to play next'}</button>${r.played?`<button class="chip" data-unplay="${esc(r.id)}">Remove last play</button>`:''}</div>`;
const nPlays=r=>(r.plays||[]).length;
// reacquired: a record you owned before and bought again. Tap the chip on the full card to set or clear it
/* the catalogue strip: a small serial set into the top edge of each card: Discogs number, speed, country */
const CTY={'UK':'UK','US':'US','Europe':'EU','Germany':'DE','Netherlands':'NL','Sweden':'SE','France':'FR','Japan':'JP','Italy':'IT','Canada':'CA','Spain':'ES','Belgium':'BE','Australia':'AU','Norway':'NO','Denmark':'DK','Finland':'FI','Austria':'AT','Switzerland':'CH','Brazil':'BR','Jamaica':'JM','UK & Europe':'UK/EU','USA & Canada':'US/CA','Worldwide':'WW'};
function catTxt(r){const rid=ridOf(r);if(!/^\d+$/.test(rid))return '';const v=isVinyl(r)&&rpmOf(r),c=r.cty?CTY[r.cty]||r.cty.slice(0,3).toUpperCase():'';
  return ['R/'+rid,v?rpmTxt(v).replace(' rpm',''):'',c].filter(Boolean).join(' · ')}
const rqChip=r=>`<button class="loc rqc${r.rq?' on':''}" data-rq="${esc(r.id)}" aria-pressed="${!!r.rq}">${r.rq?'↻ Reacquired':'↻ Owned before?'}</button>`;
function recHTML(r,lead='',extra=''){
  // the text area is a real button (keyboard and screen readers); a selected record gets hatching behind its album art and coloured outlines.
  // On the Selected page, a record numbered for placing shows its number instead of the art
  const n=view=='fav'?qOrder.indexOf(r.id)+1:0;
  const art=n?`<span class="thumb qn" role="button" aria-label="Number ${n} to place. Tap to take it out">${n}</span>`:thumbHTML(r);
  const gone=view=='fav'&&selTab&&r.fav!=selTab;
  return `<div class="rec${r.fav?' sel':''}${r.fav>1?' sl'+r.fav:''}${n?' q':''}${gone?' gone':''}${r.rq?' rq':''}" data-id="${esc(r.id)}">${catTxt(r)?`<span class="cat" aria-hidden="true">${esc(catTxt(r))}</span>`:''}${lead||art}<button class="t" data-id="${esc(r.id)}"><b>${esc(r.title)}</b><span class="s">${esc(r.artist)}</span><span class="s">${metaHTML(r)}</span>${r.rq?'<span class="vh">Reacquired</span>':''}${noteHTML(r)}${extra}${lead?'':`<span class="tw">${tagHTML(r)}${liveTag(r)}</span>`}</button>${rcolHTML(r)}</div>`;
}
function matches(){
  const fo=view=='fav',w=fo?[]:qWords();  // Selected has no search, so a search on Records doesn't narrow it
  const m=recs.filter(r=>(fo?inSelTab(r)&&fmtOK(r,rf.cat)&&(rf.gen=='all'||gkey(r)==rf.gen):fMatch(r))&&w.every(x=>r.k.includes(x))).sort((a,b)=>(fo?0:a.da<b.da?1:a.da>b.da?-1:0)||(a.sk<b.sk?-1:a.sk>b.sk?1:0));
  // Records: newest added to Discogs first, records without a date at the end; the same date, and Selected, by artist
  // on the Selected page, placed records follow storage: location (in the Storage tab's order), section, then position;
  // records not placed come after, alphabetically
  if(fo){const li=new Map(locs.map((l,i)=>[l.id,i])),k=r=>placed(r)&&li.has(r.loc)?[li.get(r.loc),+r.section||0,+r.pos||0]:[1e9,0,0];
    m.sort((a,b)=>{const x=k(a),y=k(b);return x[0]-y[0]||x[1]-y[1]||x[2]-y[2]})}
  // on the Selected page, the records numbered for placing come first, 1, 2, 3...
  if(!fo||!qOrder.length)return m;
  const k=r=>{const i=qOrder.indexOf(r.id);return i<0?1e9:i};
  return m.map((r,i)=>[r,i]).sort((a,b)=>k(a[0])-k(b[0])||a[1]-b[1]).map(x=>x[0]);
}
/* Records filters: a full-screen page of chip groups. Several chips in one group mean either (LP or 7");
   the groups narrow each other down (LP and Jazz). The list behind follows every tap. Search works on top */
const FG=['pl','own','cat','rpm','gen','from','bpm','dec','lab','art'],FGN={pl:'Placement',own:'Ownership',cat:'Format',rpm:'Speed',gen:'Genre',from:'From',bpm:'Tempo',dec:'Decade',lab:'Label',art:'Artist'};
const ff={yr:'first'};FG.forEach(g=>ff[g]=new Set());
const fOn=()=>FG.reduce((n,g)=>n+ff[g].size,0);
const fClear=()=>FG.forEach(g=>ff[g].clear());
const fChanged=()=>{lim=100;if(view=='rec')render()};
const fToggle=(g,v)=>{ff[g].has(v)?ff[g].delete(v):ff[g].add(v);fChanged()};
const qWords=()=>fold(q).split(/\s+/).filter(Boolean);
// one label under its different Discogs spellings: case, punctuation, "(2)" numbering and a closing Records, Recordings, Music, Ltd or Inc don't count
const labKey=s=>fold(s).replace(/\s*\(\d+\)\s*$/,'').replace(/[.,'’]/g,'').replace(/\s+(records|recordings|music|ltd|inc)$/,'').replace(/\s+/g,' ').trim();
const labMemo=new Map();let labName={};
const labsOf=r=>{const s=r.label||'';let v=labMemo.get(s);if(!v){v=[...new Set(uniqList(s).split(', ').filter(Boolean).map(labKey).filter(Boolean))];labMemo.set(s,v)}return v};
// decade of first release (the pressing's year when that's unknown), or of this pressing
const decOf=r=>{const y=parseInt(ff.yr=='first'?origY(r)||r.year:r.year);return y>1800?[String(Math.floor(y/10)*10)]:[]};
const fVals=(r,g)=>g=='pl'?[placed(r)?r.loc:'none']:g=='own'?(r.rq?['rq']:[]):g=='cat'?[r.cat]:g=='rpm'?(rpmOf(r)?rpmOf(r).split('/'):[]):g=='gen'?[gkey(r)]
  :g=='bpm'?(binOf(r)>=0?[String(binOf(r))]:[]):g=='dec'?decOf(r):g=='from'?fromOf(r):g=='art'?[artKey(artName(r.artist))]:labsOf(r);
// artist names by key, built once per change in the collection
let anMemo=null,anAt='';const artNames=()=>{const at=recs.length+':'+artsVer;if(!anMemo||anAt!=at){anMemo=new Map();artGroups().forEach((o,k)=>anMemo.set(k,o.name));anAt=at}return anMemo};
// every place an artist is from, at every level, so "From: Long Island" also finds Amityville; kept per artist until the places change
let fromMemo=new Map(),fromAt='';
function fromOf(r){const at=Object.keys(plc.wd).length+':'+Object.keys(arts).length+':'+Object.keys(evt.f||{}).length;if(at!=fromAt){fromMemo=new Map();fromAt=at}
  const k=artKey(artName(r.artist));if(fromMemo.has(k))return fromMemo.get(k);
  const q=artPlace(k),v=q?(({ch,reg})=>[...ch,...reg])(plcChain(q)):[];fromMemo.set(k,v);return v}
const fOK=(r,g)=>!ff[g].size||fVals(r,g).some(v=>ff[g].has(v));
const fMatch=r=>FG.every(g=>fOK(r,g));
const fName=(g,v)=>g=='pl'?(v=='none'?'Not placed':L(v)?.name||'Removed location'):g=='own'?'Reacquired':g=='cat'?SHORT[v]||v:g=='rpm'?rpmTxt(v):g=='gen'?(v=='__none'?'No genre':v)
  :g=='bpm'?binName(BPMBINS[+v])+' BPM':g=='dec'?v+'s':g=='from'?(plc.wd[v]&&plc.wd[v].n||v):g=='art'?(artNames().get(v)||v):labName[v]||v;
// for every group: each value in the searched records, with [how many a tap would show given the other groups, how many in all]
function fStats(){
  const w=qWords(),base=recs.filter(r=>w.every(x=>r.k.includes(x))),st={},sp={};FG.forEach(g=>st[g]=new Map());let n=0;
  base.forEach(r=>{
    const ok=FG.map(g=>fOK(r,g)),bad=ok.filter(b=>!b).length;if(!bad)n++;
    FG.forEach((g,i)=>{const c=!bad||(bad==1&&!ok[i]);
      fVals(r,g).forEach(v=>{const a=st[g].get(v)||[0,0];a[0]+=c?1:0;a[1]++;st[g].set(v,a)})});
    uniqList(r.label).split(', ').forEach(x=>{const k=labKey(x);if(k)(sp[k]||(sp[k]={}))[x]=(sp[k][x]||0)+1});
  });
  for(const k in sp)labName[k]=Object.entries(sp[k]).sort((a,b)=>b[1]-a[1])[0][0].replace(/\s*\(\d+\)\s*$/,'');
  FG.forEach(g=>ff[g].forEach(v=>{if(!st[g].has(v))st[g].set(v,[0,0])}));
  return {st,n};
}
function fOrder(g,m){
  const ks=[...m.keys()],fix=a=>[...a.filter(k=>m.has(k)),...ks.filter(k=>!a.includes(k))];
  if(g=='pl')return fix(['none',...locs.map(l=>l.id)]);
  if(g=='cat')return fix(Object.keys(SHORT));
  if(g=='rpm')return fix(RPMS);
  if(g=='bpm'||g=='dec')return ks.sort((a,b)=>a-b);
  return ks.sort((a,b)=>(a=='__none')-(b=='__none')||m.get(b)[1]-m.get(a)[1]||fName(g,a).localeCompare(fName(g,b)));
}
const fChip=(g,v,c=[0,0])=>{const on=ff[g].has(v);return `<button class="chip${on?' on':''}${!on&&!c[0]?' z':''}" data-fltg="${g}" data-fltv="${esc(v)}" aria-pressed="${on}">${esc(fName(g,v))}<span class="fn">${c[0]}</span></button>`};
const fActHTML=()=>{const a=[];FG.forEach(g=>ff[g].forEach(v=>a.push(`<button class="chip" data-fltdel="${g}" data-fltv="${esc(v)}" aria-label="Remove the filter ${esc(fName(g,v))}">${esc(fName(g,v))} ×</button>`)));
  return a.length?`<div class="chips fact">${a.join('')}<button class="chip fca" data-fltclr="1">Clear all</button></div>`:''};
const fShow=n=>n?`Show ${n}`:'No matches';
const fDone=()=>{closeSheet();window.scrollTo(0,0)};
function filterPage(){
  sheetDraw=null;const body=$('#sheetbody');$('#sheet').classList.add('full');
  const {st,n}=fStats(),sc=sheetOpen?body.scrollTop:0;
  let h=`<div class="fpt"><b class="sht">Filters</b><button class="fx" id="fx" aria-label="Close filters">✕</button></div>`;
  FG.forEach(g=>{if(g=='art')return;let vs=fOrder(g,st[g]),more='';if(!vs.length)return;
    // From: one chip per name (Wikidata has two Essexes), no countries, the ten places most records come from
    if(g=='from'){const seenN=new Set();vs=vs.filter(v=>{if(ff.from.has(v))return true;if(plc.wd[v]&&plc.wd[v].co)return false;const nm=fName('from',v);if(seenN.has(nm))return false;seenN.add(nm);return true});vs=[...vs.slice(0,10),...vs.slice(10).filter(v=>ff.from.has(v))]}
    if(g=='lab'&&vs.length>8){vs=[...vs.slice(0,6),...vs.slice(6).filter(v=>ff.lab.has(v))];more=`<button class="chip" id="flab">All ${st.lab.size} labels ›</button>`}
    h+=`<label>${FGN[g]}${g=='dec'?`<span class="fyr" role="group" aria-label="Which year counts">${[['first','First released'],['press','Pressing']].map(([k,t])=>`<button class="${ff.yr==k?'on':''}" data-fyr="${k}" aria-pressed="${ff.yr==k}">${t}</button>`).join('')}</span>`:''}</label>
    <div class="chips fgr">${vs.map(v=>fChip(g,v,st[g].get(v))).join('')}${more}</div>`});
  h+=`<div class="fpf"><button class="btn" id="fclr">Clear</button><button class="btn pri" id="fgo">${fShow(n)}</button></div>`;
  body.innerHTML=h;showSheet();body.scrollTop=sc;
  body.querySelectorAll('[data-fltg]').forEach(b=>b.onclick=()=>{fToggle(b.dataset.fltg,b.dataset.fltv);filterPage()});
  body.querySelectorAll('[data-fyr]').forEach(b=>b.onclick=()=>{ff.yr=b.dataset.fyr;fChanged();filterPage()});
  if($('#flab'))$('#flab').onclick=labPage;
  $('#fx').onclick=closeSheet;$('#fgo').onclick=fDone;
  $('#fclr').onclick=()=>{fClear();fChanged();filterPage()};
}
// every label, with a search; tick as many as you like
function labPage(){
  const body=$('#sheetbody');let fq='';
  body.innerHTML=`<div class="fpt"><button class="fx" id="fbk" aria-label="Back to filters">‹</button><b class="sht">Label</b><button class="fx" id="fx" aria-label="Close filters">✕</button></div>
    <input type="search" id="flq" placeholder="Search labels" aria-label="Search labels" autocomplete="off" autocapitalize="off" enterkeyhint="search" style="margin-top:14px">
    <div id="fll"></div>
    <div class="fpf"><button class="btn" id="fclr">Clear labels</button><button class="btn pri" id="fgo"></button></div>`;
  body.scrollTop=0;
  const list=()=>{const {st,n}=fStats(),m=st.lab,w=fold(fq).trim();
    const vs=fOrder('lab',m).filter(v=>!w||fold(fName('lab',v)).includes(w));
    $('#fll').innerHTML=vs.length?vs.map(v=>{const on=ff.lab.has(v),c=m.get(v);return `<button class="flab${on?' on':''}${!on&&!c[0]?' z':''}" data-fltl="${esc(v)}" aria-pressed="${on}"><span class="fbox">${on?'✓':''}</span><span class="fl">${esc(fName('lab',v))}</span><span class="fn">${c[0]}</span></button>`}).join(''):'<p class="mute">No labels match.</p>';
    $('#fgo').textContent=fShow(n);
    $('#fll').querySelectorAll('[data-fltl]').forEach(b=>b.onclick=()=>{fToggle('lab',b.dataset.fltl);list()})};
  list();
  $('#flq').oninput=e=>{fq=e.target.value;list()};
  $('#flq').onkeydown=e=>{if(e.key=='Enter')e.target.blur()};
  $('#fbk').onclick=filterPage;$('#fx').onclick=closeSheet;$('#fgo').onclick=fDone;
  $('#fclr').onclick=()=>{ff.lab.clear();fChanged();list()};
}
/* placing several selected records at once: tap their art on the Selected page in the order they should stand,
   then choose where number 1 goes. The numbers last until you leave the Selected page. */
let qOrder=[];
// which selection the Selected page shows (0 is all of them); records moved out of the open selection stay listed until the tab changes
let selTab=0;const selKeep=new Set();
const inSelTab=r=>selTab?r.fav==selTab||selKeep.has(r.id):!!r.fav;
const selTabsHTML=()=>{const c=n=>recs.filter(r=>n?r.fav==n:r.fav).length;
  return `<div class="seg" role="tablist">${[0,1,2,3].map(n=>`<button class="${selTab==n?'on':''}${n?' c'+n:''}" data-st="${n}" role="tab" aria-selected="${selTab==n}" aria-label="${n?selName(n):'All selected'}, ${c(n)}">${n?`<span class="hs h${n}"></span>${SELN[n]} `:'All '}${c(n)}</button>`).join('')}</div>`};
// the open selection named, with a button that empties it; not on All
const sstripHTML=()=>{const n=selTab,c=n?recs.filter(r=>r.fav==n).length:0;if(!c)return '';
  return `<div class="sstrip c${n}"><span>${esc(selName(n))} · ${c} record${c==1?'':'s'}</span><button data-sempty="${n}" aria-label="Empty ${esc(selName(n))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3"/></svg>Empty</button></div>`};
// emptying asks first, and a note afterwards can put every record back
async function emptySel(n){
  const rs=recs.filter(r=>r.fav==n),c=rs.length;if(!c)return;
  if(!await ask(`Empty ${selName(n)}? Its ${c} record${c==1?'':'s'} leave${c==1?'s':''} the selection. Where they're stored, and everything else about them, stays as it is.`,`Empty ${selName(n)}`,true))return;
  const ids=new Set(rs.map(r=>r.id));rs.forEach(r=>r.fav=0);save();
  qOrder=qOrder.filter(id=>!ids.has(id));selKeep.clear();fillList();
  document.querySelectorAll('.toast.ut').forEach(t=>t.remove());
  const t=document.createElement('div');t.className='toast ut';t.setAttribute('role','status');
  t.innerHTML=`<span>Emptied ${esc(selName(n))}.</span><button>Undo</button>`;
  t.querySelector('button').onclick=()=>{recs.forEach(r=>{if(ids.has(r.id)&&!r.fav)r.fav=n});save();t.remove();if(view=='fav')fillList();else render()};
  document.body.appendChild(t);setTimeout(()=>t.remove(),8000);
}
function toggleQ(id){const i=qOrder.indexOf(id);if(i<0)qOrder.push(id);else qOrder.splice(i,1);fillList()}
function qbarHTML(){
  const n=qOrder.length;if(!n)return '';
  return `<div><span>${n} to place</span><button class="chip" data-qclr="1">Clear</button><button class="chip qp" data-qplace="1">Place</button></div>`;
}
/* the crate index: a thin rail at the right edge of Records. Ticks mark where each year you added records starts (the list
   runs newest first), a lime marker shows where you are; drag it to flick through the crate, with the month in a bubble */
let railM=[],railDrag=false;
const rail=(()=>{const e=document.createElement('div');e.id='rail';e.hidden=true;e.setAttribute('aria-hidden','true');e.innerHTML='<div class="rtk"></div><i class="rmk"></i><b class="rbub"></b>';document.body.appendChild(e);return e})();
const railDate=r=>{const d=r&&r.da||'';return d?`${MON[+d.slice(5,7)-1]||''} ${d.slice(0,4)}`:'No date'};
function railSet(m){if(view!='rec'||m.length<40){rail.hidden=true;return}railM=m;rail.hidden=false;
  const ys=[];let last=null;m.forEach((r,i)=>{const y=(r.da||'').slice(0,4);if(y!=last){ys.push([y,i]);last=y}});
  let lp=-1;  // a year whose label would crowd the one above keeps its tick but not its label
  rail.querySelector('.rtk').innerHTML=ys.map(([y,i])=>{const p=i/(m.length-1)*100,lab=lp<0||p-lp>=5;if(lab)lp=p;
    return `<span style="top:${p.toFixed(2)}%" data-y="${lab?(y?"'"+y.slice(2):'—'):''}"></span>`}).join('');railMark()}
function railCards(){return $('#list')?$('#list').querySelectorAll('.rec'):[]}
function railMark(){if(rail.hidden||railDrag)return;const c=railCards(),st=$('.stick'),top=st?st.getBoundingClientRect().bottom:0;let i=0;
  for(;i<c.length;i++)if(c[i].getBoundingClientRect().bottom>top+4)break;
  rail.querySelector('.rmk').style.top=(Math.min(i,railM.length-1)/Math.max(1,railM.length-1)*100)+'%'}
let railRaf=0;addEventListener('scroll',()=>{if(rail.hidden||railRaf)return;railRaf=requestAnimationFrame(()=>{railRaf=0;railMark()})},{passive:true});
{const go=e=>{const b=rail.getBoundingClientRect(),f=Math.max(0,Math.min(1,(e.clientY-b.top)/b.height)),n=railM.length,i=Math.round(f*(n-1));
    if(i>=lim-5){lim=Math.min(n,i+60);fillList()}
    const c=railCards()[i];if(c){const st=$('.stick'),h=st?st.offsetHeight:0;window.scrollTo(0,c.getBoundingClientRect().top+scrollY-h-12)}
    rail.querySelector('.rmk').style.top=(f*100)+'%';const bb=rail.querySelector('.rbub');bb.textContent=railDate(railM[i]);bb.style.top=(f*100)+'%'};
  rail.addEventListener('pointerdown',e=>{railDrag=true;rail.classList.add('drag');try{rail.setPointerCapture(e.pointerId)}catch(x){}go(e);e.preventDefault()});
  rail.addEventListener('pointermove',e=>{if(railDrag)go(e)});
  const end=()=>{if(!railDrag)return;railDrag=false;rail.classList.remove('drag');railMark()};rail.addEventListener('pointerup',end);rail.addEventListener('pointercancel',end)}
function fillList(){
  const m=matches();let mini='';
  if(q.trim()&&m.length)locs.forEach(l=>{
    const s=new Set(m.filter(r=>placed(r)&&r.loc==l.id).map(r=>r.section));
    if(s.size)mini+=`<div class="locname">${esc(l.name)}</div>`+diagramHTML(l,{hi:s,size:'mini'});
  });
  $('#mini').innerHTML=mini;
  if(view=='fav'){qOrder=qOrder.filter(id=>recs.some(r=>r.id==id&&r.fav&&(!selTab||r.fav==selTab)));if($('#stabs'))$('#stabs').innerHTML=selTabsHTML()+sstripHTML();$('#qbar').innerHTML=qbarHTML();$('#list').classList.toggle('qpad',qOrder.length>0)}
  $('#list').innerHTML=!recs.length?'<div class="empty">No records yet.<br>Open the Data tab to import your CSV.</div>':
    (view=='fav'&&!recs.some(r=>r.fav))?'<div class="empty">Nothing selected yet.<br>Long-press a record, or choose a selection on its card, to add it here.</div>':
    (view=='fav'&&!recs.some(inSelTab))?`<div class="empty">Nothing in ${esc(selName(selTab))} yet.<br>Long-press a record until it shows this hatching.</div>`:
    !m.length?`<div class="empty">No matches.${view=='rec'&&fOn()?'<br><button class="chip" data-fltclr="1" style="margin-top:12px">Clear filters</button>':''}</div>`:
    (railSet(m),'')+`<div class="count">${view=='fav'?m.length+' selected':fOn()||q.trim()?`${m.length} of ${recs.length} records`:`${m.length} record${m.length==1?'':'s'}`}</div>`+m.slice(0,lim).map(r=>recHTML(r)).join('')+(m.length>lim?`<button class="btn" data-more="1">Show more</button>`:'');
}
// to: a selection (0-3) from the full card; left out, a long-press steps to the next one, after C back to none
function toggleFav(id,to){
  const r=recs.find(x=>x.id==id);if(!r)return;
  const was=r.fav;r.fav=to==null?(r.fav+1)%4:to;if(r.fav==was)return;save();
  document.querySelectorAll('[data-fav]').forEach(b=>{if(b.dataset.fav==id){const on=+b.dataset.fs==r.fav;b.classList.toggle('on',on);b.setAttribute('aria-checked',String(on))}});
  // on the full card the selection control is the only sign
  document.querySelectorAll('.rec[data-id]').forEach(c=>{if(c.dataset.id!=id)return;c.classList.toggle('sel',!!r.fav);c.classList.remove('sl2','sl3');if(r.fav>1)c.classList.add('sl'+r.fav)});
  if(view=='fav'&&$('#list')){if(selTab&&was==selTab)selKeep.add(id);if(selTab||!r.fav||qOrder.includes(id))fillList()}
}
// after a long-press: a short note and one to three pulses (a longer buzz for none) say where it landed
function selNote(id){
  const r=recs.find(x=>x.id==id);if(!r)return;
  try{navigator.vibrate&&navigator.vibrate([[60],[15],[15,70,15],[15,70,15,70,15]][r.fav])}catch(e){}
  document.querySelectorAll('.toast.st').forEach(t=>t.remove());
  const t=document.createElement('div');t.className='toast st';t.setAttribute('role','status');t.textContent=selName(r.fav);
  document.body.appendChild(t);setTimeout(()=>t.remove(),1500);
}

// page headings in Japanese, with the English name as a small tag on the right; the bottom tabs stay in English
const JA={Records:'レコード',Storage:'収納',Selected:'選択',Explore:'探索',Data:'データ'};
/* changing page, the title decodes: katakana and letters flicker for a quarter of a second and settle from the left */
let hLast='',hRun=0;
const still=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const KANA='アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワン',LAT='ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/#';
function hScramble(){const run=++hRun,ja=$('#h .ja'),en=$('#h .en');if(!ja||!en)return;const A=ja.textContent,B=en.textContent,N=9;let f=0;
  const mix=(t,set,k)=>[...t].map((c,i)=>c==' '||c=='/'||i<k?c:set[Math.random()*set.length|0]).join('');
  const step=()=>{if(run!=hRun)return;f++;const done=f>=N;ja.textContent=done?A:mix(A,KANA,Math.floor(A.length*f/N));en.textContent=done?B:mix(B,LAT,Math.floor(B.length*f/N));if(!done)setTimeout(step,28)};step()}
const scanOn=()=>{try{return KV.getItem('vinylScan')!='0'}catch(e){return true}},scanApply=()=>document.documentElement.classList.toggle('noscan',!scanOn());scanApply();
const setH=en=>{$('#h').innerHTML=`<span class="ja" lang="ja">${JA[en]||esc(en)}</span><span class="en">// ${esc(en.toUpperCase())}</span>`;
  if(en!=hLast){const first=!hLast;hLast=en;if(!first&&!matchMedia('(prefers-reduced-motion: reduce)').matches)hScramble()}else hRun++};

function degauss(fn){const h=document.documentElement;if(still()){fn();return}h.classList.remove('dgs');void h.offsetWidth;h.classList.add('dgs');setTimeout(fn,150);setTimeout(()=>h.classList.remove('dgs'),480)}
/* the hidden switch: tap the Japanese page title to flip light and dark; hold it to follow the phone again */
function themeSet(t){const r=document.documentElement;if(t)r.dataset.theme=t;else delete r.dataset.theme;
  try{t?localStorage.setItem('crateTheme',t):localStorage.removeItem('crateTheme')}catch(e){}
  const c=getComputedStyle(r).getPropertyValue('--bg').trim()||'#050505';document.querySelectorAll('meta[name=theme-color]').forEach(m=>m.content=c);
  render()}
const themeNow=()=>document.documentElement.dataset.theme||(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark');
{let hold=0,held=false;const h=$('#h');
  h.addEventListener('pointerdown',e=>{if(!e.target.closest('.ja'))return;held=false;clearTimeout(hold);hold=setTimeout(()=>{held=true;degauss(()=>themeSet(null));toast('Following the phone’s light or dark mode')},650)});
  const stop=()=>clearTimeout(hold);h.addEventListener('pointerup',stop);h.addEventListener('pointercancel',stop);h.addEventListener('pointerleave',stop);
  h.addEventListener('click',e=>{if(!e.target.closest('.ja'))return;if(held){held=false;return}const t=themeNow()=='light'?'dark':'light';degauss(()=>themeSet(t))});
  h.addEventListener('contextmenu',e=>{if(e.target.closest('.ja'))e.preventDefault()})}
{const t=document.documentElement.dataset.theme;if(t){const c=getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();document.querySelectorAll('meta[name=theme-color]').forEach(m=>m.content=c)}}
/* the phone's back button steps back through pages (the bottom tabs, Explore's tabs, Lab's pages and games) instead of closing the app.
   Each page change adds a step; at the first page, one back press asks, and a second one within a few seconds closes the app */
let navKeyLast=null,navRestoring=false,exitArmed=false;
const navState=()=>({v:view,ex:exTab,gm:grMode});
const navKeyOf=st=>st.v+(st.v=='ex'?'|'+st.ex+(st.ex=='graph'?'|'+st.gm:''):'');
const navKey=()=>navKeyOf(navState());
function navNote(){const k=navKey();if(k==navKeyLast)return;
  if(navKeyLast!==null&&!navRestoring)try{history.pushState(navState(),'')}catch(e){}else try{if(!history.state||!history.state.sheet)history.replaceState(navState(),'')}catch(e){}
  navKeyLast=k}
/* changing tab: the page collapses to a bright line and the next one opens from it, like an old TV changing channel */
let chgBusy=false;
function chgTo(fn){const a=$('#app');if(still()||chgBusy||!a){fn();return}chgBusy=true;
  const org=()=>{a.style.transformOrigin=`50% ${Math.max(0,scrollY+innerHeight/2-(a.getBoundingClientRect().top+scrollY))}px`};
  org();a.classList.add('chg-out');
  setTimeout(()=>{a.classList.remove('chg-out');fn();org();a.classList.add('chg-in');setTimeout(()=>{a.classList.remove('chg-in');a.style.transformOrigin='';chgBusy=false},170)},90)}
function render(){
  navNote();rail.hidden=true;
  document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('on',b.dataset.v==view));
  const app=$('#app');
  if(view=='rec'||view=='fav'){
    const fo=view=='fav';
    setH(fo?'Selected':'Records');
    const qIn=`<input type="search" id="q" placeholder="Search" aria-label="Search artist, title, label or notes" value="${esc(q)}" autocomplete="off" autocapitalize="off" enterkeyhint="search">`,nf=fOn();
    app.innerHTML=`<div class="stick">${fo?`<div id="stabs"></div>${filterSel('fc','fg',rf,recs.filter(inSelTab))}`:
      `<div class="frow">${qIn}<button class="chip fbtn${nf?' on':''}" data-fltopen="1" aria-label="Filters${nf?`, ${nf} in use`:''}">Filter${nf?`<i>${nf}</i>`:''}</button></div>${fActHTML()}`}</div>
    <div id="list"></div><div id="mini"></div>${fo?'<div class="qbar" id="qbar"></div>':''}`;
    fillList();
    if(!fo){$('#q').oninput=e=>{q=e.target.value;lim=100;fillList()};
      $('#q').onkeydown=e=>{if(e.key=='Enter')e.target.blur()}}
    if(fo){$('#fc').onchange=e=>{rf.cat=e.target.value;lim=100;fillList()};
      $('#fg').onchange=e=>{rf.gen=e.target.value;lim=100;fillList()}}
  }else if(view=='shelf'){
    setH('Storage');
    if(!L(selLoc))selLoc=locs[0]?.id;
    const l=L(selLoc);let h='';
    if(locs.length>1)h+=`<div class="chips">${locs.map(x=>`<button class="chip${x.id==selLoc?' on':''}" data-l="${esc(x.id)}">${esc(x.name)}</button>`).join('')}</div>`;
    if(l){
      if(single(l))selSec=1;
      h+=diagramHTML(l,{sel:selSec});
      if(selSec){const a=inSlot(l.id,selSec);
        h+=`<p class="mute">${esc(single(l)?l.name:slotLabel(l,selSec))}${single(l)?'':l.mode=='drawers'?', front to back':', left to right'}: ${a.length}${l.cap?' of '+l.cap:''} records${a.length?` · <span style="color:var(--hl-t)">hold ${single(l)?'it':'the section'} to look inside</span>`:''}</p>`+
        (a.length?a.slice(0,lim).map(r=>recHTML(r)).join('')+(a.length>lim?'<button class="btn" data-more="1">Show more</button>':''):'<div class="empty">Nothing here yet.</div>');
      }else{
        const all=recs.filter(r=>r.loc===l.id&&r.section).sort((a,b)=>a.section-b.section||a.pos-b.pos);
        h+=`<p class="mute">${l.mode=='units'?`Shelves are numbered from the top, ${l.rows} per unit, drawn to scale at ${l.w} × ${l.h} × ${l.d} cm each. Tap a shelf to see only its records.`:l.mode=='drawers'?`Drawers are numbered along each row from the top left, drawn to scale at ${l.w} × ${l.h} × ${l.d} cm each. Tap a drawer to pull it out and see its records; #1 is at the front.`:'Sections are numbered along each row, starting at the top left. Tap a section to see only its records.'}</p>
        <div class="count">${all.length} record${all.length==1?'':'s'} in ${esc(l.name)}</div>`+
        (all.length?all.slice(0,lim).map(r=>recHTML(r)).join('')+(all.length>lim?'<button class="btn" data-more="1">Show more</button>':''):'<div class="empty">Nothing here yet.</div>');
      }
    }else h='<div class="empty">No storage locations yet.</div>';
    h+=`<details class="more locs"${l?'':' open'}><summary>Edit storage locations</summary>`+locs.map(x=>`<button class="rec" data-el="${esc(x.id)}"><div class="t"><b>${esc(x.name)}</b><span class="s">${single(x)?'One compartment':x.mode=='units'?`${x.cols*stk(x)} units × ${x.rows} shelves · ${x.w} × ${x.h} × ${x.d} cm`:x.mode=='drawers'?`${x.cols} × ${x.rows} drawers · ${x.w} × ${x.h} × ${x.d} cm`:`${x.cols} × ${x.rows} sections`}${x.cap?`, ${x.cap} per ${single(x)?'case':unitOf(x)}`:''}</span></div><span class="tag">Edit</span></button>`).join('')+
      `<button class="btn" id="addloc">Add storage location</button></details>`;
    app.innerHTML=h;
    $('#addloc').onclick=()=>locSheet(null);
  }else if(view=='ex')exploreView();
  else dataView();
}

/* album covers: MusicBrainz id lookup + Cover Art Archive image */
let cov={};try{cov=JSON.parse(KV.getItem('vinylCov')||'{}')}catch(e){cov={}}
const saveCov=()=>{try{KV.setItem('vinylCov',JSON.stringify(cov))}catch(e){}};
const covOn=()=>{try{return KV.getItem('vinylCoverOff')!='1'}catch(e){return true}};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const MB='https://musicbrainz.org/ws/2/',relURL=m=>`https://coverartarchive.org/release/${m}/front-250`,rgURL=g=>`https://coverartarchive.org/release-group/${g}/front-250`;
let lastMB=0;
async function mb(path,tries=0){
  // reserve the next slot before waiting, so callers running at the same time (covers and original years) queue up instead of firing together
  const at=Math.max(lastMB+1100,Date.now());lastMB=at;
  if(at>Date.now())await sleep(at-Date.now());
  let r;try{r=await fetch(MB+path+(path.includes('?')?'&':'?')+'fmt=json',{headers:{Accept:'application/json'}})}catch(e){throw 'net'}
  if(r.status==404)return {};
  // "busy" (503) is common: everyone slows down, 2, 4, 8 then 16 seconds, before giving up
  if((r.status==503||r.status==429)&&tries<4){lastMB=Math.max(lastMB,Date.now()+2000*2**tries);return mb(path,tries+1)}
  if(!r.ok)throw 'busy';
  return r.json();
}
// the MusicBrainz release linked to a Discogs release. Covers, original years and tempos all start here, and MusicBrainz
// allows about one request a second, so a found link is kept on this phone (a missing one only until the app is closed)
let mbRel={};try{mbRel=JSON.parse(KV.getItem('vinylMbRel')||'{}')}catch(e){mbRel={}}
const mbMiss=new Set();
async function mbRelease(rid){
  if(mbRel[rid])return mbRel[rid];if(mbMiss.has(rid))return null;
  const j=await mb(`url?resource=${encodeURIComponent('https://www.discogs.com/release/'+rid)}&inc=release-rels`);
  const m=(j.relations||[]).map(x=>x.release&&x.release.id).find(Boolean)||null;
  if(m){mbRel[rid]=m;try{KV.setItem('vinylMbRel',JSON.stringify(mbRel))}catch(e){}}else mbMiss.add(rid);
  return m;
}
const imgOK=u=>new Promise(res=>{const i=new Image();i.crossOrigin='anonymous';const t=setTimeout(()=>{i.src='';res(false)},12000);i.onload=()=>{clearTimeout(t);res(true)};i.onerror=()=>{clearTimeout(t);res(false)};i.src=u});
async function findCover(r){
  const rid=ridOf(r);let m=null,m2=null,g=null;
  if(/^\d+$/.test(rid)){
    m=await mbRelease(rid);
    if(m&&await imgOK(relURL(m)))return {u:relURL(m)};
  }
  const q=`artist:"${r.artist.replace(/"/g,' ')}" AND release:"${r.title.replace(/"/g,' ')}"`;
  const j=await mb(`release/?query=${encodeURIComponent(q)}&limit=5`);
  const x=(j.releases||[]).find(y=>(y.score||0)>=90);
  if(x){m2=x.id;g=x['release-group']&&x['release-group'].id}
  if(m2&&m2!==m&&await imgOK(relURL(m2)))return {u:relURL(m2)};
  if(g&&await imgOK(rgURL(g)))return {u:rgURL(g)};
  return null;
}
const covQueue=[],covQueued=new Set();let covBusy=false;
function haveCov(rid){const c=cov[rid];return !!c&&(!!c.u||Date.now()-c.n<30*864e5)}
function paintCover(rid){
  const c=cov[rid];if(!c||!c.u)return;
  document.querySelectorAll('.thumb[data-cv]').forEach(el=>{if(el.dataset.cv!==rid||el.querySelector('.cv'))return;
    const i=document.createElement('img'),big=el.classList.contains('big');i.className='cv';i.alt='';i.crossOrigin='anonymous';
    // the big cover on the record sheet uses the 500 px image, falling back to the 250 px one
    i.src=big?c.u.replace(/\/front-250$/,'/front-500'):c.u;i.onerror=()=>{if(big&&i.src!=c.u)i.src=c.u;else i.remove()};el.appendChild(i)});
}
async function covPump(){
  if(covBusy)return;covBusy=true;
  while(covQueue.length&&covOn()){
    const rid=covQueue.pop();covQueued.delete(rid);
    if(haveCov(rid))continue;
    const r=recs.find(x=>ridOf(x)==rid);if(!r)continue;
    try{const res=await findCover(r);cov[rid]=res||{n:Date.now()};saveCov();paintCover(rid)}
    catch(e){
      covQueue.length=0;covQueued.clear();
      setTimeout(()=>{document.querySelectorAll('.thumb[data-cv]').forEach(el=>delete el.dataset.seen);covScan()},e=='net'?30000:8000);
      break;
    }
  }
  covBusy=false;
}
const covIO='IntersectionObserver' in window?new IntersectionObserver(es=>es.forEach(en=>{
  if(!en.isIntersecting)return;covIO.unobserve(en.target);
  const rid=en.target.dataset.cv;if(!rid||haveCov(rid)||covQueued.has(rid))return;
  covQueued.add(rid);covQueue.push(rid);covPump()}),{rootMargin:'200px'}):null;
function covScan(){if(!covIO||!covOn())return;document.querySelectorAll('.thumb[data-cv]:not([data-seen])').forEach(el=>{el.dataset.seen='1';covIO.observe(el)})}
async function covDiag(){
  const r=recs.find(x=>/^\d+$/.test(ridOf(x)));if(!r)return 'Import some records first.';
  const out=[];
  // asks MusicBrainz again rather than trusting a saved link, so the test really reaches the site
  try{const id=ridOf(r);delete mbRel[id];mbMiss.delete(id);const m=await mbRelease(id);
    out.push('MusicBrainz reachable'+(m?', release found':', release not linked to Discogs (will search by name)'));
    if(m)out.push('image '+(await imgOK(relURL(m))?'loaded':'not available for this release'));
  }catch(e){out.push(e=='net'?'MusicBrainz not reachable (offline or blocked)':'MusicBrainz is busy, try again in a minute')}
  const n=Object.values(cov).filter(c=>c.u).length;
  return `Test on "${r.title}": ${out.join('; ')}. Covers saved so far: ${n}.`;
}
new MutationObserver(()=>covScan()).observe(document.getElementById('app'),{childList:true,subtree:true});

/* the three lookups (original years, Discogs details, tempos) share one runner: the button starts and pauses it; it waits and
   retries when a service asks it to slow down, saves as it goes, and keeps the screen on while it works */
function jobRunner(o){
  const st=o.st;
  const ui=()=>{const e=document.getElementById(o.prog);if(e)e.textContent=o.text();const b=document.getElementById(o.btn);if(b)b.textContent=st.run?'Pause':o.label;lkRefresh()};
  const saveAll=()=>{save();if(o.saveMore)o.saveMore()};
  async function run(){
    if(st.run){st.stop=true;st.msg='Pausing...';ui();return}
    const todo=o.todo();Object.assign(st,{run:true,stop:false,done:0,total:todo.length,found:0,msg:todo.length?'Keep the app open.':'Nothing left to look up.'});
    let lock=null;try{lock=await navigator.wakeLock.request('screen')}catch(e){}
    ui();let since=0;
    for(const r of todo){
      if(st.stop)break;
      let res,ok=false,tries=0;
      while(true){
        try{res=await o.work(r);ok=true;break}
        catch(e){
          if((e=='rate'||e=='busy')&&++tries<o.tries){if(o.slowMsg){st.msg=o.slowMsg;ui()}await sleep(o.wait);if(o.slowMsg)st.msg='Keep the app open.';continue}
          st.msg=e=='net'?o.netMsg:e=='auth'&&o.authMsg?o.authMsg:o.busyMsg;st.stop=true;break}
      }
      if(!ok)break;
      if(o.apply(r,res))st.found++;
      st.done++;if(++since>=o.every){saveAll();since=0}
      ui();
    }
    saveAll();
    if(!st.msg||st.msg=='Keep the app open.'||st.msg=='Pausing...')st.msg=st.stop?'Paused. Press the button to resume.':'Done.';
    st.run=false;st.stop=false;try{lock&&lock.release()}catch(e){}
    ui();o.after();
  }
  return run;
}

/* Tidal: the album on Tidal, from MusicBrainz's links. Your pressing rarely has one, so every release of the same
   album (release group) is checked; the first Tidal album link wins. Without a link the cover button searches Tidal */
let td={f:{},n:{}};try{Object.assign(td,JSON.parse(KV.getItem('vinylTidal')||'{}'))}catch(e){}
const saveTd=()=>{try{KV.setItem('vinylTidal',JSON.stringify(td))}catch(e){}};
const tdLinked=()=>{const ids=new Set(recs.map(ridOf));return Object.keys(td.f).filter(k=>ids.has(k)).length};
const tdState={run:false,stop:false,done:0,total:0,found:0,msg:''},tdRG={};
const tdDone=rid=>!!td.f[rid]||(td.n[rid]&&Date.now()-td.n[rid]<60*864e5);
// likely hits first: MusicBrainz's Tidal links are mostly on albums, so albums go before singles and compilations; then
// releases already matched on MusicBrainz (fewer requests), records you've selected, played or queued, artists you have
// many records by, and newer releases before very old pressings. Records with the same score keep the collection's order
function tdScore(r,per){const t=fmtToks(r.fmt),k=artKey(artName(r.artist));let v=0;
  if(((r.cat=='lp'&&!is12(r))||r.cat=='cd')&&!t.some(x=>/^(Single|EP|Maxi-Single|Mini-Album)$/.test(x)))v+=4;if(isVarious(k)||t.includes('Compilation'))v-=3;
  if(mbRel[ridOf(r)])v+=2;if(r.fav||r.played||r.nx)v+=2;if((per.get(k)||0)>=3)v+=1;
  const y=effY(r);if(y>=1990)v+=1;else if(y&&y<1970)v-=1;return v}
function tdTodo(){const seen=new Set(),out=[],per=new Map();recs.forEach(r=>{const k=artKey(artName(r.artist));per.set(k,(per.get(k)||0)+1)});
  recs.forEach(r=>{const rid=ridOf(r);if(seen.has(rid))return;seen.add(rid);if(!tdDone(rid))out.push(r)});
  const sc=new Map(out.map((r,i)=>[r,[tdScore(r,per),i]]));return out.sort((a,b)=>sc.get(b)[0]-sc.get(a)[0]||sc.get(a)[1]-sc.get(b)[1])}
const tdPick=rels=>{for(const x of rels)for(const l of (x.relations||[])){const m=((l.url||{}).resource||'').match(/tidal\.com\/(?:browse\/)?album\/(\d+)/);if(m)return m[1]}return ''};
async function findTidal(r){
  const rid=ridOf(r);let g=null;
  if(/^\d+$/.test(rid)){const m=await mbRelease(rid);
    if(m){const k=await mb(`release/${m}?inc=release-groups+url-rels`);const t=tdPick([k]);if(t)return t;g=(k['release-group']||{}).id}}
  if(!g){const q=`artist:"${artName(r.artist).replace(/"/g,' ')}" AND releasegroup:"${r.title.replace(/"/g,' ')}"`;
    const j=await mb(`release-group/?query=${encodeURIComponent(q)}&limit=5`);const x=(j['release-groups']||[]).find(y=>(y.score||0)>=90);g=x&&x.id}
  if(!g)return '';if(g in tdRG)return tdRG[g];
  const j=await mb(`release?release-group=${g}&inc=url-rels&limit=100`);return tdRG[g]=tdPick(j.releases||[]);
}
const tdText=()=>{const ids=new Set(recs.map(ridOf)),have=[...ids].filter(k=>td.f[k]).length;
  return `${have} of ${ids.size} releases have a Tidal link.`+(tdState.run?` Working: ${tdState.done} of ${tdState.total} looked up this run, ${tdState.found} found.`:'')+(tdState.msg?' '+tdState.msg:'')};
const tdRun=jobRunner({st:tdState,todo:tdTodo,text:tdText,prog:'tdprog',btn:'tdb',label:'Fetch Tidal links',
  work:findTidal,tries:3,wait:15000,every:20,saveMore:saveTd,
  netMsg:'Could not reach MusicBrainz. Resume when you are online.',busyMsg:'MusicBrainz is busy. Resume in a few minutes.',
  apply:(r,t)=>{const rid=ridOf(r);if(t){td.f[rid]=t;delete td.n[rid];return true}td.n[rid]=Date.now();return false},
  after:()=>{}});
const tidalURL=r=>`https://tidal.com/album/${encodeURIComponent(td.f[ridOf(r)])}`;
/* Tidal links from a list of albums: a CSV with a title, an artist and a Tidal album link or id, like the liked albums
   Soundiiz exports from Tidal. Each album is matched to your records by artist and title, loosely: case, accents, "The",
   spacing, brackets like "(Deluxe Edition)" and endings like "- 2011 Remaster" or "- EP" don't count. A match gets the Tidal button, and
   these links replace ones the lookup found, since they're the versions you chose on Tidal */
const tdTitle=t=>fold(t).replace(/\s*[\(\[][^\)\]]*[\)\]]/g,' ').replace(/\s+-\s+.*(remaster|edition|version|deluxe|anniversary|expanded|mono|stereo|live|mix).*$/,'')
  .replace(/\s+-\s+(ep|single)\s*$/,'')
  .replace(/&/g,' and ').replace(/[^a-z0-9]+/g,' ').trim().replace(/^the /,'').replace(/ /g,'');  // spacing doesn't count: "Demo Vectors" is "Demovectors" 
function tdImport(txt,dry){const rows=parseCSV(txt);if(rows.length<2)return null;
  const h=rows[0].map(x=>x.replace(/^\uFEFF/,'').trim().toLowerCase()),col=(...n)=>h.findIndex(x=>n.includes(x));
  const ct=col('title','album','album title','name'),ca=col('artist','artists','album artist'),cu=col('url','link','tidal url'),ci=col('albumid','album id','tidal id','id');
  if(ct<0||ca<0||(cu<0&&ci<0))return null;
  const byKey=new Map(),byTitle=new Map();
  recs.forEach(r=>{const t=tdTitle(r.title),a=akey(artName(r.artist));if(!t)return;
    const k=a+'|'+t;if(!byKey.has(k))byKey.set(k,[]);byKey.get(k).push(r);
    if(isVarious(artKey(artName(r.artist)))){if(!byTitle.has(t))byTitle.set(t,[]);byTitle.get(t).push(r)}});
  const vt=new Map();rows.slice(1).forEach(x=>{if(/^various( artists)?$/i.test((x[ca]||'').trim())){const t=tdTitle(x[ct]||'');vt.set(t,(vt.get(t)||0)+1)}});
  let albums=0,hit=0;const got=new Set();
  rows.slice(1).forEach(x=>{const u=(cu>=0&&x[cu])||'',m=u.match(/album\/(\d+)/),id=m?m[1]:/^\d+$/.test((ci>=0&&x[ci]||'').trim())?x[ci].trim():'';
    if(!id)return;albums++;const t=tdTitle(x[ct]||''),ar=x[ca]||'';if(!t)return;
    // the whole artist credit, then its first name ("A, B" or "A & B"), then a compilation by title alone
    const tries=[akey(ar),akey(ar.split(/\s*(?:,|&| feat\.? | featuring | and )\s*/i)[0])];
    let rs=null;for(const a of tries){rs=byKey.get(a+'|'+t);if(rs)break}
    // compilations by title alone only for longer titles that appear once in the file (there are many "Rap Attack"s)
    if(!rs&&/^various( artists)?$/i.test(ar.trim())&&t.length>=12&&vt.get(t)==1)rs=byTitle.get(t);
    if(!rs)return;hit++;rs.forEach(r=>{const rid=ridOf(r);got.add(rid);if(!dry){td.f[rid]=id;delete td.n[rid]}})});
  if(!dry&&got.size)saveTd();
  return {albums,hit,recs:got.size}}
const TD_IC='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l3 3-3 3-3-3zM12 6l3 3-3 3-3-3zM18 6l3 3-3 3-3-3zM12 12l3 3-3 3-3-3z"/></svg>';

/* original release year: MusicBrainz release group, first release date */
let oyNone={};try{oyNone=JSON.parse(KV.getItem('vinylOyNone')||'{}')}catch(e){oyNone={}}
const saveOyNone=()=>{try{KV.setItem('vinylOyNone',JSON.stringify(oyNone))}catch(e){}};
const oyState={run:false,stop:false,done:0,total:0,found:0,msg:''};
function oyTodo(){const seen=new Set(),out=[];
  const has=new Set();recs.forEach(r=>{if(oyOK(r.oy))has.add(ridOf(r))});
  recs.forEach(r=>{const rid=ridOf(r);if(seen.has(rid))return;seen.add(rid);
    if(has.has(rid))return;
    if(oyNone[rid]&&Date.now()-oyNone[rid]<30*864e5)return;out.push(r)});return out}
async function findOrig(r){
  const rid=ridOf(r),yr=parseInt(r.year);let d='';
  const ok=v=>oyOK(v)&&!(yr>=1000&&+v.slice(0,4)>yr+1);
  if(/^\d+$/.test(rid)){
    const m=await mbRelease(rid);
    if(m){const k=await mb(`release/${m}?inc=release-groups`);d=(k['release-group']||{})['first-release-date']||'';if(ok(d))return d}
  }
  const q=`artist:"${r.artist.replace(/"/g,' ')}" AND releasegroup:"${r.title.replace(/"/g,' ')}"`;
  const j=await mb(`release-group/?query=${encodeURIComponent(q)}&limit=5`);
  const x=(j['release-groups']||[]).find(y=>(y.score||0)>=90&&ok(y['first-release-date']));
  return x?x['first-release-date']:'';
}
const oyText=()=>{const have=recs.filter(r=>oyOK(r.oy)).length;
  return `${have} of ${recs.length} records have an original year.`+(oyState.run?` Working: ${oyState.done} of ${oyState.total} looked up this run, ${oyState.found} found.`:'')+(oyState.msg?' '+oyState.msg:'')};
const oyRun=jobRunner({st:oyState,todo:oyTodo,text:oyText,prog:'oyprog',btn:'oyb',label:'Fetch original years',
  work:findOrig,tries:3,wait:15000,every:20,saveMore:saveOyNone,
  netMsg:'Could not reach MusicBrainz. Resume when you are online.',busyMsg:'MusicBrainz is busy. Resume in a few minutes.',
  apply:(r,d)=>{const rid=ridOf(r);if(d){recs.forEach(x=>{if(ridOf(x)==rid)x.oy=d});delete oyNone[rid];return true}oyNone[rid]=Date.now();return false},
  after:()=>{if(view=='rec'||view=='fav'||view=='ex')render()}});

/* details from Discogs: exact speed, genres, styles and country, from the public release API (no account needed, 25 requests a minute) */
const dgState={run:false,stop:false,done:0,total:0,found:0,msg:''};
/* Discogs has asked apps to sign in since December 2026: your own personal access token, pasted under Data → Lookups →
   Details from Discogs. It's kept on this phone only (never in a backup, never shared) and sent only to Discogs. Signed in,
   Discogs allows 60 requests a minute; this stays under it */
const dgTok=()=>{try{return KV.getItem('vinylDgToken')||''}catch(e){return ''}};
const dgHdr=()=>{const t=dgTok();return t?{Authorization:'Discogs token='+t}:{}};
let lastDG=0;
async function dgFetch(rid){
  const at=Math.max(lastDG+(dgTok()?1100:2500),Date.now());lastDG=at;if(at>Date.now())await sleep(at-Date.now());
  let r;try{r=await fetch('https://api.discogs.com/releases/'+rid,{headers:dgHdr()})}catch(e){throw 'net'}
  if(r.status==401||r.status==403)throw 'auth';
  if(r.status==404)return null;
  if(r.status==429)throw 'rate';
  if(!r.ok)throw 'busy';
  const j=await r.json(),rpm=new Set();
  (j.formats||[]).forEach(f=>(f.descriptions||[]).forEach(d=>{const m=d.match(/^(\d+)\s*(⅓|1\/3)?\s*RPM$/i);if(m)rpm.add(m[1])}));
  const tl=(j.tracklist||[]).filter(t=>(t.type_||'track')=='track'&&t.title)
    .map(t=>{const o={p:t.position||'',t:t.title},a=t.artists&&t.artists[0]?t.artists[0].name.replace(/\s*\(\d+\)$/,'').replace(/\*$/,''):'';
      if(a)o.a=a;if(/^\d+:\d\d(:\d\d)?$/.test(t.duration||''))o.d=t.duration;return o});  // a: the track's own artist; d: its length
  // credits: p produced, r remixed, f featuring; [kind, Discogs artist id, name], each person once per kind
  const cr=[],seen=new Set(),vid=(j.formats||[]).some(f=>/dvd|blu-ray|vhs|video/i.test(f.name||''));  // a film's producers didn't make the music
  [...(j.extraartists||[]),...(j.tracklist||[]).flatMap(t=>t.extraartists||[])].forEach(x=>{
    // not film, video or tour producers, executives or A&R: the people who made the music
    const ro=x.role||'',music=!vid&&!/video|film|dvd|concert|tour|photo|executive|a&r|sleeve|art direction|design|line producer|supervis|post.?produc|production manag|management/i.test(ro);
    const k=!music?'':/remix/i.test(ro)?'r':/produc/i.test(ro)?'p':/featuring/i.test(ro)?'f':'';
    if(!k||!x.name||!x.id)return;const key=k+x.id;if(seen.has(key))return;seen.add(key);cr.push([k,x.id,x.name.replace(/\s*\(\d+\)\s*$/,'').replace(/\*$/,'')])});
  return {rpmX:RPMS.filter(x=>rpm.has(x)).join('/'),dg:j.genres||[],ds:j.styles||[],cty:j.country||'',tl,cr:cr.slice(0,24)};
}
function dgTodo(){
  const seen=new Set(),out=[];
  recs.forEach(r=>{const rid=ridOf(r);if(seen.has(rid)||!/^\d+$/.test(rid))return;seen.add(rid);if(!r.dd||!r.crd||!r.tld)out.push(r)});
  const rank=r=>isVinyl(r)?(rpmOf(r)?1:0):2;
  return out.sort((a,b)=>rank(a)-rank(b));
}
const dgText=()=>{
  const v=recs.filter(isVinyl),sure=v.filter(rpmOf).length,ex=v.filter(r=>r.rpmX).length,left=dgTodo().length;
  const cd=new Set(recs.filter(r=>r.crd).map(ridOf)).size,wc=new Set(recs.filter(r=>r.cr).map(ridOf)).size,tk=new Set(recs.filter(r=>r.tld&&r.tl&&r.tl.length).map(ridOf)).size;
  return `Speed known for ${sure} of ${v.length} vinyl records${ex?`, ${ex} of them checked on Discogs`:''}.${cd?` Credits read for ${cd} releases, ${wc} with a producer, remixer or featured artist.`:''}${tk?` Tracklists for ${tk} releases.`:''} ${left?`${left} release${left==1?'':'s'} not looked up yet (about ${Math.max(1,Math.round(left*(dgTok()?1.1:2.5)/60))} min).`:'Every release has been looked up.'}`+
    (dgTok()?'':' Without a Discogs token only tracklists from MusicBrainz can be fetched.')+(dgState.run?` Working: ${dgState.done} of ${dgState.total} this run.`:'')+(dgState.msg?' '+dgState.msg:'')};
const dgRun=jobRunner({st:dgState,todo:dgTodo,text:dgText,prog:'dgprog',btn:'dgb',label:'Fetch details from Discogs',
  // a release that only lacks its tracklist tries MusicBrainz first, which saves Discogs requests; without a token,
  // releases that need Discogs are left for later
  work:async r=>{const rid=ridOf(r);
    if(!r.tld&&((r.dd&&r.crd)||!dgTok())){const t=await mbTracks(rid);if(t)return {tlOnly:t}}
    if(!dgTok())return {skip:1};
    return {d:await dgFetch(rid)}},tries:4,authMsg:"Discogs didn't accept your token. Check it below.",wait:60000,every:10,slowMsg:'Discogs asked us to slow down, waiting a minute.',
  netMsg:'Could not reach Discogs. Resume when you are online.',busyMsg:'Discogs is busy. Resume in a few minutes.',
  apply:(r,res)=>{if(res.skip)return false;const rid=ridOf(r);
    if(res.tlOnly){recs.forEach(x=>{if(ridOf(x)==rid){x.tl=res.tlOnly;x.tld=1}});return true}
    const d=res.d;recs.forEach(x=>{if(ridOf(x)!=rid)return;const mbTl=x.tld&&x.tl&&x.tl.length;x.dd=1;x.crd=1;x.tld=1;
    if(d){if(!mbTl)x.tl=d.tl;x.rpmX=d.rpmX;x.dg=d.dg;x.ds=d.ds;if(!x.cty)x.cty=d.cty;if(!x.genre&&d.dg[0])x.genre=d.dg[0];if(d.cr.length)x.cr=d.cr;else delete x.cr;prep(x)}});artsVer++;return !!d},
  after:()=>{if(view!='data')render()}});

/* tempo (BPM) for 12" singles and EPs. For each release: Discogs track list → MusicBrainz recordings → AcousticBrainz BPM
   (measured from audio, frozen in 2022), and Deezer BPM searched by artist and title. Deezer allows no cross-site requests,
   so it is called with JSONP. Lookups are only suggestions: half or double tempo (86 vs 172) and other mixes are common. */
const bpState={run:false,stop:false,done:0,total:0,found:0,msg:''};
let jpN=0,lastDZ=0;
function jsonp(url){return new Promise((res,rej)=>{
  const cb='__dz'+(++jpN),sc=document.createElement('script');let t;
  const end=()=>{clearTimeout(t);delete window[cb];sc.remove()};
  window[cb]=d=>{end();res(d)};sc.onerror=()=>{end();rej('net')};t=setTimeout(()=>{end();rej('net')},12000);
  sc.src=url+(url.includes('?')?'&':'?')+'output=jsonp&callback='+cb;document.head.appendChild(sc)})}
async function dz(path,tries=0){
  const at=Math.max(lastDZ+200,Date.now());lastDZ=at;if(at>Date.now())await sleep(at-Date.now());
  const d=await jsonp('https://api.deezer.com/'+path);
  if(d&&d.error&&d.error.code==4&&tries<3){await sleep(5000);return dz(path,tries+1)} // Deezer's "quota exceeded"
  return d&&!d.error?d:{};
}
const noRemaster=t=>String(t||'').replace(/\s*[\(\[][^\)\]]*remaster[^\)\]]*[\)\]]/ig,'');
async function dzBpm(artist,title){
  const base=title.replace(/\s*[\(\[].*?[\)\]]/g,'').trim()||title,fa=akey(artist).split(' ')[0];
  for(const q of [artist+' '+title,artist+' '+base]){
    const j=await dz('search?limit=10&q='+encodeURIComponent(q));
    for(const h of j.data||[]){
      if(!akey(h.artist&&h.artist.name).includes(fa)||!akey(h.title).includes(akey(base)))continue;
      const t=await dz('track/'+h.id),ht=noRemaster(h.title),mix=(title.match(/[\(\[](.*?)[\)\]]/g)||[]).map(akey);
      // same mix as on the record? (a remaster counts as the same)
      const x=mix.length?mix.every(m=>akey(ht+' '+(h.title_version||'')).includes(m)):!/[\(\[]| - /.test(ht);
      return {b:t.bpm?Math.round(t.bpm*10)/10:0,x};
    }
  }
  return null;
}
async function mbRecs(rid){
  const m=await mbRelease(rid);if(!m)return [];
  const k=await mb(`release/${m}?inc=recordings`);
  return (k.media||[]).flatMap(md=>(md.tracks||[]).map(t=>({p:t.number||'',t:t.title||'',id:t.recording&&t.recording.id}))).filter(x=>x.id);
}
async function mbTracks(rid){
  const m=await mbRelease(rid);if(!m)return null;
  const k=await mb(`release/${m}?inc=recordings+artist-credits`),md=k.media||[],multi=md.length>1;
  const ac=c=>(c||[]).map(x=>(x.name||'')+(x.joinphrase||'')).join('').trim(),ra=akey(ac(k['artist-credit']));
  const out=md.flatMap(d=>(d.tracks||[]).map(t=>{let p=String(t.number||t.position||'');if(multi&&/^\d+$/.test(p))p=d.position+'-'+p;
    const o={p,t:t.title||''},a=ac(t['artist-credit']);if(a&&akey(a)!=ra)o.a=a;
    if(t.length){const x=Math.round(t.length/1000);o.d=Math.floor(x/60)+':'+String(x%60).padStart(2,'0')}return o})).filter(t=>t.t);
  return out.length?out:null}
async function abBpm(ids){
  const out={};
  for(let i=0;i<ids.length;i+=25){
    let j;try{const r=await fetch('https://acousticbrainz.org/api/v1/low-level?recording_ids='+ids.slice(i,i+25).join(';'));if(!r.ok)continue;j=await r.json()}catch(e){continue}
    for(const [id,v] of Object.entries(j||{})){if(id=='mbid_mapping'||!v)continue;const sub=v['0']||Object.values(v)[0],b=sub&&sub.rhythm&&sub.rhythm.bpm;if(b)out[id]=Math.round(b*10)/10}
  }
  return out;
}
// one suggestion per release: the first track where both sources agree, else the first measured one, else the first same-mix Deezer one
const near=(a,b)=>a&&b&&Math.abs(a-b)/a<.03;
const trackBpm=t=>near(t.ab,t.dz)?Math.round((t.ab+t.dz)*5)/10:t.ab||t.dz||0;
function bpmSuggest(T){const f=p=>T.find(p);const t=f(t=>near(t.ab,t.dz))||f(t=>t.ab)||f(t=>t.dz&&t.x)||f(t=>t.dz);return t?trackBpm(t):0}
async function bpmLookup(r){
  const rid=ridOf(r);let tl=r.tl,disc=null;
  if(!tl||!tl.length){const t=await mbTracks(rid);if(t){tl=t;disc={tld:1}}}  // MusicBrainz first, then Discogs
  if(!tl||!tl.length){const d=await dgFetch(rid);tl=d?d.tl:[];if(d)disc={rpmX:d.rpmX,dg:d.dg,ds:d.ds,cty:r.cty||d.cty,dd:1,crd:1,tld:1,...(d.cr.length?{cr:d.cr}:{})}}
  const mr=await mbRecs(rid),ab=mr.length?await abBpm(mr.map(x=>x.id)):{};
  const T=[];
  for(const t of tl){
    const m=mr.find(x=>x.p&&x.p==t.p)||mr.find(x=>akey(x.t)==akey(t.t));
    let d=null;try{d=await dzBpm(t.a||r.artist,t.t)}catch(e){}
    T.push({p:t.p,t:t.t,ab:(m&&ab[m.id])||0,dz:d?d.b:0,x:d?d.x:false});
  }
  return {tl,T,sug:bpmSuggest(T),disc};
}
function bpmTodo(){const seen=new Set(),out=[];
  recs.forEach(r=>{const rid=ridOf(r);if(!is12(r)||seen.has(rid)||!/^\d+$/.test(rid))return;seen.add(rid);if(!r.bpmD)out.push(r)});return out}
const bpText=()=>{
  const t=recs.filter(is12),have=t.filter(bpmOf).length,conf=t.filter(r=>r.bpm).length,left=bpmTodo().length;
  return `${have} of ${t.length} 12" singles and EPs have a tempo${conf?`, ${conf} confirmed`:''}. ${left?`${left} not looked up yet (about ${Math.max(1,Math.round(left*8/60))} min).`:'All have been looked up.'}`+
    (bpState.run?` Working: ${bpState.done} of ${bpState.total} this run, ${bpState.found} found.`:'')+(bpState.msg?' '+bpState.msg:'')};
const bpmRun=jobRunner({st:bpState,todo:bpmTodo,text:bpText,prog:'bpprog',btn:'bpb',label:'Fetch tempos',
  work:bpmLookup,tries:4,wait:60000,every:5,slowMsg:'A lookup service asked us to slow down, waiting a minute.',
  netMsg:'Could not reach the lookup services. Resume when you are online.',busyMsg:'A lookup service is busy. Resume in a few minutes.',authMsg:'Discogs needs your token for some releases: add it under Details from Discogs.',
  apply:(r,res)=>{const rid=ridOf(r);recs.forEach(x=>{if(ridOf(x)!=rid)return;if(res.disc)Object.assign(x,res.disc);x.tl=res.tl;x.bpmT=res.T;x.bpmSug=res.sug;x.bpmD=1;prep(x)});return !!res.sug},
  after:()=>{if(view!='data')render()}});

/* concerts from setlist.fm. The setlist.fm API can't be called from a web page, so tools/setlistfm_export.py
   writes a CSV on a computer and this imports it. Stored apart from the collection; importing again replaces the list. */
let gigs=[];try{gigs=JSON.parse(KV.getItem('vinylGigs')||'[]')}catch(e){gigs=[]}
let gigIx=null;
const saveGigs=()=>{gigIx=null;try{KV.setItem('vinylGigs',JSON.stringify(gigs))}catch(e){}};
const akey=a=>fold(a).replace(/\(\d+\)/g,' ').replace(/[^a-z0-9]+/g,' ').trim().replace(/^the /,''); // "Larsson (2)" is Discogs' way to tell artists apart
// "A / B", "A & B", "A Featuring B", "A vs. B": each name can match a concert, as can the whole
const aParts=a=>[...new Set([a,...String(a||'').split(/\s+(?:\/|&|feat\.?|featuring|ft\.?|vs\.?)\s+|\s*,\s+/i)].map(akey).filter(x=>x.length>1))];
function gigsFor(r){
  if(!gigIx){gigIx=new Map();gigs.forEach(g=>{const k=akey(g.a);if(!gigIx.has(k))gigIx.set(k,[]);gigIx.get(k).push(g)})}
  const out=new Set();aParts(r.artist).forEach(k=>(gigIx.get(k)||[]).forEach(g=>out.add(g)));
  return [...out].sort((x,y)=>x.d<y.d?1:x.d>y.d?-1:0);
}
function stageGigs(text){
  const rows=parseCSV(text);if(!rows.length)return null;
  const h=rows[0].map(x=>x.trim().toLowerCase()),c=n=>h.indexOf(n);
  if(c('date')<0||c('artist')<0||(c('venue')<0&&c('setlist id')<0))return null;
  const g=(r,n)=>c(n)>=0?(r[c(n)]||'').trim():'';
  return rows.slice(1).map(r=>({d:g(r,'date'),a:g(r,'artist'),mb:g(r,'artist mbid'),v:g(r,'venue'),c:g(r,'city'),co:g(r,'country'),
    t:g(r,'tour'),s:g(r,'songs')?g(r,'songs').split(/\s*;\s*/):[],id:g(r,'setlist id'),u:g(r,'url'),
    ...(+g(r,'city lat')||+g(r,'city long')?{cl:[+g(r,'city lat'),+g(r,'city long')]}:{})})).filter(x=>x.a&&/^\d{4}/.test(x.d));
}
const gigDate=d=>{const [y,m,dd]=d.split('-');return dd?`${+dd} ${MON[+m-1]} ${y}`:d};
const gigPlace=g=>[g.v,g.c].filter(Boolean).join(', ');
const liveTag=r=>{const n=gigs.length?gigsFor(r).length:0;return n?` <span class="loc live">Live ×${n}</span>`:''};
function liveSheetHTML(r){
  const gs=gigsFor(r);if(!gs.length)return '';
  const tk=akey(r.title.replace(/\s*[\(\[].*?[\)\]]/g,''));
  return `<label>Seen live</label><div class="dl">${gs.map(g=>{const hit=tk&&g.s.find(x=>akey(x)==tk);
    return `<div><span>${esc(gigDate(g.d))}</span><p class="gv">${esc(gigPlace(g))}${g.a&&akey(g.a)!=akey(r.artist)?` · ${esc(g.a)}`:''}${hit?`<br><b class="hit">Played “${esc(hit)}”</b>`:''}${webURL(g.u)?` <a class="dlink sm" href="${esc(webURL(g.u))}" target="_blank" rel="noopener">Setlist ↗</a>`:''}</p></div>`}).join('')}</div>`;
}
function liveHTML(){
  if(!gigs.length)return '<div class="empty">No concerts yet.<br>Data → Collection → Concerts (CSV) explains how to bring them in from setlist.fm.</div>';
  const own=new Map();recs.forEach(r=>aParts(r.artist).forEach(k=>own.set(k,(own.get(k)||0)+1)));
  const ownN=g=>own.get(akey(g.a))||0;
  const by=f=>{const m={};gigs.forEach(g=>{const k=f(g);if(k)m[k]=(m[k]||0)+1});return m};
  const arts=new Set(gigs.map(g=>akey(g.a)));
  let h=`<div class="tiles">${tile(gigs.length,'Concerts')}${tile(arts.size,'Artists')}${tile([...arts].filter(k=>own.get(k)).length,'On your shelves')}</div>`;
  h+='<label>Most seen</label>'+countBars(Object.fromEntries(Object.entries(by(g=>g.a)).sort((a,b)=>b[1]-a[1]).slice(0,10)));
  h+='<label>Venues</label>'+countBars(Object.fromEntries(Object.entries(by(gigPlace)).sort((a,b)=>b[1]-a[1]).slice(0,8)));
  h+='<label>Per year</label>'+countBars(by(g=>g.d.slice(0,4)),0,(a,b)=>b[0].localeCompare(a[0]));
  const list=gigs.slice().sort((a,b)=>a.d<b.d?1:a.d>b.d?-1:0);let y='';
  h+=`<div class="count">${gigs.length} concert${gigs.length==1?'':'s'}</div>`+list.slice(0,lim).map(g=>{const n=ownN(g),yy=g.d.slice(0,4),hd=yy!=y?`<div class="yl gy">${yy}</div>`:'';y=yy;
    return hd+`<button class="gig" data-gq="${esc(g.a)}"><b>${esc(g.a)}</b><span>${esc(gigDate(g.d))} · ${esc(gigPlace(g))}</span>${g.t?`<span>${esc(g.t)}</span>`:''}<span class="gm">${g.s.length?g.s.length+' songs':'No setlist'}${n?` · <i>${n} record${n==1?'':'s'} on your shelves</i>`:''}</span></button>`}).join('')+
    (list.length>lim?'<button class="btn" data-more="1">Show more</button>':'');
  return h;
}

/* explore: pick, play next, stats */
let exTab='pick',pickId=null;const tf={cat:'all',gen:'all'};const pf={cat:'all',gen:'all',fav:false,placed:false,fresh:true};
const pool=()=>recs.filter(r=>fmtOK(r,pf.cat)&&(pf.gen=='all'||gkey(r)==pf.gen)&&(!pf.fav||r.fav)&&(!pf.placed||placed(r)));
function doPick(){
  let p=pool();if(!p.length){pickId=null;return}
  if(pf.fresh){const n=p.filter(r=>!r.played);
    if(n.length)p=n;else{p=p.slice().sort((a,b)=>a.played<b.played?-1:a.played>b.played?1:0);p=p.slice(0,Math.max(1,Math.ceil(p.length/4)))}}
  if(p.length>1)p=p.filter(r=>r.id!=pickId);
  pickId=p[Math.floor(Math.random()*p.length)].id;
}
const tile=(b,t)=>`<div class="tile"><b>${b}</b><span>${t}</span></div>`;
const playedLine=r=>`<span class="s played">${ago(r.played)}</span>`;
function pickHTML(){
  const chip=(k,t)=>`<button class="chip${pf[k]?' on':''}" data-pf="${k}">${t}</button>`;
  let h=`${filterSel('pc','pg',pf,recs)}
  <div class="chips">${chip('fresh','Favour unplayed')}${chip('fav','Selected only')}${chip('placed','Only placed')}</div>
  <button class="btn pri" data-dopick="1">${pickId?'Pick another':'Pick a record'}</button>`;
  const r=recs.find(x=>x.id==pickId);
  if(r)h+=`<div style="margin-top:14px">${recHTML(r,'',playedLine(r))}</div>${playBtns(r)}`;
  else if(!pool().length&&recs.length)h+='<div class="empty">Nothing matches these filters.</div>';
  const qd=recs.filter(x=>x.nx).sort((a,b)=>a.nx-b.nx);
  // a record marked played leaves the queue, so say so with a way back
  const lp=recs.find(x=>x.id==lastPlay&&x.id!=pickId&&playedToday(x));
  if(lp)h+=`<div class="pnote"><span>✓ Played “${esc(lp.title)}” today${lp.nxWas?' and took it off play next':''}.</span><button class="chip" data-unplay="${esc(lp.id)}">Undo</button></div>`;
  h+=`<label>Play next${qd.length?` (${qd.length})`:''}</label>`+(qd.length?qd.map(x=>recHTML(x,'',playedLine(x))+playBtns(x)).join(''):'<p class="mute">Nothing queued. Add records from a pick, or from a record\'s sheet.</p>');
  return h;
}
function barsHTML(rows){return `<div class="bars">${rows.map(([k,v,p])=>`<div class="br"><span class="bl">${esc(k)}</span><span class="bt"><i style="width:${Math.max(0,Math.min(100,p*100)).toFixed(1)}%"></i></span><span class="bv">${esc(v)}</span></div>`).join('')}</div>`}
function countBars(map,limit=0,order){
  let e=Object.entries(map);e.sort(order||((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])));
  if(limit&&e.length>limit){const rest=e.slice(limit).reduce((t,x)=>t+x[1],0);e=e.slice(0,limit);e.push(['Other',rest])}
  const m=Math.max(1,...e.map(x=>x[1]));return barsHTML(e.map(([k,v])=>[k,String(v),v/m]));
}
function statsHTML(){
  if(!recs.length)return '<div class="empty">No records yet.<br>Open the Data tab to import your CSV.</div>';
  const n=recs.length,pl=recs.filter(placed).length,pd=recs.filter(r=>r.played).length;
  const by=(f)=>{const m={};recs.forEach(r=>{const k=f(r);m[k]=(m[k]||0)+1});return m};
  const cat=by(r=>SHORT[r.cat]),gen=by(r=>r.genre||'No genre'),dec=by(r=>{const y=effY(r);return y>=1900?Math.floor(y/10)*10+'s':'Unknown'}),
    yr=by(r=>(r.da||'').slice(0,4)||''),
    decOrd=(a,b)=>(a[0]=='Unknown')-(b[0]=='Unknown')||a[0].localeCompare(b[0]);
  let h=`<div class="tiles">${tile(n,'Records')}${tile(pl,'Placed')}${tile(n-pl,'Not placed')}${tile(recs.filter(r=>r.fav).length,'Selected')}${tile(pd,'Played')}${tile(recs.filter(r=>r.nx).length,'Play next')}</div>`;
  h+='<label>Format</label>'+countBars(cat);
  const vin=recs.filter(isVinyl);
  if(vin.length){const sp={};vin.forEach(r=>{const v=rpmOf(r);sp[v?rpmTxt(v):'Not known yet']=(sp[v?rpmTxt(v):'Not known yet']||0)+1});
    h+='<label>Speed (vinyl)</label>'+countBars(sp,0,(a,b)=>(a[0]=='Not known yet')-(b[0]=='Not known yet')||parseInt(a[0])-parseInt(b[0]))}
  const tem=recs.filter(bpmOf);
  if(tem.length){const m={};BPMBINS.forEach(b=>m[binName(b)]=0);tem.forEach(r=>{const k=binName(BPMBINS[binOf(r)]);m[k]++});
    const order=BPMBINS.map(binName);Object.keys(m).forEach(k=>{if(!m[k])delete m[k]});
    h+=`<label>Tempo (BPM)</label><p class="mute" style="margin:0 0 6px">${tem.length} records have a tempo, ${tem.filter(r=>r.bpm).length} of them confirmed.</p>`+countBars(m,0,(a,b)=>order.indexOf(a[0])-order.indexOf(b[0]))}
  h+='<label>Genre</label>'+countBars(gen,12)+'<label>Decade released</label>'+countBars(dec,0,decOrd);
  delete yr[''];if(Object.keys(yr).length)h+='<label>Added per year</label>'+countBars(yr,0,decOrd);
  const rated=recs.filter(r=>r.rating);
  if(rated.length){const m={};rated.forEach(r=>{const k='★'.repeat(r.rating);m[k]=(m[k]||0)+1});
    h+=`<label>Your rating</label><p class="mute" style="margin:0 0 6px">${rated.length} of ${n} records are rated on Discogs.</p>`+countBars(m,0,(a,b)=>b[0].length-a[0].length)}
  const lab={};recs.forEach(r=>{const l=uniqList(r.label).split(', ')[0];if(l)lab[l]=(lab[l]||0)+1});
  if(Object.keys(lab).length)h+='<label>Top labels</label>'+countBars(Object.fromEntries(Object.entries(lab).sort((a,b)=>b[1]-a[1]).slice(0,12))); // no "Other" row: it would dwarf the rest
  const shop={};recs.forEach(r=>{if(r.shop)shop[r.shop]=(shop[r.shop]||0)+1});
  if(Object.keys(shop).length)h+='<label>Where you bought them</label>'+countBars(shop,10);
  // spending, in the most common currency of the export
  const curs={};recs.forEach(r=>{if(r.price!==''&&r.cur!=null)curs[r.cur]=(curs[r.cur]||0)+1});
  const cur=(Object.entries(curs).sort((a,b)=>b[1]-a[1])[0]||[])[0];
  const paid=cur===undefined?[]:recs.filter(r=>r.price!==''&&r.cur===cur);
  if(paid.length){
    const ps=paid.map(r=>+r.price).sort((a,b)=>a-b),tot=ps.reduce((a,b)=>a+b,0),med=ps[Math.floor(ps.length/2)],fmtN=x=>Math.round(x).toLocaleString('sv-SE');
    const py={};paid.forEach(r=>{const y=(/^\d{4}/.test(r.bought||'')?r.bought:r.da||'').slice(0,4);if(y)py[y]=(py[y]||0)+(+r.price)});
    const pyE=Object.entries(py).sort((a,b)=>a[0].localeCompare(b[0])),pyM=Math.max(1,...pyE.map(x=>x[1]));
    h+=`<label>Spending${cur?' ('+esc(cur)+')':''}</label><div class="tiles">${tile(fmtN(tot),'Total')}${tile(fmtN(med),'Median')}${tile(fmtN(ps[ps.length-1]),'Most paid')}</div><p class="mute" style="margin:0 0 6px">${paid.length} of ${n} records have a price. Per year bought, or added when the purchase date is missing:</p>`+
      barsHTML(pyE.map(([y,v])=>[y,fmtN(v),v/pyM]));
  }
  return h;
}
function timelineHTML(){
  const cur=new Date().getFullYear();
  // the filters stay at the top while you scroll through the years, as on Records
  let h=`<div class="stick">${filterSel('tc','tg',tf,recs)}</div>`;
  const list=recs.filter(r=>fmtOK(r,tf.cat)&&(tf.gen=='all'||gkey(r)==tf.gen));
  const by=new Map(),unk=[];
  list.forEach(r=>{const y=effY(r);if(y>=1000&&y<=cur){(by.get(y)||by.set(y,[]).get(y)).push(r)}else unk.push(r)});
  const ys=[...by.keys()];if(!by.has(cur))ys.push(cur);ys.sort((a,b)=>b-a);
  const cmp=(a,b)=>{const x=effD(a),y=effD(b);return x<y?-1:x>y?1:a.sk<b.sk?-1:a.sk>b.sk?1:0};
  let budget=lim,prev=null,body='';
  const block=(label,arr,empty)=>{
    const shown=arr.slice(0,Math.max(0,budget));budget-=shown.length;
    return `<div class="ty"><div class="yl">${label}<small>${arr.length}</small></div>`+(arr.length?shown.map(r=>recHTML(r)).join(''):`<p class="mute">${empty}</p>`)+'</div>';
  };
  for(const y of ys){
    if(budget<=0&&by.has(y))break;
    if(prev!==null&&prev-y>1)body+=`<div class="tg">${prev-y-1} year${prev-y-1==1?'':'s'} with no records</div>`;
    body+=block(y,(by.get(y)||[]).sort(cmp),'No records from this year.');prev=y;
  }
  if(unk.length&&budget>0)body+=block('Unknown year',unk.sort(cmp),'');
  const shownN=lim-Math.max(0,budget),more=shownN<list.length;
  h+=`<div class="count">${list.length} record${list.length==1?'':'s'}</div><div class="tl">${body}</div>`+(more?'<button class="btn" data-more="1">Show more</button>':'');
  return h;
}
/* explore: what you have listened to */
let hPer='year';
const WD=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const dUTC=ds=>{const [y,m,d]=ds.split('-').map(Number);return new Date(Date.UTC(y,m-1,d))};
const dStr=t=>t.toISOString().slice(0,10);
const dayName=ds=>{const t=dUTC(ds);return `${WD[t.getUTCDay()]} ${t.getUTCDate()} ${MON[t.getUTCMonth()]} ${t.getUTCFullYear()}`};
function heardHTML(){
  const all=[];recs.forEach(r=>(r.plays||[]).forEach(d=>all.push([d,r])));
  if(!all.length)return '<div class="empty">Nothing listened to yet.<br>Tap “Played today” on a record, under Pick or on its sheet, and it shows up here.</div>';
  const T=dUTC(today()),from=hPer=='30'?dStr(new Date(T-29*864e5)):hPer=='year'?dStr(new Date(T-364*864e5)):'';
  const ev=all.filter(([d])=>d>=from&&d<=today()).sort((a,b)=>a[0]<b[0]?1:a[0]>b[0]?-1:a[1].sk<b[1].sk?-1:1);
  const chip=(k,t)=>`<button class="chip${hPer==k?' on':''}" data-hp="${k}">${t}</button>`;
  let h=`<div class="chips">${chip('30','30 days')}${chip('year','12 months')}${chip('all','All time')}</div>`;
  const byDay=new Map();ev.forEach(([d,r])=>(byDay.get(d)||byDay.set(d,[]).get(d)).push(r));
  const rs=new Set(ev.map(e=>e[1])),ar=new Set(ev.map(e=>akey(e[1].artist)));
  h+=`<div class="tiles">${tile(ev.length,'Plays')}${tile(rs.size,'Records')}${tile(ar.size,'Artists')}${tile(byDay.size,'Days')}${tile(streak(new Set(all.map(x=>x[0])),T),'Day streak')}${tile(recs.filter(r=>!r.played).length,'Never played')}</div>`;
  if(!ev.length)return h+`<p class="mute">No plays in this period. The last play was ${ago(all.map(x=>x[0]).sort().pop()).replace(/^Played /,'')}.</p>`;
  // activity: a square per day (30 days, or 53 weeks of 7 days), or plays per year for all time
  const lvl=n=>n?'l'+Math.min(4,n):'';
  if(hPer=='all'){const y={};ev.forEach(([d])=>{const k=d.slice(0,4);y[k]=(y[k]||0)+1});
    h+='<label>Plays per year</label>'+countBars(y,0,(a,b)=>a[0].localeCompare(b[0]))}
  else{
    const n=hPer=='30'?30:371,start=new Date(T-(n-1)*864e5);
    const pad=hPer=='30'?0:(start.getUTCDay()+6)%7;let cells='<i class="x"></i>'.repeat(pad);
    for(let i=0;i<n;i++){const t=new Date(+start+i*864e5),ds=dStr(t),c=(byDay.get(ds)||[]).length;
      cells+=`<i class="${lvl(c)}${ds==today()?' t':''}" title="${dayName(ds)}: ${c} play${c==1?'':'s'}"></i>`}
    h+=`<label>Activity</label><div class="hcal${hPer=='30'?' d30':''}">${cells}</div><div class="hkey"><span>${hPer=='30'?dayName(dStr(start)).slice(4):MON[start.getUTCMonth()]+' '+start.getUTCFullYear()}</span><span>Today</span></div>`}
  // most played
  const cnt=new Map();ev.forEach(([,r])=>cnt.set(r,(cnt.get(r)||0)+1));
  const top=[...cnt].filter(x=>x[1]>1).sort((a,b)=>b[1]-a[1]||(a[0].played<b[0].played?1:-1)).slice(0,10);
  if(top.length)h+='<label>Most played</label>'+top.map(([r,c])=>recHTML(r,'',`<span class="s played">${c} plays · ${ago(r.played).replace(/^Played /,'last played ')}</span>`)).join('');
  const by=f=>{const m={};ev.forEach(([,r])=>{const k=f(r);if(k)m[k]=(m[k]||0)+1});return m};
  if(ar.size>1)h+='<label>Top artists</label>'+countBars(Object.fromEntries(Object.entries(by(r=>r.artist.replace(/\s*\(\d+\)$/,''))).sort((a,b)=>b[1]-a[1]).slice(0,10)));
  const gen=by(r=>r.genre||'No genre');if(Object.keys(gen).length>1)h+='<label>Genres played</label>'+countBars(gen,8);
  const fm=by(r=>SHORT[r.cat]);if(Object.keys(fm).length>1)h+='<label>Formats played</label>'+countBars(fm);
  const wd={};WD.slice(1).concat('Sun').forEach(k=>wd[k]=0);ev.forEach(([d])=>wd[WD[dUTC(d).getUTCDay()]]++);
  if(byDay.size>6)h+='<label>Day of the week</label>'+countBars(wd,0,()=>0);
  // history, newest first
  let budget=lim,body='';
  for(const [d,arr] of byDay){if(budget<=0)break;const shown=arr.slice(0,budget);budget-=shown.length;
    body+=`<div class="ty"><div class="yl">${esc(dayName(d))}<small>${arr.length}</small></div>${shown.map(r=>recHTML(r,'',nPlays(r)>1?`<span class="s played">${nPlays(r)} plays in all</span>`:'')).join('')}</div>`}
  h+=`<label>History</label><div class="tl">${body}</div>`+(lim<ev.length?'<button class="btn" data-more="1">Show more</button>':'');
  return h;
}
// days in a row with at least one play, ending today (or yesterday, so the streak survives until you play today)
function streak(byDay,T){let n=0,t=+T;if(!byDay.has(dStr(new Date(t))))t-=864e5;while(byDay.has(dStr(new Date(t)))){n++;t-=864e5}return n}
function exploreView(){
  setH('Explore');
  const tab=(k,t)=>`<button class="${exTab==k?'on':''}" data-ex="${k}" role="tab" aria-selected="${exTab==k}" aria-label="${t}" title="${t}">${EXI[k]}${exTab==k?`<span>${t}</span>`:''}</button>`;
  $('#app').innerHTML=`<div class="seg icseg" role="tablist">${tab('pick','Pick')}${tab('heard','Listened')}${tab('stats','Stats')}${tab('timeline','Timeline')}${tab('live','Live')}${tab('graph','Lab')}</div>`+(exTab=='graph'?artistsHTML():exTab=='heard'?heardHTML():exTab=='stats'?statsHTML():exTab=='timeline'?timelineHTML():exTab=='live'?liveHTML():pickHTML());
  if($('#pc'))$('#pc').onchange=e=>{pf.cat=e.target.value;pickId=null;render()};
  if($('#pg'))$('#pg').onchange=e=>{pf.gen=e.target.value;pickId=null;render()};
  if($('#tc'))$('#tc').onchange=e=>{tf.cat=e.target.value;lim=100;render()};
  if($('#tg'))$('#tg').onchange=e=>{tf.gen=e.target.value;lim=100;render()};
  if(exTab=='graph')artistsMount();
}
/* Explore → Lab. Built from what the collection already holds: artists, the labels they're on and the genres
   you gave them. Members, groups and places come later from MusicBrainz. Nodes: a: artist, l: label, g: genre */
let grCenter=null,grTrail=[],grPage=0,grPos={},grAlpha={},grAnim=0,grCache=null;
// where the graph was left is kept on this phone, so it reopens there
try{const g=JSON.parse(KV.getItem('vinylGraph')||'{}');if(g.c){grCenter=g.c;grTrail=Array.isArray(g.t)?g.t:[]}}catch(e){}
const grSave=()=>{try{KV.setItem('vinylGraph',JSON.stringify({c:grCenter,t:grTrail}))}catch(e){}};
const artKey=s=>fold(s).replace(/\s*\(\d+\)\s*$/,'').replace(/\*$/,'').replace(/\s+/g,' ').trim();
const artName=s=>(s||'').replace(/\s*\(\d+\)/g,'').replace(/\*$/,'').replace(/\s+/g,' ').trim();
const isVarious=k=>!k||/^various( artists)?$/.test(k);

/* artist connections from MusicBrainz, kept on this phone per artist:
   m: MusicBrainz id (0: not found), t: P person or G group, a / b: area and begin area [id, name, type],
   r: relations [kind, id, name] where kind is mem> (member of), mem< (has member), col, per or sub, with > or < */
let arts={};try{arts=JSON.parse(KV.getItem('vinylArt')||'{}')}catch(e){arts={}}
let artsVer=0;
const saveArts=()=>{try{KV.setItem('vinylArt',JSON.stringify(arts))}catch(e){}};
const AREL={'member of band':'mem','is person':'per','collaboration':'col','subgroup':'sub'};
function artGroups(){
  const g=new Map();
  recs.forEach(r=>{const k=artKey(artName(r.artist));if(isVarious(k))return;
    if(!g.has(k))g.set(k,{k,names:{},rs:[]});const o=g.get(k);o.names[artName(r.artist)]=(o.names[artName(r.artist)]||0)+1;o.rs.push(r)});
  g.forEach(o=>{o.name=Object.entries(o.names).sort((a,b)=>b[1]-a[1])[0][0]});
  return g;
}
const artState={run:false,stop:false,done:0,total:0,found:0,msg:''};
// time left, from this run's pace once there is one (MusicBrainz is often slower than its one-a-second limit)
let artT0=0;
const artEta=left=>{const per=artState.run&&artState.done>=3?(Date.now()-artT0)/artState.done/1000:8,m=Math.round(left*per/60);
  return m<90?`about ${Math.max(1,m)} min`:`about ${Math.round(m/6)/10} hours`};
// most-collected artists first; one not found is tried again after two months, and once more with the better matching (lv 2)
const ART_LV=2;
function artTodo(){
  return [...artGroups().values()].filter(o=>{const a=arts[o.k];return !a||(!a.m&&((a.lv||0)<ART_LV||Date.now()-(a.n||0)>60*864e5))||(a.m&&!a.e)})
    .sort((a,b)=>b.rs.length-a.rs.length||a.k.localeCompare(b.k));
}
// special events only: festivals, benefits, tributes, award shows and the like, not every tour date
const EVSPECIAL=/\b(aid|benefit|tribute|festival|fest|jubilee|telethon|olympic|eurovision|awards?|concert for)\b/i,EVBENEFIT=/\b(aid|benefit|tribute|telethon|concert for|jubilee)\b/i;
// one name per festival: "Austin City Limits Music Festival 2019, Day 2: Honda Stage" → "Austin City Limits Music Festival 2019"
const evName=s=>String(s||'').replace(/\s*[,:–-]\s*(day|dag|night|weekend|stage|part|evening|afternoon)\b.*$/i,'').replace(/\s*:\s*[^:]*\bstage\b.*$/i,'').replace(/\s*\((day|night)[^)]*\)\s*$/i,'').trim();
// names compared loosely: MusicBrainz writes "Wu‐Tang Clan" and "The B‐52’s" with typographic hyphens and apostrophes,
// and "The Count Basie Orchestra" where Discogs has "Count Basie Orchestra"
const mbNk=s=>fold(artName(s)).replace(/&/g,' and ').replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/^the /,'').replace(/ /g,'');
// the first artist of a joint credit: "Eminem Featuring Dr. Dre", "Sibelius, Berliner Philharmoniker, Karajan", "A / B"
const credFirst=s=>{const p=String(s||'').split(/\s+(?:feat\.?|featuring|ft\.?|vs\.?|versus|with|presents|meets|conducts|conducting|und|and|&|\+|\/|=|x|[-–—·•∙‧▪])\s+|\s*,\s+|\s+[·•∙‧▪]\s*/i)[0].trim();
  return p&&mbNk(p)!=mbNk(s)?p:''};
async function artLookup(it){
  let id=arts[it.k]&&arts[it.k].m||null,joint=false;
  const want=mbNk(it.name),first=credFirst(it.name),wantF=first?mbNk(first):'';
  const same=x=>x&&(mbNk(x.name)==want||mbNk((x.artist||x).name)==want);
  const rs=it.rs.filter(r=>/^\d+$/.test(ridOf(r))).sort((a,b)=>!!mbRel[ridOf(b)]-!!mbRel[ridOf(a)]).slice(0,2);
  // the credit on a MusicBrainz release that is this artist: the whole name, the only credit, or the first artist of a joint credit
  const pick=ac=>{const h=ac.find(same);if(h)return [h.artist.id,false];if(ac.length==1&&!first)return [ac[0].artist.id,false];
    const f=wantF&&ac.find(x=>mbNk(x.name)==wantF||mbNk(x.artist.name)==wantF);return f?[f.artist.id,true]:null};
  // through one of the artist's own releases linked to Discogs: certain, and cheap when the link is already known from covers
  const viaRelease=async only=>{for(const r of rs){if(only&&!mbRel[ridOf(r)])continue;
    const m=await mbRelease(ridOf(r));if(!m)continue;
    const j=await mb(`release/${m}?inc=artist-credits`),h=pick((j['artist-credit']||[]).filter(x=>x.artist));
    if(h)return h}return null};
  // by searching for one of the records by title and artist, when the Discogs release isn't linked on MusicBrainz
  const viaSearch=async()=>{const seen=new Set();
    for(const r of it.rs.filter(r=>tdTitle(r.title)&&!seen.has(tdTitle(r.title))&&seen.add(tdTitle(r.title))).slice(0,2)){
      const q=`release:"${r.title.replace(/"/g,' ')}" AND artist:"${(first||it.name).replace(/"/g,' ')}"`;
      const j=await mb(`release/?query=${encodeURIComponent(q)}&limit=5`);
      for(const x of (j.releases||[]).filter(x=>(x.score||0)>=85&&tdTitle(x.title)==tdTitle(r.title))){
        const ac=(x['artist-credit']||[]).filter(y=>y.artist),h=pick(ac);if(h)return h;
        // one credit under a fuller name: "Di Leva" is Thomas Di Leva
        if(ac.length==1&&!first&&want.length>=4&&mbNk(ac[0].artist.name).includes(want))return [ac[0].artist.id,false]}}
    return null};
  // by name: one artist with that name (or alias), or the clear best of several
  const byName=async(nm,k)=>{
    const j=await mb(`artist/?query=${encodeURIComponent('artist:"'+nm.replace(/"/g,' ')+'"')}&limit=8`);
    const ex=(j.artists||[]).filter(x=>(x.score||0)>=90&&(mbNk(x.name)==k||(x.aliases||[]).some(a=>mbNk(a.name)==k)));
    if(ex.length==1)return ex[0].id;
    if(ex.length>1){const v=await vRel()||await vSea();if(v)return v;
      // several with the name: the top one when it scores clearly higher than the rest
      if((ex[0].score||0)>=98&&(ex[0].score||0)-(ex[1].score||0)>=3)return ex[0].id}
    return null};
  const once=f=>{let p=null;return()=>p||(p=f())},vRel=once(()=>viaRelease(false)),vSea=once(viaSearch);
  const take=h=>{if(!h)return false;if(Array.isArray(h)){id=h[0];joint=h[1]}else id=h;return true};
  if(!id)take(await viaRelease(true));
  if(!id&&!(arts[it.k]&&arts[it.k].m)){
    take(await byName(it.name,want))||take(await vRel())||take(await vSea())||
      (wantF&&wantF.length>1&&take(await byName(first,wantF))&&(joint=true));
  }
  if(!id)return {m:0,lv:ART_LV};
  const a=await mb(`artist/${id}?inc=artist-rels+event-rels+url-rels`),ar=x=>x&&x.id?[x.id,x.name,x.type||'']:0,seen=new Set();
  // a joint credit only borrows its first artist's place; that artist's members and events stay with the artist's own node
  if(joint)return {m:id,j:1,t:'',a:ar(a.area),b:ar(a['begin-area']),r:[],ev:[],wq:'',e:1,lv:ART_LV};
  const r=(a.relations||[]).filter(x=>x.artist&&AREL[x.type]).map(x=>[AREL[x.type]+(x.direction=='backward'?'<':'>'),x.artist.id,x.artist.name])
    .filter(x=>{const k=x[0]+x[1];if(seen.has(k))return false;seen.add(k);return true});
  // events: [id, name, type, year]; the Wikidata id, for "participant in" (Live Aid and the like)
  const ev=[],evs=new Set();(a.relations||[]).filter(x=>x.event&&x.event.name).forEach(x=>{const e=x.event;if(evs.has(e.id))return;
    if(/\btour\b|\s(at|@)\s/i.test(e.name)||(e.type!='Festival'&&e.type!='Award ceremony'&&!EVSPECIAL.test(e.name)))return;evs.add(e.id);ev.push([e.id,e.name,e.type||'',((e['life-span']||{}).begin||'').slice(0,4)])});
  const wd=(a.relations||[]).find(x=>x.type=='wikidata'&&x.url),wq=wd?wd.url.resource.split('/').pop():'';
  return {m:id,t:a.type=='Group'?'G':a.type=='Person'?'P':'',a:ar(a.area),b:ar(a['begin-area']),r,ev:ev.slice(0,40),wq,e:1,lv:ART_LV};
}
const artText=()=>{const g=artGroups(),tot=g.size;let done=0,found=0;g.forEach((o,k)=>{if(arts[k]){done++;if(arts[k].m)found++}});
  const left=artTodo().length;
  return `${done} of ${tot} artists looked up, ${found} found on MusicBrainz. ${left?`${left} left (${artEta(left)}).`:'All done.'}`+
    (artState.run?` Working: ${artState.done} of ${artState.total} this run, ${artState.found} found.`:'')+(artState.msg?' '+artState.msg:'')};
const artRun=jobRunner({st:artState,todo:()=>{artT0=Date.now();return artTodo()},text:artText,prog:'arprog',btn:'arb',label:'Fetch artist connections',
  work:artLookup,tries:4,wait:12000,every:5,saveMore:saveArts,slowMsg:'MusicBrainz asked us to slow down, waiting a moment.',
  netMsg:'Could not reach MusicBrainz. Resume when you are online.',busyMsg:'MusicBrainz is busy. Resume in a few minutes.',
  apply:(it,res)=>{arts[it.k]={...res,n:Date.now()};artsVer++;return !!res.m},
  after:()=>{if(plcPending())plcRun();else if(view=='ex')render()}});

/* samples from MusicBrainz: for each release, its tracks' "samples material" links, both ways. Kept on the record as
   r.sm: [direction (> this track samples the other, < the other samples this track), this track, other track, other artist], kept short for phone storage.
   One pressing per album is looked up; genres where sampling matters most go first */
const smState={run:false,stop:false,done:0,total:0,found:0,msg:''};let smT0=0;
const smKey=r=>artKey(artName(r.artist))+'|'+fold(r.title).replace(/\s*\(.*?\)\s*/g,' ').trim();
function smTodo(){
  const seen=new Set(),out=[],pri=r=>/hip hop|electro|drum|bass|breaks|house|techno|trip|funk|soul|disco/i.test((r.genre||'')+' '+(r.ds||[]).join(' '))?0:is12(r)?1:2;
  // the albums already looked up, collected once (comparing every record with every other took seconds)
  const done=new Set();recs.forEach(r=>{if(r.smd)done.add(smKey(r))});
  recs.forEach(r=>{if(isVarious(artKey(artName(r.artist))))return;const k=smKey(r);if(seen.has(k))return;seen.add(k);
    if(!done.has(k))out.push(r)});
  return out.sort((a,b)=>pri(a)-pri(b));
}
async function smLookup(r){
  let m=/^\d+$/.test(ridOf(r))?await mbRelease(ridOf(r)):null;
  if(!m){const j=await mb(`release/?query=${encodeURIComponent(`artist:"${artName(r.artist).replace(/"/g,' ')}" AND release:"${r.title.replace(/"/g,' ')}"`)}&limit=3`);
    const x=(j.releases||[]).find(y=>(y.score||0)>=95&&(y['artist-credit']||[]).some(c=>artKey(c.name)==artKey(artName(r.artist))||artKey((c.artist||{}).name||'')==artKey(artName(r.artist))));m=x&&x.id}
  if(!m)return null;
  const j=await mb(`release/${m}?inc=recordings+recording-level-rels+recording-rels+artist-credits`),mine=artGroups();
  const fw=[],bw=[],seen=new Set();
  (j.media||[]).flatMap(md=>md.tracks||[]).forEach(t=>((t.recording||{}).relations||[]).forEach(x=>{
    if(x.type!='samples material'||!x.recording)return;const ac=(x.recording['artist-credit']||[])[0];if(!ac||!ac.artist)return;
    const row=[x.direction=='backward'?'<':'>',t.title.slice(0,40),x.recording.title.slice(0,40),ac.artist.name],key=row.join('|');if(seen.has(key))return;seen.add(key);
    (row[0]=='>'?fw:bw).push(row)}));
  // "sampled by" can run to thousands for a famous break: your own artists first, then the first ones listed
  bw.sort((a,b)=>mine.has(artKey(b[3]))-mine.has(artKey(a[3])));
  return [...fw.slice(0,24),...bw.slice(0,12)];
}
const smText=()=>{const done=new Set(recs.filter(r=>r.smd).map(smKey)).size,w=new Set(recs.filter(r=>r.sm).map(smKey)).size,n=recs.reduce((s,r)=>s+(r.sm?r.sm.length:0),0),left=smTodo().length;
  const per=smState.run&&smState.done>=3?(Date.now()-smT0)/smState.done/1000:6,mins=Math.round(left*per/60);
  return `${done} albums looked up, ${w} with samples (${n} links).${left?` ${left} left (about ${mins<90?Math.max(1,mins)+' min':Math.round(mins/6)/10+' hours'}); hip hop, electronic and dance first.`:' All done.'}`+
    (smState.run?` Working: ${smState.done} of ${smState.total} this run, ${smState.found} with samples.`:'')+(smState.msg?' '+smState.msg:'')};
const smRun=jobRunner({st:smState,todo:()=>{smT0=Date.now();return smTodo()},text:smText,prog:'smprog',btn:'smb',label:'Fetch samples',
  work:smLookup,tries:4,wait:12000,every:5,slowMsg:'MusicBrainz asked us to slow down, waiting a moment.',
  netMsg:'Could not reach MusicBrainz. Resume when you are online.',busyMsg:'MusicBrainz is busy. Resume in a few minutes.',
  apply:(r,res)=>{const k=smKey(r);recs.forEach(x=>{if(smKey(x)!=k)return;x.smd=1;if(res&&res.length)x.sm=res;else delete x.sm});artsVer++;return !!(res&&res.length)},
  after:()=>{if(view=='ex')render()}});

/* similar artists from ListenBrainz's open similar-artists data (based on what people listen to together). Kept on each
   artist as sim: [[MusicBrainz id, name], …], the twelve closest */
const siState={run:false,stop:false,done:0,total:0,found:0,msg:''};let lastLB=0;
const siTodo=()=>[...artGroups().values()].filter(o=>{const a=arts[o.k];return a&&a.m&&!a.sim}).sort((a,b)=>b.rs.length-a.rs.length);
async function siLookup(o){
  const at=Math.max(lastLB+1200,Date.now());lastLB=at;if(at>Date.now())await sleep(at-Date.now());
  let r;try{r=await fetch(`https://labs.api.listenbrainz.org/similar-artists/json?artist_mbids=${arts[o.k].m}&algorithm=session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_True_skip_30`)}catch(e){throw 'net'}
  if(r.status==429)throw 'rate';if(!r.ok&&r.status!=404)throw 'busy';
  const j=r.ok?await r.json():[];return (Array.isArray(j)?j:[]).filter(x=>x.artist_mbid&&x.name).slice(0,12).map(x=>[x.artist_mbid,x.name])}
const siText=()=>{const g=[...artGroups().keys()],f=g.filter(k=>arts[k]&&arts[k].m).length,d=g.filter(k=>arts[k]&&arts[k].sim).length;
  return `${d} of ${f} artists found on MusicBrainz have similar artists looked up.`+(siState.run?` Working: ${siState.done} of ${siState.total} this run.`:'')+(siState.msg?' '+siState.msg:'')};
const siRun=jobRunner({st:siState,todo:siTodo,text:siText,prog:'siprog',btn:'sib',label:'Fetch similar artists',
  work:siLookup,tries:4,wait:20000,every:10,saveMore:saveArts,slowMsg:'ListenBrainz asked us to slow down, waiting a moment.',
  netMsg:'Could not reach ListenBrainz. Resume when you are online.',busyMsg:'ListenBrainz is busy. Resume in a few minutes.',
  apply:(o,res)=>{arts[o.k].sim=res;artsVer++;return !!res.length},after:()=>{if(view=='ex')render()}});

/* places: each MusicBrainz area is matched to Wikidata, then followed up through "located in" (P131) to the country,
   collecting the regions it's on (P706), such as Long Island. Kept on this phone:
   mb: MusicBrainz area id → Wikidata id (0: not on Wikidata); wd: Wikidata id → {n name, up parent, reg regions, co country, x water} */
let plc={mb:{},wd:{}};try{Object.assign(plc,JSON.parse(KV.getItem('vinylPlace')||'{}'))}catch(e){}
const savePlc=()=>{try{KV.setItem('vinylPlace',JSON.stringify(plc))}catch(e){}};
let plcVer=0;const plcState={run:false,msg:''};
const WDAPI='https://www.wikidata.org/w/api.php?format=json&origin=*&';
const WDCOUNTRY=new Set(['Q6256','Q3624078','Q7275','Q3024240','Q3336843']),WDWATER=new Set(['Q4022','Q23397','Q165','Q9430','Q5107','Q39594','Q35666','Q1322134','Q12284']);
const evtTodo=()=>Object.values(arts).some(a=>a.wq&&(!(a.wq in evt.a)||!(evt.f&&a.wq in evt.f)));
// anything the place step still has to do: new areas, events, coordinates, concert cities
const plcPending=()=>gigVenues().some(k=>!(k in (plc.venue||{})))||plcAreas().some(a=>!(a in plc.mb))||evtTodo()||Object.values(evt.f||{}).some(f=>f.b&&!plc.wd[f.b])||Object.entries(plc.wd).some(([q,o])=>!('ll' in o)&&o.n!==q)||gigCities().some(k=>!(k in (plc.city||{})));
// concert cities: found on Wikidata by name, the one whose description names the country
const gigCities=()=>[...new Set(gigs.filter(g=>g.c).map(g=>g.c+'|'+(g.co||'')))];
async function cityRun(){plc.city=plc.city||{};
  gigs.forEach(g=>{const k=g.c+'|'+(g.co||'');if(g.cl&&!(k in plc.city))plc.city[k]=g.cl});  // from the export, when it has them
  const todo=gigCities().filter(k=>!(k in plc.city)),pick={};
  for(const k of todo){const [c,co]=k.split('|');
    const j=await wdJSON(WDAPI+'action=wbsearchentities&type=item&language=en&limit=7&search='+encodeURIComponent(c));
    const rs=j.search||[],hit=rs.find(r=>co&&fold(r.description||'').includes(fold(co)))||rs.find(r=>/city|town|capital|municipality|village|borough/i.test(r.description||''))||rs[0];
    if(hit)pick[k]=hit.id;else plc.city[k]=0}
  const ids=[...new Set(Object.values(pick))];
  for(let i=0;i<ids.length;i+=50){const es=(await wdJSON(WDAPI+'action=wbgetentities&props=claims&ids='+ids.slice(i,i+50).join('|'))).entities||{};
    Object.entries(pick).forEach(([k,q])=>{const en=es[q];if(!en)return;const c=(((en.claims||{}).P625||[])[0]||{}).mainsnak,v=c&&c.datavalue&&c.datavalue.value;
      plc.city[k]=v?[Math.round(v.latitude*1000)/1000,Math.round(v.longitude*1000)/1000]:0})}
  savePlc();await venueRun();
}
// venues: found on Wikidata by name, taken only when the description names the city or the place it's in is that city
const gigVenues=()=>[...new Set(gigs.filter(g=>g.v&&g.c).map(g=>g.v+'|'+g.c))];
async function venueRun(){plc.venue=plc.venue||{};
  const todo=gigVenues().filter(k=>!(k in plc.venue)),pick={};
  for(const k of todo){const [v,c]=k.split('|'),name=v.replace(/\s+[-–]\s+.*$/,'').trim();  // "Nalen - Stora Salen" → "Nalen"
    const inCity=r=>fold((r.description||'')+' '+(r.label||'')).includes(fold(c)),
      find=rs=>rs.find(r=>inCity(r)&&/venue|club|hall|arena|theat|concert|music|stadium|church|park|bar|cinema|house|garden|building|festival|scene|center|centre|hotel|museum|square|island|restaurant|trädgård|restaurang|konserthus/i.test(r.description||''))||rs.find(inCity);
    let hit=find((await wdJSON(WDAPI+'action=wbsearchentities&type=item&language=en&limit=10&search='+encodeURIComponent(name))).search||[]);
    // local venues are often described only in the local language: try the phone's language too
    const lang=(navigator.language||'en').slice(0,2).toLowerCase();
    if(!hit&&lang!='en')hit=find((await wdJSON(WDAPI+`action=wbsearchentities&type=item&language=${lang}&uselang=${lang}&limit=10&search=`+encodeURIComponent(name))).search||[]);
    if(hit)pick[k]=hit.id;else plc.venue[k]=0}
  const ids=[...new Set(Object.values(pick))];
  for(let i=0;i<ids.length;i+=50){const es=(await wdJSON(WDAPI+'action=wbgetentities&props=claims&ids='+ids.slice(i,i+50).join('|'))).entities||{};
    Object.entries(pick).forEach(([k,q])=>{const en=es[q],c=en&&(((en.claims||{}).P625||[])[0]||{}).mainsnak,v=c&&c.datavalue&&c.datavalue.value;
      plc.venue[k]=v?[Math.round(v.latitude*10000)/10000,Math.round(v.longitude*10000)/10000]:0})}
  savePlc()}
const plcAreas=()=>[...new Set(Object.values(arts).filter(a=>a.m&&(a.b||a.a)).map(a=>(a.b||a.a)[0]))];
const plcText=()=>{const a=plcAreas(),m=a.filter(x=>x in plc.mb),f=a.filter(x=>plc.mb[x]),regs=new Set();
  Object.values(plc.wd).forEach(o=>(o.reg||[]).forEach(r=>{if(plc.wd[r]&&!plc.wd[r].x)regs.add(r)}));
  return (a.length?`${f.length} of ${a.length} places connected through Wikidata${regs.size?`, with ${regs.size} regions such as ${[...regs].slice(0,2).map(r=>plc.wd[r].n).join(' and ')}`:''}.${a.length>m.length?` ${a.length-m.length} not looked up yet.`:''}`+(plcState.msg?' '+plcState.msg:'')
    :'Places are connected once artists have been looked up.')+evtText()};
const evtText=()=>{let mbn=0,wdn=0;Object.values(arts).forEach(a=>{mbn+=(a.ev||[]).length});Object.values(evt.a).forEach(l=>l.forEach(q=>{if(evt.wd[q]&&evt.wd[q].n)wdn++}));
  return mbn||wdn?` Special events: ${mbn} from MusicBrainz and ${wdn} from Wikidata.`:''};
async function wdJSON(url){let r;try{r=await fetch(url,{headers:{Accept:'application/json, application/sparql-results+json'}})}catch(e){throw 'net'}
  if(!r.ok)throw 'busy';return r.json()}
// a statement's current value: preferred over normal, never deprecated or ended
const wdBest=(en,p)=>{const cs=((en.claims||{})[p]||[]).filter(c=>c.rank!='deprecated'&&c.mainsnak.datavalue&&!(c.qualifiers&&c.qualifiers.P582));
  const pr=cs.filter(c=>c.rank=='preferred');return (pr.length?pr:cs).map(c=>c.mainsnak.datavalue.value.id).filter(Boolean)};
async function plcRun(){
  if(plcState.run)return;plcState.run=true;plcState.msg='Working...';const ui=()=>{const e=$('#plprog');if(e)e.textContent=plcText()};ui();
  try{
    // 1. MusicBrainz areas to Wikidata, 80 at a time
    const todo=plcAreas().filter(a=>!(a in plc.mb));
    for(let i=0;i<todo.length;i+=80){const ch=todo.slice(i,i+80);
      const q=`SELECT ?item ?mb WHERE { VALUES ?mb { ${ch.map(x=>'"'+x+'"').join(' ')} } ?item wdt:P982 ?mb }`;
      const j=await wdJSON('https://query.wikidata.org/sparql?format=json&query='+encodeURIComponent(q));
      ch.forEach(x=>plc.mb[x]=0);(j.results.bindings||[]).forEach(b=>{plc.mb[b.mb.value]=b.item.value.split('/').pop()});savePlc();ui()}
    plcState.msg='Connecting events, birthplaces and influences...';ui();await evtRun();
    // 2. up through the parents and regions, 50 places a request
    const need=new Set();Object.values(plc.mb).forEach(q=>{if(q&&!plc.wd[q])need.add(q)});
    Object.values(evt.f||{}).forEach(f=>{if(f.b&&!plc.wd[f.b])need.add(f.b)});
    Object.values(plc.wd).forEach(o=>[o.up,...(o.reg||[])].forEach(x=>{if(x&&!plc.wd[x])need.add(x)}));
    Object.entries(plc.wd).forEach(([q,o])=>{if(!('ll' in o)&&o.n!==q)need.add(q)});  // places from before the map get their coordinates
    for(let k=0;need.size&&k<200;k++){
      const ids=[...need].slice(0,50);ids.forEach(x=>need.delete(x));
      const es=(await wdJSON(WDAPI+'action=wbgetentities&props=labels|claims&languages=en&ids='+ids.join('|'))).entities||{};
      ids.forEach(q=>{const en=es[q];if(!en||'missing' in en){plc.wd[q]={n:q,up:'',reg:[]};return}
        const t=wdBest(en,'P31'),co=t.some(x=>WDCOUNTRY.has(x));
        const o={n:(en.labels&&en.labels.en||{}).value||q,up:co?'':(wdBest(en,'P131')[0]||''),reg:co?[]:wdBest(en,'P706').slice(0,3)};
        if(co)o.co=1;if(t.some(x=>WDWATER.has(x)))o.x=1;
        const c=(((en.claims||{}).P625||[])[0]||{}).mainsnak,v=c&&c.datavalue&&c.datavalue.value;o.ll=v?[Math.round(v.latitude*1000)/1000,Math.round(v.longitude*1000)/1000]:0;
        plc.wd[q]=o;[o.up,...o.reg].forEach(x=>{if(x&&!plc.wd[x])need.add(x)})});
      savePlc();ui();
    }
    plcState.msg='Placing your concert venues...';ui();await cityRun();
    plcState.msg='';
  }catch(e){plcState.msg=e=='net'?'Could not reach Wikidata. Try again when you are online.':'Wikidata is busy. Try again in a minute.'}
  plcVer++;plcState.run=false;ui();if(view=='ex')render();  // places and events
}
/* events from Wikidata: what each artist "participated in" (P1344), such as Live Aid or a Eurovision contest. Kept on this phone:
   a: artist's Wikidata id → event ids; wd: event id → {n name, y year} */
let evt={a:{},wd:{}};try{Object.assign(evt,JSON.parse(KV.getItem('vinylEvt')||'{}'))}catch(e){}
const saveEvt=()=>{try{KV.setItem('vinylEvt',JSON.stringify(evt))}catch(e){}};
/* f: per artist's Wikidata id, b where it started (founded in, P740, or born in, P19), i influenced by (P737),
   aw awards (P166), s and e the years it was active (P2031/P571 and P2032/P576) */
async function evtRun(){evt.f=evt.f||{};
  const qs=[...new Set(Object.values(arts).map(a=>a.wq).filter(q=>q&&(!(q in evt.a)||!(q in evt.f))))];
  for(let i=0;i<qs.length;i+=50){const ids=qs.slice(i,i+50),es=(await wdJSON(WDAPI+'action=wbgetentities&props=claims&ids='+ids.join('|'))).entities||{};
    ids.forEach(q=>{const en=es[q];evt.a[q]=en?wdBest(en,'P1344').slice(0,20):[];
      const yr=p=>{const c=((en&&en.claims||{})[p]||[]).find(c=>c.mainsnak.datavalue&&c.rank!='deprecated');return c?parseInt(String(c.mainsnak.datavalue.value.time||'').slice(1,5))||0:0};
      evt.f[q]=en?{b:wdBest(en,'P740')[0]||wdBest(en,'P19')[0]||'',i:wdBest(en,'P737').slice(0,15),aw:wdBest(en,'P166').slice(0,15),s:yr('P2031')||yr('P571'),e:yr('P2032')||yr('P576')}:{}});saveEvt()}
  const need=[...new Set([...Object.values(evt.a).flat(),...Object.values(evt.f).flatMap(f=>[...(f.i||[]),...(f.aw||[])])].filter(q=>!evt.wd[q]))];
  for(let i=0;i<need.length;i+=50){const ids=need.slice(i,i+50),es=(await wdJSON(WDAPI+'action=wbgetentities&props=labels|claims&languages=en&ids='+ids.join('|'))).entities||{};
    ids.forEach(q=>{const en=es[q],t=en&&((en.claims||{}).P585||(en.claims||{}).P580||[])[0],y=t&&t.mainsnak.datavalue?String(t.mainsnak.datavalue.value.time||'').slice(1,5):'';
      evt.wd[q]={n:en&&en.labels&&en.labels.en?en.labels.en.value:'',y}});saveEvt()}
}
function artPlace(k){const ar=arts[k];if(!ar||!ar.m)return null;const f=ar.wq&&evt.f&&evt.f[ar.wq],wb=f&&f.b&&plc.wd[f.b]?f.b:null;
  const mq=x=>x&&plc.mb[x[0]]&&plc.wd[plc.mb[x[0]]]?plc.mb[x[0]]:null;
  return mq(ar.b)||(wb&&!(ar.a&&mq(ar.a)&&!plc.wd[mq(ar.a)].co)?wb:null)||mq(ar.a)||wb}
// a place's chain upwards (itself first) and every region along it, skipping water and loops
function plcChain(q){const ch=[],reg=[];let x=q;
  while(x&&!ch.includes(x)&&ch.length<12){const o=plc.wd[x];if(!o)break;ch.push(x);(o.reg||[]).forEach(r=>{if(plc.wd[r]&&!plc.wd[r].x&&!reg.includes(r))reg.push(r)});x=o.up}
  return {ch,reg}}

/* the graph: a: artist in the collection, b: bridge artist (a member or group with no records here), p: place, l: label, g: genre.
   Each link has a kind: m member, c collaboration or alias, p from, l on the label, g genre; mo marks the member's side */
function grBuild(){
  const n=new Map(),adj=new Map(),nm={},groups=artGroups(),byM={};
  const node=(id,t,name)=>{if(!n.has(id)){n.set(id,{id,t,name,c:0});adj.set(id,new Map())}
    (nm[id]||(nm[id]={}))[name]=(nm[id][name]||0)+1;return n.get(id)};
  const link=(a,b,k,mo)=>{const e=adj.get(a).get(b)||{w:0,k,mo};e.w++;if(mo)e.mo=mo;adj.get(a).set(b,e);adj.get(b).set(a,e)};
  // collaborations in names: "A feat. B", "A vs. B" and "A with B" always count; "A & B", "A / B" and "A, B" only when
  // A or B has records of their own here, so bands like Echo & the Bunnymen stay whole
  const collabs=[];
  groups.forEach(o=>{const nm=o.name,hard=nm.split(/\s+(?:feat\.?|featuring|ft\.?|vs\.?|versus|with|starring|presents)\s+/i);
    let parts=hard.length>1?hard:[];
    const soft=(hard.length>1?hard:[nm]).flatMap(x=>x.split(/\s+(?:&|and|\+|\/)\s+|\s*,\s+/i));
    if(soft.length>1&&soft.some(x=>groups.has(artKey(artName(x)))))parts=soft;
    parts=[...new Set(parts.map(x=>artName(x)).filter(x=>x&&artKey(x)!=o.k&&!isVarious(artKey(x))&&x.length>1))];
    if(parts.length)collabs.push([o,parts])});
  groups.forEach(o=>{const a=node('a:'+o.k,'a',o.name);a.c=o.rs.length;
    o.rs.forEach(r=>{
      uniqList(r.label).split(', ').forEach(x=>{const k=labKey(x);if(!k||/^(not on label|no label|self-released)/.test(k))return;
        const l=node('l:'+k,'l',x.replace(/\s*\(\d+\)\s*$/,''));l.c++;link(a.id,l.id,'l')});
      if(r.genre){const g=node('g:'+r.genre,'g',r.genre);g.c++;link(a.id,g.id,'g')}});
    const ar=arts[o.k];if(ar&&ar.m)byM[ar.m]=a.id});
  groups.forEach(o=>{const id='a:'+o.k;o.rs.forEach(r=>(r.cr||[]).forEach(([k,did,name])=>{
    const ak=artKey(artName(name)),t=groups.has(ak)?'a:'+ak:'k:'+did;if(t==id)return;  // self-produced says nothing new
    if(!n.has(t))node(t,'k',artName(name));else if(t[0]=='k')node(t,'k',artName(name));
    // pr: who produced, on: whose record
    const e=adj.get(id).get(t)||{w:0,k:k=='f'?'c':'x',rs:[],pr:t,on:id};if(!adj.get(id).has(t)){adj.get(id).set(t,e);adj.get(t).set(id,e)}
    e.w++;const what=`${k=='p'?'produced':k=='r'?'remixed':'featured on'} ${r.title}`;if(!e.rs.includes(what)&&e.rs.length<6)e.rs.push(what);
    if(t[0]=='k')n.get(t).c++}))});
  collabs.forEach(([o,parts])=>parts.forEach(x=>{const k=artKey(x),t=groups.has(k)?'a:'+k:'b:n:'+k;if(!n.has(t))node(t,'b',x);link('a:'+o.k,t,'c')}));
  // influences (an arrow from the influence), awards, the decade an artist started, and similar artists from ListenBrainz
  const byWq={};groups.forEach(o=>{const ar=arts[o.k];if(ar&&ar.wq)byWq[ar.wq]='a:'+o.k});
  groups.forEach(o=>{const ar=arts[o.k],id='a:'+o.k,f=ar&&ar.wq&&evt.f&&evt.f[ar.wq];if(!f)return;
    (f.i||[]).forEach(q=>{const w=evt.wd[q];if(!w||!w.n)return;const t=byWq[q]||'b:w:'+q;if(t==id)return;if(!n.has(t))node(t,'b',w.n);
      let e=adj.get(id).get(t);if(!e){e={w:1,k:'i',src:t,dst:id,rs:[]};adj.get(id).set(t,e);adj.get(t).set(id,e)}else if(e.k=='i'&&e.src!=t)e.both=1});
    (f.aw||[]).forEach(q=>{const w=evt.wd[q];if(!w||!w.n)return;const t='w:'+q,nd=node(t,'w',w.n);if(!adj.get(id).has(t))nd.c++;link(id,t,'aw')});
    if(f.s>1800){const d=Math.floor(f.s/10)*10,t='d:'+d,nd=node(t,'d',d+'s');if(!adj.get(id).has(t))nd.c++;link(id,t,'era')}
    n.get(id).yrs=f.s?(f.e?`${f.s}–${f.e}`:`since ${f.s}`):''});
  const byM2={};groups.forEach(o=>{const ar=arts[o.k];if(ar&&ar.m)byM2[ar.m]='a:'+o.k});
  groups.forEach(o=>{const ar=arts[o.k],id='a:'+o.k;(ar&&ar.sim||[]).forEach(([mid,nm])=>{const t=byM2[mid];if(t&&t!=id&&!adj.get(id).has(t))link(id,t,'sim')})});
  // samples
  const byMid={};groups.forEach(o=>{const ar=arts[o.k];if(ar&&ar.m)byMid[ar.m]='a:'+o.k});
  groups.forEach(o=>{const id='a:'+o.k;o.rs.forEach(r=>(r.sm||[]).forEach(([d,mt,ot,oa,oid])=>{
    const ak=artKey(artName(oa)),t=(oid&&byMid[oid])||(groups.has(ak)?'a:'+ak:'q:'+ak);if(t==id)return;
    if(!n.has(t))node(t,'q',artName(oa));else if(t[0]=='q')node(t,'q',artName(oa));
    const src=d=='>'?t:id,dst=d=='>'?id:t,key=src+'>'+dst;
    let e=adj.get(id).get(t);if(e&&e.k!='s')return;  // already linked another way (collaboration, similar…)
    if(!e){e={w:0,k:'s',rs:[],src,dst};adj.get(id).set(t,e);adj.get(t).set(id,e)}
    else if(e.k=='s'&&e.src!=src)e.both=1;
    e.w++;const txt=d=='>'?`“${ot}” → “${mt}”`:`“${mt}” → “${ot}”`;if(!e.rs.includes(txt)&&e.rs.length<6)e.rs.push(txt);
    if(t[0]=='q'&&e.w==1)n.get(t).c++}))});
  // special events: one node per event, MusicBrainz and Wikidata merged by name
  const evId=nm=>'e:'+fold(nm).replace(/[^a-z0-9]+/g,' ').trim();
  // shown when Wikidata knows it, it's a benefit or tribute, or at least two of your artists were there; tours and "X at venue" are left out
  const evs=new Map();
  groups.forEach(o=>{const ar=arts[o.k];if(!ar||!ar.m)return;const id='a:'+o.k;
    const add=(nm,y,wd)=>{nm=evName(nm);if(!nm||/\btour\b|\s(at|@)\s/i.test(nm))return;const eid=evId(nm);if(!evs.has(eid))evs.set(eid,{nm,y,wd:false,as:new Set()});
      const e=evs.get(eid);e.as.add(id);if(wd)e.wd=true;if(y&&!e.y)e.y=y};
    (ar.ev||[]).forEach(([eid,nm,ty,y])=>add(nm,y,false));
    ((ar.wq&&evt.a[ar.wq])||[]).forEach(q=>{const w=evt.wd[q];if(w&&w.n)add(w.n,w.y,true)})});
  evs.forEach((e,eid)=>{if(!(e.wd||EVBENEFIT.test(e.nm)||e.as.size>=2))return;const nd=node(eid,'e',e.nm);nd.y=e.y;nd.c=e.as.size;e.as.forEach(a=>link(a,eid,'v'))});
  // your own concerts: acts at one venue within three days make one night or festival, when two or more played
  if(gigs.length){const ak=new Map();groups.forEach(o=>ak.set(akey(o.name),o.k));
    const byV=new Map();gigs.forEach(g=>{const k=fold(g.v+'|'+g.c);if(!byV.has(k))byV.set(k,[]);byV.get(k).push(g)});
    byV.forEach(list=>{list.sort((a,b)=>a.d<b.d?-1:1);let cl=[];const flush=()=>{const acts=[...new Set(cl.map(g=>akey(g.a)))];
      if(acts.length>=2&&acts.some(a=>ak.has(a))){const g0=cl[0],last=cl[cl.length-1],multi=g0.d!=last.d;
        const nm=multi?`${g0.v} ${g0.d.slice(0,4)}`:`${g0.v} · ${gigDate(g0.d)}`,yid='y:'+fold(g0.v+g0.d),y=node(yid,'y',nm);y.y=g0.d.slice(0,4);y.pl=gigPlace(g0);y.multi=multi;
        cl.forEach(g=>{const a=akey(g.a),t=ak.has(a)?'a:'+ak.get(a):'v:'+a;if(!n.has(t))node(t,'v',g.a);if(!adj.get(yid).has(t))y.c++;link(t,yid,'y')})}cl=[]};
      list.forEach(g=>{if(cl.length&&(Date.parse(g.d)-Date.parse(cl[cl.length-1].d))>3*864e5)flush();cl.push(g)});flush()})}
  groups.forEach(o=>{const ar=arts[o.k];if(!ar||!ar.m)return;const id='a:'+o.k;
    const pl=ar.b||ar.a,q=artPlace(o.k);if(pl||q){
      if(!q){const p=node('p:'+pl[0],'p',pl[1]);p.c++;link(id,p.id,'p')}
      else{
        // the artist links to its own place, the regions it's on and the state; the places link to each other up to the country
        const {ch,reg}=plcChain(q),pn=x=>node('p:'+x,'p',plc.wd[x].n);
        ch.forEach((x,i)=>{pn(x);if(i)link('p:'+ch[i-1],'p:'+x,'u','p:'+x)});
        reg.forEach(r=>{pn(r).r=1;const holder=ch.find(x=>(plc.wd[x].reg||[]).includes(r));link('p:'+holder,'p:'+r,'u','p:'+r);
          const up=plcChain(r).ch;up.forEach((x,i)=>{pn(x);if(i)link('p:'+up[i-1],'p:'+x,'u','p:'+x)})});
        const co=ch.findIndex(x=>plc.wd[x].co),state=co>1?ch[co-1]:null;
        const tie=[...new Set([...reg,state].filter(x=>x&&x!=q))];  // the country is one step up from the state
        link(id,'p:'+q,'p');tie.forEach(x=>link(id,'p:'+x,'w'));
        [q,...tie].forEach(x=>n.get('p:'+x).c++)}}
    (ar.r||[]).forEach(([kind,mid,name])=>{const t=byM[mid]||'b:'+mid;if(t==id)return;if(!n.has(t))node(t,'b',name);
      const k=kind.slice(0,3);link(id,t,k=='mem'||k=='sub'?'m':'c',k=='mem'||k=='sub'?(kind[3]=='>'?id:t):'')});
  });
  n.forEach((o,id)=>{o.name=Object.entries(nm[id]).sort((x,y)=>y[1]-x[1])[0][0]});
  return grCache={n,adj,at:grKey()};
}
const grKey=()=>Object.keys(evt.f||{}).length+':'+Object.values(arts).filter(a=>a.sim).length+':'+gigs.length+':'+Object.keys(evt.wd).length+':'+recs.length+':'+recs.reduce((s,r)=>s+(r.genre||'').length,0)+':'+artsVer+':'+Object.keys(arts).length+':'+plcVer+':'+Object.keys(plc.wd).length;
const grData=()=>grCache&&grCache.at==grKey()?grCache:grBuild();
// a node's neighbours: members and groups first, then collaborations, places, labels, genres; most shared records first
// members and groups keep MusicBrainz's order (founders first); the first page mixes four of them, two featured artists and two producers with the place, labels and genres
function grNbrs(id){
  const {n,adj}=grData(),es=[...adj.get(id).entries()];
  const by=k=>es.filter(e=>e[1].k==k),srt=a=>a.sort((x,y)=>y[1].w-x[1].w||n.get(x[0]).name.localeCompare(n.get(y[0]).name));
  // a place: the places above it, then the places inside it, then artists from it, most records first
  if(n.get(id).t=='p'){const up=by('u').filter(e=>e[1].mo==e[0]),down=by('u').filter(e=>e[1].mo==id),
    ar=[...by('p'),...by('w')].sort((x,y)=>n.get(y[0]).c-n.get(x[0]).c||n.get(x[0]).name.localeCompare(n.get(y[0]).name));
    down.sort((x,y)=>n.get(y[0]).c-n.get(x[0]).c);
    if(up.length+down.length+ar.length<=GPAGE)return [...up,...down,...ar].map(x=>x[0]);
    const ds=down.slice(0,4);return [...up,...ds,...ar,...down.slice(4)].map(x=>x[0])}
  const m=by('m').sort((x,y)=>(n.get(y[0]).t=='a')-(n.get(x[0]).t=='a')),c=by('c'),rest=[...by('p'),...by('w'),...by('era'),...by('i'),...by('y'),...by('v'),...by('aw'),...srt(by('l')),...srt(by('g')),...by('sim')];
  const x=srt(by('x')),sm=srt(by('s')),ms=m.slice(0,3),cs=c.slice(0,2),xs=x.slice(0,2),ss=sm.slice(0,2);
  if(m.length+c.length+x.length+sm.length+rest.length<=GPAGE)return [...m,...c,...x,...sm,...rest].map(e=>e[0]);
  return [...ms,...cs,...xs,...ss,...rest,...m.slice(ms.length),...c.slice(cs.length),...x.slice(xs.length),...sm.slice(ss.length)].map(e=>e[0]);
}
const GPAGE=11,GW=360,GH=400,GC={x:180,y:190};
function grVisible(id){
  const all=grNbrs(id),pages=Math.max(1,Math.ceil(all.length/GPAGE));if(grPage>=pages)grPage=0;
  const v=all.slice(grPage*GPAGE,grPage*GPAGE+GPAGE);return {v,more:all.length>GPAGE?all.length-v.length:0,all:all.length}
}
function grLayout(id){
  const t={},{v,more}=grVisible(id),ns=more?[...v,'+more']:v,k=ns.length;t[id]={x:GC.x,y:GC.y};
  ns.forEach((x,i)=>{const a=-Math.PI/2+i*2*Math.PI/Math.max(k,1),r=k>6?(i%2?150:116):130;t[x]={x:GC.x+Math.cos(a)*r*.95,y:GC.y+Math.sin(a)*r}});
  return t;
}
const plur=(c,w)=>`${c} ${w}${c==1?'':'s'}`;
function grDesc(id){
  const {n,adj}=grData(),o=n.get(id),es=[...adj.get(id).entries()],nb=t=>es.filter(([x,e])=>e.k==t).map(([x])=>n.get(x));
  const of=es.filter(([x,e])=>e.k=='m'&&e.mo==id).map(([x])=>n.get(x).name),has=es.filter(([x,e])=>e.k=='m'&&e.mo==x).map(([x])=>n.get(x).name);
  const ar=o.t=='a'?arts[id.slice(2)]:null,pl=o.t=='p'?[]:[...nb('p'),...nb('w').filter(x=>x.r)].map(x=>x.name);
  const parts=[];
  if(o.t=='a'){parts.push(plur(o.c,'record'));if(ar&&ar.t)parts.push(ar.t=='G'?'group':'person')}
  if(o.t=='b')parts.push('no records of their own here');
  const xs=es.filter(([x,e])=>e.k=='x'),made=xs.filter(([x,e])=>e.pr==id).map(([x])=>n.get(x).name),byp=xs.filter(([x,e])=>e.pr==x).map(([x])=>n.get(x).name);
  const list=a=>a.slice(0,3).join(', ')+(a.length>3?' and more':'');
  if(o.t=='k')parts.push(`on ${plur(o.c,'record')} in your collection`);
  if(o.t=='q')parts.push('sampled or sampling; no records of their own here');
  if(o.t=='a'&&o.yrs)parts.push('active '+o.yrs);
  if(o.t=='w')parts.push(`award · ${plur(es.length,'artist')} from your collection received it`);
  if(o.t=='d')parts.push(`${plur(es.length,'artist')} in your collection started in the ${o.name}`);
  const inf=es.filter(([x,e])=>e.k=='i'&&e.dst==id).map(([x])=>n.get(x).name),infd=es.filter(([x,e])=>e.k=='i'&&e.src==id).map(([x])=>n.get(x).name);
  if(inf.length)parts.push('influenced by '+inf.slice(0,3).join(', ')+(inf.length>3?' and more':''));if(infd.length)parts.push('an influence on '+infd.slice(0,3).join(', ')+(infd.length>3?' and more':''));
  const col=es.filter(([x,e])=>e.k=='c').map(([x])=>n.get(x).name);if(col.length)parts.push('with '+col.slice(0,3).join(', ')+(col.length>3?' and more':''));
  const aws=es.filter(([x,e])=>e.k=='aw').length;if(o.t=='a'&&aws)parts.push(plur(aws,'award'));
  const smo=es.filter(([x,e])=>e.k=='s'&&e.dst==id).length,smb=es.filter(([x,e])=>e.k=='s'&&e.src==id).length;
  if(smo)parts.push(`samples ${plur(smo,'artist')}`);if(smb)parts.push(`sampled by ${plur(smb,'artist')}`);
  if(made.length)parts.push(`produced or remixed ${list(made)}`);
  if(byp.length)parts.push(`produced or remixed by ${list(byp)}`);
  if(pl.length)parts.push('from '+pl.join(', '));
  if(of.length)parts.push('member of '+of.slice(0,3).join(', ')+(of.length>3?' and more':''));
  if(has.length)parts.push(plur(has.length,'member'));
  if(o.t=='a'){const ls=nb('l').length,gs=nb('g').map(x=>x.name);if(ls)parts.push(plur(ls,'label'));if(gs.length)parts.push(gs.slice(0,2).join(', '))}
  if(o.t=='e')parts.push(`event${o.y?' · '+o.y:''} · ${plur(es.length,'artist')} from your collection took part`);
  if(o.t=='y')parts.push(`your concert${o.multi?'s':''} · ${o.pl} · you saw ${plur(es.length,'act')} here`);
  if(o.t=='v')parts.push('you saw them live; no records of their own here');
  if(o.t=='a'){const evn=es.filter(([x,e])=>e.k=='v').length,mine=es.filter(([x,e])=>e.k=='y').length;if(evn)parts.push(plur(evn,'special event'));if(mine)parts.push(`seen live at ${plur(mine,'shared bill')}`)}
  if(o.t=='l'||o.t=='g')parts.push(`${o.t=='l'?'label':'genre'}, ${plur(o.c,'record')} by ${plur(es.length,'artist')}`);
  if(o.t=='p'){const q=id.slice(2),w=plc.wd[q],up=w?plcChain(q).ch.slice(1).map(x=>plc.wd[x].n):[],ons=w?plcChain(q).reg.map(x=>plc.wd[x].n):[];
    parts.push(o.r?'region':'place');if(up.length)parts.push('in '+up.slice(0,3).join(', '));if(ons.length)parts.push('on '+ons.join(', '));
    const na=es.filter(([x,e])=>e.k=='p'||e.k=='w').length;parts.push(`${plur(na,'artist')} from here in your collection`)}
  const s=parts.join(' · ');return s[0].toUpperCase()+s.slice(1);
}
const GES={i:'stroke="var(--s3)" stroke-width="1.5" stroke-dasharray="6 3"',aw:'stroke="var(--ink)" stroke-width="1" stroke-dasharray="1 2"',era:'stroke="var(--mute)" stroke-width="1" stroke-dasharray="3 3"',sim:'stroke="var(--hl)" stroke-width="1.5" stroke-dasharray="1 4"',s:'stroke="var(--az)" stroke-width="1.5"',v:'stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="1 3"',y:'stroke="var(--hl)" stroke-width="1.5" stroke-dasharray="1 3"',x:'stroke="var(--s2)" stroke-width="1.5" stroke-dasharray="6 3"',m:'stroke="var(--hl)" stroke-width="1.5"',c:'stroke="var(--hl)" stroke-width="1.5" stroke-dasharray="5 3"',p:'stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="2 3"',
  l:'stroke="var(--mute)" stroke-width="1.5"',w:'stroke="var(--mute)" stroke-width="1.5" stroke-dasharray="2 3"',u:'stroke="var(--ink)" stroke-width="1"',g:'stroke="var(--mute)" stroke-width="1.5" stroke-dasharray="6 4"'};
function grDraw(P,A){
  const g=$('#gsvg');if(!g)return;const {n,adj}=grData();let h='';
  const ids=Object.keys(P),seen=new Set(ids);
  ids.forEach(a=>{if(a=='+more')return;adj.get(a)&&adj.get(a).forEach((e,b)=>{if(a<b&&seen.has(b)&&(a==grCenter||b==grCenter)){const al=Math.min(A[a]||0,A[b]||0);if(al<.02)return;
    h+=`<line x1="${P[a].x.toFixed(1)}" y1="${P[a].y.toFixed(1)}" x2="${P[b].x.toFixed(1)}" y2="${P[b].y.toFixed(1)}" ${GES[e.k]} opacity="${al.toFixed(2)}"/>`;
    if(e.k=='s'||e.k=='i'){const ac=e.k=='i'?'var(--s3)':'var(--az)',arrow=(f,t)=>{const dx=P[t].x-P[f].x,dy=P[t].y-P[f].y,l=Math.hypot(dx,dy)||1,ux=dx/l,uy=dy/l,ex=P[t].x-ux*(t==grCenter?17:12),ey=P[t].y-uy*(t==grCenter?17:12);
      return `<polygon points="${(ex+ux*7).toFixed(1)},${(ey+uy*7).toFixed(1)} ${(ex-uy*4).toFixed(1)},${(ey+ux*4).toFixed(1)} ${(ex+uy*4).toFixed(1)},${(ey-ux*4).toFixed(1)}" fill="${ac}" opacity="${al.toFixed(2)}"/>`};
      h+=arrow(e.src,e.dst);if(e.both)h+=arrow(e.dst,e.src)}}})});
  if(P['+more']&&(A['+more']||0)>.02){const m=P['+more'];h+=`<line x1="${GC.x}" y1="${GC.y}" x2="${m.x.toFixed(1)}" y2="${m.y.toFixed(1)}" stroke="var(--line2)" stroke-width="1" stroke-dasharray="1 4" opacity="${A['+more'].toFixed(2)}"/>`}
  ids.forEach(id=>{const al=A[id]||0;if(al<.02)return;const {x,y}=P[id],c=id==grCenter,r=c?13:8;let sh,lbl;
    if(id=='+more'){const {more}=grVisible(grCenter);sh=`<circle cx="${x}" cy="${y}" r="15" fill="var(--bg)" stroke="var(--line2)" stroke-width="1.5" stroke-dasharray="3 3"/><text x="${x}" y="${y+4}" text-anchor="middle" fill="var(--ink)" font-size="11" font-weight="700">+${more}</text>`;lbl='more'}
    else{const o=n.get(id);lbl=o.name.length>15?o.name.slice(0,14)+'…':o.name;
      if(o.t=='a')sh=`<circle cx="${x}" cy="${y}" r="${r}" fill="var(--hl)"/>`;
      else if(o.t=='b')sh=`<circle cx="${x}" cy="${y}" r="${r-1}" fill="var(--bg)" stroke="var(--hl)" stroke-width="1.5"/>`;
      else if(o.t=='e'||o.t=='y'){const w=r*2.4,h=r*1.6,c=o.t=='y'?'var(--hl)':'var(--ink)';
        sh=`<path d="M${x-w/2} ${y-h/2}h${w}v${h*.32}a${h*.18} ${h*.18} 0 0 0 0 ${h*.36}v${h*.32}h${-w}v${-h*.32}a${h*.18} ${h*.18} 0 0 0 0 ${-h*.36}z" fill="var(--bg)" stroke="${c}" stroke-width="1.5"/><line x1="${x-w*.18}" y1="${y-h/2+2}" x2="${x-w*.18}" y2="${y+h/2-2}" stroke="${c}" stroke-width="1" stroke-dasharray="1.5 2"/>`}
      else if(o.t=='v')sh=`<circle cx="${x}" cy="${y}" r="${r-1}" fill="var(--bg)" stroke="var(--ink)" stroke-width="1.5"/>`;
      else if(o.t=='w')sh=`<polygon points="${[...Array(10)].map((_,i)=>{const a=-Math.PI/2+i*Math.PI/5,rr=i%2?r*.45:r+1;return (x+Math.cos(a)*rr).toFixed(1)+','+(y+Math.sin(a)*rr).toFixed(1)}).join(' ')}" fill="var(--bg)" stroke="var(--ink)" stroke-width="1.5"/>`;
      else if(o.t=='d')sh=`<circle cx="${x}" cy="${y}" r="${r-1}" fill="var(--bg)" stroke="var(--mute)" stroke-width="1.5" stroke-dasharray="2 2"/><circle cx="${x}" cy="${y}" r="1.8" fill="var(--mute)"/>`;
      else if(o.t=='q')sh=`<circle cx="${x}" cy="${y}" r="${r-1}" fill="var(--bg)" stroke="var(--az)" stroke-width="1.5"/>`;
      else if(o.t=='k')sh=`<circle cx="${x}" cy="${y}" r="${r-1}" fill="var(--bg)" stroke="var(--s2)" stroke-width="1.5"/>`;
      else if(o.t=='p')sh=`<rect x="${x-r+2}" y="${y-r+2}" width="${2*r-4}" height="${2*r-4}" transform="rotate(45 ${x} ${y})" fill="var(--bg)" stroke="var(--ink)" stroke-width="1.5"/>`;
      else if(o.t=='l')sh=`<rect x="${x-r+1}" y="${y-r+1}" width="${2*r-2}" height="${2*r-2}" fill="var(--thumb)" stroke="var(--mute)" stroke-width="1.5"/>`;
      else{const q=r+1;sh=`<polygon points="${[0,1,2,3,4,5].map(i=>{const a=Math.PI/6+i*Math.PI/3;return (x+Math.cos(a)*q).toFixed(1)+','+(y+Math.sin(a)*q).toFixed(1)}).join(' ')}" fill="var(--bg)" stroke="var(--ink)" stroke-width="1.5"/>`}}
    h+=`<g class="gn" data-gid="${esc(id)}" opacity="${al.toFixed(2)}" role="button" aria-label="${esc(id=='+more'?'Show more':n.get(id).name)}">${c?`<circle cx="${x}" cy="${y}" r="20" fill="none" stroke="var(--hl)" stroke-opacity=".4"/>`:''}${sh}${id=='+more'?'':`<text x="${Math.min(GW-lbl.length*(c?3.7:3.4)-3,Math.max(lbl.length*(c?3.7:3.4)+3,x)).toFixed(1)}" y="${y+(c?29:22)}" text-anchor="middle" fill="${c?'var(--hl-t)':'var(--ink)'}" font-size="${c?12:11}" font-weight="${c?700:500}">${esc(lbl)}</text>`}<circle cx="${x}" cy="${y}" r="22" fill="transparent"/></g>`});
  g.innerHTML=h;
  g.querySelectorAll('.gn').forEach(e=>e.onclick=()=>{const id=e.dataset.gid;if(id=='+more'){grPage++;grGo(grCenter,true)}else grGo(id)});
}
function grInfo(){
  const {n}=grData(),o=n.get(grCenter),{all}=grVisible(grCenter);
  const btn={a:'Show records',l:'Show records on this label',g:'Show records in this genre',k:'Show records they worked on'}[o.t];
  // which records stand behind the producer links: "Depeche Mode: produced Violator"
  const cut=t=>t.length>46?t.slice(0,44)+'…':t;
  const cr=[...grData().adj.get(grCenter).entries()].filter(([x,e])=>e.k=='x').slice(0,4).map(([x,e])=>{const w=esc(e.rs.slice(0,2).map(cut).join(', '))+(e.rs.length>2?' and more':'');
    return e.on==grCenter?`${esc(n.get(e.pr).name)} ${w}`:`${w} · ${esc(n.get(e.on).name)}`});
  // "Steely Dan “Peg” → De La Soul “Eye Know”"
  const sm=[...grData().adj.get(grCenter).entries()].filter(([x,e])=>e.k=='s').slice(0,4).map(([x,e])=>{const [f,t]=e.rs[0].split(' → ');
    return `${esc(n.get(e.src).name)} ${esc(cut(f))} → ${esc(n.get(e.dst).name)} ${esc(cut(t))}${e.rs.length>1?` and ${e.rs.length-1} more`:''}`});
  const ar0=o.t=='a'&&arts[grCenter.slice(2)],own=new Set(Object.values(arts).map(a=>a.m).filter(Boolean)),dig=ar0&&ar0.sim?ar0.sim.filter(([m])=>!own.has(m)).slice(0,6).map(x=>x[1]):[];
  $('#ginfo').innerHTML=`<b>${esc(o.name)}</b><p class="mute" style="margin:4px 0 0">${esc(grDesc(grCenter))}${all>GPAGE?` · showing ${grPage*GPAGE+1}–${Math.min(all,(grPage+1)*GPAGE)} of ${all}, ${(grPage+1)*GPAGE>=all?'tap +more to start over':'tap +more for the next'}`:''}</p>${cr.length?`<p class="mute gcred">${cr.join('<br>')}</p>`:''}${sm.length?`<p class="mute gcred gsm">${sm.join('<br>')}</p>`:''}${dig.length?`<p class="mute gcred gsim">Similar, not in your collection: ${esc(dig.join(', '))}</p>`:''}${btn?`<button class="btn" data-gshow="${esc(grCenter)}">${btn}</button>`:''}`;
  {const L=grTrail.length,pv=L>1?grTrail[L-2]:null;$('#gcrumb').innerHTML=`<b>${esc(o.name)}</b>${pv?`<button data-gtr="${L-2}" aria-label="Back to ${esc(n.get(pv).name)}">‹ ${esc(n.get(pv).name)}</button>`:''}`}
}
// make a node the centre; the trail remembers the last few steps
/* Wander: the graph moves on by itself every few seconds, to a neighbour it hasn't just visited (artists more often than
   labels or genres). Tapping anything, or leaving the graph, stops it */
let wanderT=0;
const WAN_IC='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17c3-6 6 2 9-4s6 2 9-5"/><circle cx="3" cy="17" r="1.6"/><circle cx="21" cy="8" r="1.6"/></svg>';
const wanSet=on=>{const b=$('#gwan');if(!b)return;b.classList.toggle('on',on);b.setAttribute('aria-pressed',on);b.setAttribute('aria-label',on?'Stop wandering':'Wander');b.title=on?'Stop wandering':'Wander'};
function wanderStop(){clearInterval(wanderT);wanderT=0;wanSet(false)}
function wanderStep(){if(view!='ex'||exTab!='graph'||grMode!='graph'||!$('#gsvg')||sheetOpen){wanderStop();return}
  const {n}=grData(),recent=new Set(grTrail.slice(-5)),all=grNbrs(grCenter).filter(x=>n.has(x)),pool=all.filter(x=>!recent.has(x));
  const c=pool.length?pool:all;if(!c.length)return;
  const w=x=>{const t=n.get(x).t;return t=='a'?6:'bkqeywd'.includes(t)?2:t=='p'?2:1};
  grGo(wpick(c,w),false,true)}
function wanderToggle(){if(wanderT){wanderStop();return}wanderT=setInterval(wanderStep,4200);wanSet(true);wanderStep()}
function grGo(id,samePage,byWander){if(!byWander&&wanderT)wanderStop();
  const {n}=grData();if(!n.has(id))return;
  if(!samePage)grPage=0;
  if(grTrail[grTrail.length-1]!=id){const j=grTrail.indexOf(id);grTrail=j>=0?grTrail.slice(0,j+1):[...grTrail,id];if(grTrail.length>5)grTrail=grTrail.slice(-5)}
  const from={...grPos},fa={...grAlpha},to=grLayout(id),ta={};Object.keys(to).forEach(k=>ta[k]=1);
  const origin=grPos[id]||GC;Object.keys(to).forEach(k=>{if(!from[k]||!(fa[k]>0)){from[k]={...origin};fa[k]=0}});
  Object.keys(from).forEach(k=>{if(!to[k])to[k]={...from[k]}});
  grCenter=id;grSave();grInfo();cancelAnimationFrame(grAnim);
  const D=matchMedia('(prefers-reduced-motion: reduce)').matches?0:480,t0=performance.now();
  const step=now=>{let p=D?Math.min(1,(now-t0)/D):1;p=1-Math.pow(1-p,3);const P={},A={};
    Object.keys(to).forEach(k=>{P[k]={x:from[k].x+(to[k].x-from[k].x)*p,y:from[k].y+(to[k].y-from[k].y)*p};A[k]=(fa[k]||0)+((ta[k]||0)-(fa[k]||0))*p});
    grDraw(P,A);if(p<1)grAnim=requestAnimationFrame(step);else{grPos={};grAlpha={};Object.keys(ta).forEach(k=>{grPos[k]=to[k];grAlpha[k]=1});grDraw(grPos,grAlpha)}};
  grAnim=requestAnimationFrame(step);
}
function graphHTML(){
  // one bar: where you are (and one step back) until you tap the magnifier, then the search field
  return `<div class="gbar" id="gbar"><div class="gloc" id="gcrumb"></div>
    <input type="search" id="gq" placeholder="Find an artist, label or genre" aria-label="Find an artist, label or genre" autocomplete="off" autocapitalize="off" enterkeyhint="search">
    <button class="gbi" id="gsrb" aria-label="Search" title="Search">${SR_IC}</button>
    <button class="gbi" id="gtv" aria-label="TV mode" title="TV mode">${TV_IC}</button>
    <button class="gbi gwan${wanderT?' on':''}" id="gwan" data-gwan="1" aria-pressed="${!!wanderT}" aria-label="${wanderT?'Stop wandering':'Wander'}" title="${wanderT?'Stop wandering':'Wander'}">${WAN_IC}</button></div>
  <div class="chips" id="gres" style="margin:6px 0 0"></div>
  <div class="vfit gbox" id="gbox"><svg id="gsvg" viewBox="0 0 ${GW} ${GH}" role="group" aria-label="Graph of artists, labels and genres"></svg>
    <button class="fx gkeyb" id="gkeyb" aria-expanded="false" aria-controls="gkeyc" aria-label="Key" title="Key">◇</button>
    <div class="gkey" id="gkeyc" hidden><span><svg width="14" height="14"><circle cx="7" cy="7" r="6" fill="var(--hl)"/></svg>Artist</span><span><svg width="14" height="14"><rect x="1" y="1" width="12" height="12" fill="var(--thumb)" stroke="var(--mute)" stroke-width="1.5"/></svg>Label</span><span><svg width="16" height="16"><polygon points="14,8 11,13.2 5,13.2 2,8 5,2.8 11,2.8" fill="none" stroke="var(--ink)" stroke-width="1.5"/></svg>Genre</span><span><svg width="14" height="14"><circle cx="7" cy="7" r="5" fill="none" stroke="var(--hl)" stroke-width="1.5"/></svg>Member or group, no records here</span><span><svg width="14" height="14"><rect x="3" y="3" width="8" height="8" transform="rotate(45 7 7)" fill="none" stroke="var(--ink)" stroke-width="1.5"/></svg>Place</span><span><svg width="14" height="14"><circle cx="7" cy="7" r="5" fill="none" stroke="var(--s2)" stroke-width="1.5"/></svg>Producer or remixer</span><span><svg width="18" height="14"><path d="M2 3h14v2.5a1.5 1.5 0 0 0 0 3v2.5h-14v-2.5a1.5 1.5 0 0 0 0-3z" fill="none" stroke="var(--ink)" stroke-width="1.5"/></svg>Special event</span><span><svg width="18" height="14"><path d="M2 3h14v2.5a1.5 1.5 0 0 0 0 3v2.5h-14v-2.5a1.5 1.5 0 0 0 0-3z" fill="none" stroke="var(--hl)" stroke-width="1.5"/></svg>Your concert</span><span><svg width="22" height="14"><line x1="2" y1="7" x2="15" y2="7" stroke="var(--az)" stroke-width="1.5"/><polygon points="20,7 14,4 14,10" fill="var(--az)"/></svg>Sampled into</span><span><svg width="22" height="14"><line x1="2" y1="7" x2="15" y2="7" stroke="var(--s3)" stroke-width="1.5" stroke-dasharray="4 2"/><polygon points="20,7 14,4 14,10" fill="var(--s3)"/></svg>Influenced</span><span><svg width="16" height="16"><polygon points="8,1 9.8,6 15,6 10.8,9.2 12.4,14.5 8,11.3 3.6,14.5 5.2,9.2 1,6 6.2,6" fill="none" stroke="var(--ink)" stroke-width="1.5"/></svg>Award</span><span><svg width="14" height="14"><circle cx="7" cy="7" r="5" fill="none" stroke="var(--mute)" stroke-width="1.5" stroke-dasharray="2 2"/></svg>Decade started</span><span><svg width="22" height="14"><line x1="2" y1="7" x2="20" y2="7" stroke="var(--hl)" stroke-width="1.5" stroke-dasharray="1 3"/></svg>Similar</span><p class="mute gkh">${(()=>{const g=artGroups();let d=0;g.forEach((o,k)=>{if(arts[k])d++});return d<g.size?`Band members, groups and places come from <b>Data → Lookups → Artist connections</b>: ${d} of ${g.size} artists looked up so far.`:'Band members, groups and places come from MusicBrainz.'})()}</p></div>
    <div class="ginfo vinfo" id="ginfo"></div></div>`;
}
function grMount(){
  const {n}=grData();if(!n.size){$('#ginfo').innerHTML='<p class="mute">No artists yet. Import your CSV in the Data tab.</p>';return}
  grTrail=grTrail.filter(x=>n.has(x));
  if(!grCenter||!n.has(grCenter)){grCenter=[...n.values()].filter(o=>o.t=='a').sort((a,b)=>b.c-a.c)[0].id;grTrail=[]}
  grPos={};grAlpha={};const c=grCenter;grCenter=null;grGo(c,true);
  const q=$('#gq'),res=$('#gres');
  q.oninput=()=>{const w=fold(q.value).trim();if(!w){res.innerHTML='';return}
    const hits=[...n.values()].filter(o=>fold(o.name).includes(w)).sort((a,b)=>(fold(b.name).startsWith(w)-fold(a.name).startsWith(w))||b.c-a.c).slice(0,8);
    res.innerHTML=hits.length?hits.map(o=>`<button class="chip" data-gn="${esc(o.id)}">${esc(o.name)}<span class="fn">${o.t=='a'?o.c:o.t=='l'?'label':'genre'}</span></button>`).join(''):'<p class="mute" style="margin:0">Nothing found.</p>'};
  q.onkeydown=e=>{if(e.key=='Enter')e.target.blur();if(e.key=='Escape'){q.value='';res.innerHTML='';gSearch(false)}};
  q.onblur=()=>setTimeout(()=>{if(!q.value.trim()&&!res.innerHTML)gSearch(false)},200);
  $('#gtv').onclick=tvOpen;
  $('#gsrb').onclick=()=>{if($('#gbar').classList.contains('srch')){q.value='';res.innerHTML='';gSearch(false)}else gSearch(true)};
}

/* TV mode: the graph full screen and sideways, wandering by itself, for casting the phone's screen to a TV.
   Big names, the next step glowing, a timer line along the bottom, and the artist's covers down the right side.
   A tap (or back) leaves it and opens the graph where it stopped */
let tv=null;const TV_STEP=9000;
const TV_IC='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="4.5" width="19" height="13"/><path d="M8 21h8M12 17.5V21"/></svg>';
function tvShape(o,big){const r=big?16:9,t=o.t;
  if(t=='a')return `<circle r="${r}" fill="var(--hl)"/>`;
  if(t=='l')return `<rect x="${-r}" y="${-r}" width="${2*r}" height="${2*r}" fill="var(--thumb)" stroke="var(--mute)" stroke-width="1.5"/>`;
  if(t=='g'){const q=r*1.15;return `<polygon points="${[0,1,2,3,4,5].map(i=>{const a=Math.PI/3*i;return (Math.cos(a)*q).toFixed(1)+','+(Math.sin(a)*q).toFixed(1)}).join(' ')}" fill="var(--bg)" stroke="var(--ink)" stroke-width="1.5"/>`}
  if(t=='p')return `<rect x="${-r*.8}" y="${-r*.8}" width="${r*1.6}" height="${r*1.6}" transform="rotate(45)" fill="var(--bg)" stroke="var(--ink)" stroke-width="1.5"/>`;
  if(t=='e'||t=='y')return `<rect x="${-r}" y="${-r*.6}" width="${2*r}" height="${r*1.2}" fill="var(--bg)" stroke="${t=='y'?'var(--hl)':'var(--ink)'}" stroke-width="1.5"/>`;
  const c={k:'var(--s2)',q:'var(--az)',b:'var(--hl)',v:'var(--ink)',w:'var(--ink)',d:'var(--mute)'}[t]||'var(--mute)';
  return `<circle r="${r-1}" fill="var(--bg)" stroke="${c}" stroke-width="1.5"/>`}
// the records behind a node: an artist's own, otherwise one from each of its artists
function tvRecs(id){const {n}=grData(),o=n.get(id),G=artGroups();
  if(o.t=='a'){const g=G.get(id.slice(2));return g?g.rs.slice().sort((a,b)=>(cov[ridOf(b)]?.u?1:0)-(cov[ridOf(a)]?.u?1:0)):[]}
  return grNbrs(id).filter(x=>n.get(x)?.t=='a').map(x=>G.get(x.slice(2))?.rs[0]).filter(Boolean)}
function tvNext(){const {n}=grData(),recent=new Set(tv.trail.slice(-6)),all=grNbrs(tv.c).filter(x=>n.has(x)),pool=all.filter(x=>!recent.has(x)),c=pool.length?pool:all;
  if(!c.length)return null;const {adj}=grData();
  // dead ends (only a link back) are picked rarely, so the walk keeps going
  const w=x=>{const t=n.get(x).t;return (t=='a'?6:'bkqeywd'.includes(t)?2:t=='p'?2:1)*((adj.get(x)?.size||0)>1?1:.15)};return wpick(c,w)}
// sideways: caption column on the left, graph in the middle, covers on the right; upright: graph above the caption
function tvLayout(){const el=tv.el,W=el.clientWidth,H=el.clientHeight,side=W>H,sq=side?Math.min(H*.22,W*.15):0;
  if(!side)return {W,H,sq,cx:W/2,cy:H*.38,rx:W*.34,ry:H*.22};
  const x0=W*.3,x1=W-sq-W*.06-30;return {W,H,sq,cx:(x0+x1)/2,cy:H*.5,rx:(x1-x0)/2-60,ry:H*.34}}
function tvDraw(){if(!tv)return;const {n,adj}=grData(),L=tvLayout(),id=tv.c,o=n.get(id);if(!o)return;
  const nb=grNbrs(id).filter(x=>n.has(x)).slice(0,8);if(tv.next&&!nb.includes(tv.next))nb[nb.length?nb.length-1:0]=tv.next;
  const pos=new Map([[id,[L.cx,L.cy]]]);nb.forEach((x,i)=>{const a=-Math.PI/2+i*2*Math.PI/Math.max(nb.length,1)+(nb.length%2?0:Math.PI/nb.length);pos.set(x,[L.cx+Math.cos(a)*L.rx,L.cy+Math.sin(a)*L.ry])});
  const sv=tv.el.querySelector('svg');sv.setAttribute('viewBox',`0 0 ${L.W} ${L.H}`);
  const eg=sv.querySelector('.tve'),ng=sv.querySelector('.tvnodes');
  // links fade out, nodes glide to their new places, then the new links fade in
  eg.style.opacity=0;
  const have=new Map([...ng.children].map(g=>[g.dataset.id,g]));
  have.forEach((g,k)=>{if(!pos.has(k)){g.style.opacity=0;setTimeout(()=>g.remove(),900)}});
  pos.forEach(([x,y],k)=>{let g=have.get(k);const big=k==id,on=n.get(k);
    const lab=`<text y="${big?40:28}" text-anchor="middle" class="${big?'tvc':''}">${esc(!big&&on.name.length>20?on.name.slice(0,19)+'…':on.name)}</text>`;
    if(!g){g=document.createElementNS('http://www.w3.org/2000/svg','g');g.dataset.id=k;g.style.opacity=0;const from=pos.get(tv.prev)||[x,y];g.style.transform=`translate(${from[0]}px,${from[1]}px)`;ng.appendChild(g);requestAnimationFrame(()=>requestAnimationFrame(()=>{g.style.opacity=1;g.style.transform=`translate(${x}px,${y}px)`}))}
    else{g.style.opacity=1;g.style.transform=`translate(${x}px,${y}px)`}
    g.innerHTML=tvShape(on,big)+lab});
  clearTimeout(tv.et);tv.et=setTimeout(()=>{if(!tv)return;const a=adj.get(id);
    eg.innerHTML=nb.map(x=>{const e=a&&a.get(x),[x1,y1]=pos.get(id),[x2,y2]=pos.get(x);return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${e&&GES[e.k]?GES[e.k]:'stroke="var(--line2)" stroke-width="1"'}/>`}).join('')+
      (tv.next&&pos.has(tv.next)?(()=>{const [x1,y1]=pos.get(id),[x2,y2]=pos.get(tv.next);return `<line class="tvnx" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`})():'');
    eg.style.opacity=1},950);
  // caption, next step, covers
  const rs=tvRecs(id),titles=[...new Set(rs.map(r=>r.title))].slice(0,3);
  tv.el.querySelector('.tvcap').innerHTML=`<b>${esc(o.name)}</b><span>${esc(grDesc(id))}</span>${o.t=='a'&&titles.length?`<span class="tvt">${titles.map(esc).join(' · ')}</span>`:''}`;
  tv.el.querySelector('.tvnext').textContent=tv.next?'Next · '+n.get(tv.next).name:'';
  const st=tv.el.querySelector('.tvstrip');st.style.width=L.sq?L.sq+'px':'0';
  st.innerHTML=L.sq?rs.slice(0,3).map((r,i)=>`<div class="tvsq${i?'':' on'}">${bigArtHTML(r)}</div>`).join(''):'';
  st.querySelectorAll('.thumb[data-cv]').forEach(t=>paintCover(t.dataset.cv));covScan();
  const pg=tv.el.querySelector('.tvprog');pg.style.transition='none';pg.style.width='0';requestAnimationFrame(()=>requestAnimationFrame(()=>{pg.style.transition=`width ${TV_STEP}ms linear`;pg.style.width='100%'}))}
function tvStep(){if(!tv)return;const nx=tv.next||tvNext();if(!nx){tvDraw();return}
  tv.prev=tv.c;tv.c=nx;tv.trail.push(nx);if(tv.trail.length>20)tv.trail.shift();tv.next=tvNext();tvDraw()}
async function tvOpen(){if(tv||!grCenter)return;wanderStop();
  const el=document.createElement('div');el.id='tv';el.innerHTML=`<svg aria-hidden="true"><g class="tve"></g><g class="tvnodes"></g></svg>
    <div class="tvmark"><i></i>CRATE · 探索</div><div class="tvnext"></div><div class="tvstrip"></div><div class="tvcap" aria-live="polite"></div><div class="tvprog"></div>
    <div class="tvturn">Turn the phone sideways</div>`;
  document.body.appendChild(el);tv={el,c:grCenter,prev:null,trail:[grCenter],next:null,lock:null,t:0,et:0};tv.next=tvNext();
  try{history.pushState({tv:1,...navState()},'')}catch(e){}
  el.onclick=()=>history.back();
  try{await document.documentElement.requestFullscreen({navigationUI:'hide'})}catch(e){}
  try{await screen.orientation.lock('landscape')}catch(e){}
  try{tv.lock=await navigator.wakeLock.request('screen')}catch(e){}
  if(!tv)return;tvDraw();tv.t=setInterval(tvStep,TV_STEP);tv.rz=()=>tvDraw();addEventListener('resize',tv.rz)}
function tvClose(){if(!tv)return;const t=tv;tv=null;clearInterval(t.t);clearTimeout(t.et);removeEventListener('resize',t.rz);
  try{t.lock&&t.lock.release()}catch(e){}try{screen.orientation.unlock()}catch(e){}
  if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});t.el.remove();
  // the graph opens where the TV stopped
  if(t.c&&t.c!==grCenter&&grData().n.has(t.c)){grTrail=[...grTrail,t.c].slice(-12);grCenter=t.c;grSave();if(view=='ex'&&exTab=='graph'&&grMode=='graph')render()}}
function gSearch(on){const b=$('#gbar'),q=$('#gq'),sb=$('#gsrb');if(!b)return;b.classList.toggle('srch',on);
  if(sb){sb.innerHTML=on?X_IC:SR_IC;sb.setAttribute('aria-label',on?'Close search':'Search')}if(on)q.focus()}
/* Explore → Lab → Quiz: two games built fresh from the graph each time.
   Three of a kind: nine names, three groups of three (members of a band, from a place, on a label, a genre).
   Five questions: which band, where from, which label, which year, which one doesn't belong. */
let grMode='knowledge';try{const m=KV.getItem('vinylGraphMode');grMode=m=='quiz'||m=='games'?m:'knowledge'}catch(e){}
let qzStat={best:0,games:0,grids:0};try{Object.assign(qzStat,JSON.parse(KV.getItem('vinylQuiz')||'{}'))}catch(e){}
if(qzStat.cov&&!qzStat.covPix){qzStat.covPix=qzStat.cov;delete qzStat.cov}
const qzSave=()=>{try{KV.setItem('vinylQuiz',JSON.stringify(qzStat))}catch(e){}};
let qz={mode:'home'};
const shuf=a=>{for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
const rnd=a=>a[Math.floor(Math.random()*a.length)];
// every group of three or more in the graph: a band's members, the artists from a place, on a label, in a genre
function qzFacts(){
  const {n,adj}=grData(),groups=[];
  n.forEach((o,id)=>{const es=[...adj.get(id).entries()];let items=[],kind,title;
    if(o.t=='a'||o.t=='b'){items=es.filter(([x,e])=>e.k=='m'&&e.mo==x).map(([x])=>x);kind='m';title='Members of '+o.name}
    else if(o.t=='p'){const w=plc.wd[id.slice(2)];if(w&&(w.co||(o.r&&w.up&&plc.wd[w.up]&&plc.wd[w.up].co)))return;items=es.filter(([x,e])=>e.k=='p'||e.k=='w').map(([x])=>x);kind='p';title='From '+o.name}
    else if(o.t=='l'){items=es.map(([x])=>x);kind='l';title='On '+o.name}
    else if(o.t=='e'||o.t=='y'){items=es.map(([x])=>x);kind='e';title=o.t=='y'?'You saw them at '+o.name:'Took part in '+o.name}
    else if(o.t=='g'){items=es.map(([x])=>x);kind='g';title='Genre: '+o.name}
    else kind='';
    if(kind&&items.length>=3)groups.push({id,kind,title,name:o.name,items:new Set(items)});
    const px=es.filter(([x,e])=>e.k=='x'&&e.pr==id).map(([x])=>x);if((o.t=='k'||o.t=='a')&&px.length>=3&&kind!='x')groups.push({id,kind:'x',title:'Produced by '+o.name,name:o.name,items:new Set(px)})});
  return {n,adj,groups};
}
const wpick=(a,w)=>{const t=a.reduce((s,x)=>s+w(x),0);let r=Math.random()*t;for(const x of a){r-=w(x);if(r<=0)return x}return a[a.length-1]};
// three groups, of different kinds when possible, each with three names that belong to it and to neither of the other two
function qzGrid(){
  const {n,groups}=qzFacts(),W={m:5,x:5,e:5,p:4,l:2,g:1};if(groups.length<3)return null;
  for(let t=0;t<400;t++){
    const pick=[],kinds=new Set();
    for(let i=0;i<3;i++){const c=groups.filter(g=>!pick.includes(g)&&(t>200||!kinds.has(g.kind)));if(!c.length)break;const g=wpick(c,g=>W[g.kind]);pick.push(g);kinds.add(g.kind)}
    if(pick.length<3)continue;
    const items=pick.map(g=>shuf([...g.items].filter(x=>pick.filter(h=>h.items.has(x)).length==1&&n.get(x).name.length<=26).slice(0,g.kind=='m'?5:99)).slice(0,3));  // long names don't fit a tile
    if(items.some(a=>a.length<3))continue;
    const all=items.flat();if(new Set(all.map(x=>fold(n.get(x).name))).size<9)continue;
    return {groups:pick.map((g,i)=>({id:g.id,title:g.title,items:items[i]})),left:shuf(all),sel:[],solved:[],miss:0,msg:''};
  }
  return null;
}
// how alike two nodes are: shared genres, labels and places, for wrong answers that aren't too easy
function qzSim(a,b){const {adj}=grData(),A=adj.get(a),B=adj.get(b);if(!A||!B)return 0;let s=0;A.forEach((e,x)=>{if(B.has(x))s+=e.k=='g'?2:e.k=='p'||e.k=='w'?2:1});return s}
function qzNear(target,pool,exclude,k=3){
  const c=shuf(pool.filter(x=>x!=target&&!exclude.has(x))).map(x=>[x,qzSim(target,x)+Math.random()]).sort((a,b)=>b[1]-a[1]).slice(0,10);
  return shuf(c).slice(0,k).map(x=>x[0]);
}
const qzLink=id=>{const o=grData().n.get(id);return o?`<button class="qlink" data-qgo="${esc(id)}">${esc(o.name)}</button>`:''};
// the question makers; each returns null when the collection can't support it
const QZ={
  member(){const {n,adj}=grData(),pairs=[];adj.forEach((m,id)=>m.forEach((e,x)=>{if(e.k=='m'&&e.mo==id&&n.get(id).t!='p'&&!fold(n.get(x).name).includes(fold(n.get(id).name)))pairs.push([id,x])}));
    // ask about a band's first five members in MusicBrainz's order, mostly the founders
    const early=new Set();adj.forEach((m,g)=>{[...m.entries()].filter(([x,e])=>e.k=='m'&&e.mo==x).slice(0,5).forEach(([x])=>early.add(x+'|'+g))});
    const ask=pairs.filter(([p,g])=>early.has(p+'|'+g));
    if(!ask.length)return null;const [p,g]=rnd(ask),bands=[...new Set(pairs.map(x=>x[1]))],mine=new Set(pairs.filter(x=>x[0]==p).map(x=>x[1]));
    const wrong=qzNear(g,bands,mine);if(wrong.length<3)return null;
    return {q:`Which band did ${n.get(p).name} play in?`,ok:g,opts:[g,...wrong],ex:`${qzLink(p)} was a member of ${qzLink(g)}.`}},
  from(){const {n,adj}=grData(),pairs=[];adj.forEach((m,id)=>{if(n.get(id).t=='a')m.forEach((e,x)=>{if(e.k=='p')pairs.push([id,x])})});
    if(pairs.length<4)return null;const [a,p]=rnd(pairs),places=[...new Set(pairs.map(x=>x[1]))];
    const near=new Set([...adj.get(a).keys()].filter(x=>n.get(x).t=='p'));if(plc.wd[p.slice(2)])plcChain(p.slice(2)).ch.forEach(x=>near.add('p:'+x));
    const wrong=qzNear(p,places,near).filter(x=>!(plc.wd[x.slice(2)]&&plcChain(x.slice(2)).ch.includes(p.slice(2))));if(wrong.length<3)return null;
    return {q:`Where did ${n.get(a).name} start out?`,ok:p,opts:[p,...wrong.slice(0,3)],ex:`${qzLink(a)} started out in ${qzLink(p)}.`}},
  label(){const rs=recs.filter(r=>r.label&&!isVarious(artKey(artName(r.artist))));if(!rs.length)return null;const r=rnd(rs),{n}=grData();
    const mine=new Set(uniqList(r.label).split(', ').map(x=>'l:'+labKey(x)).filter(x=>n.has(x)));if(!mine.size)return null;const ok=[...mine][0];
    const labels=[...n.keys()].filter(x=>x.startsWith('l:'));const wrong=qzNear(ok,labels,mine);if(wrong.length<3)return null;
    return {q:`Which label is your copy of “${r.title}” by ${artName(r.artist)} on?`,ok,opts:[ok,...wrong],ex:`It's on ${qzLink(ok)}.`}},
  year(){const rs=recs.filter(r=>+(origY(r)||r.year)>1900&&!isVarious(artKey(artName(r.artist))));if(!rs.length)return null;const r=rnd(rs),y=+(origY(r)||r.year),now=new Date().getFullYear();
    const ys=new Set([y]);while(ys.size<4){const d=(Math.random()<.5?-1:1)*(1+Math.floor(Math.random()*7));if(y+d<=now&&y+d>1900)ys.add(y+d)}
    const a='a:'+artKey(artName(r.artist));
    return {q:`What year did “${r.title}” by ${artName(r.artist)} first come out?`,ok:String(y),opts:[...ys].map(String),plain:1,ex:`${y}. ${qzLink(a)}`}},
  sample(){const {n,adj}=grData(),ls=[];adj.forEach((m,id)=>m.forEach((e,x)=>{if(e.k=='s'&&e.dst==id&&n.get(id).t=='a'&&e.rs.length)ls.push([id,x,e])}));
    if(!ls.length)return null;const [a,o,e]=rnd(ls),[ot,mt]=e.rs[0].split(' → '),pool=[...n.keys()].filter(x=>/^[aq]:/.test(x)&&x!=a);
    const wrong=qzNear(o,pool,new Set([...adj.get(a).keys()].filter(x=>adj.get(a).get(x).k=='s')));if(wrong.length<3)return null;
    return {q:`${n.get(a).name}'s ${mt} samples ${ot}. Whose track is that?`,ok:o,opts:[o,...wrong],ex:`${qzLink(o)}'s ${esc(ot)}, sampled in ${qzLink(a)}'s ${esc(mt)}.`}},
  odd(){const {groups,n}=qzFacts(),gs=groups.filter(g=>(g.kind=='p'||g.kind=='l')&&[...g.items].filter(x=>n.get(x).t=='a').length>=3);if(!gs.length)return null;
    const g=rnd(gs),three=shuf([...g.items].filter(x=>n.get(x).t=='a')).slice(0,3),arts=[...n.keys()].filter(x=>x.startsWith('a:')&&!g.items.has(x));
    const odd=qzNear(three[0],arts,new Set(),1)[0];if(!odd)return null;
    return {q:`Three of these are ${g.kind=='p'?'from '+g.name:'on '+g.name}. Which one isn't?`,ok:odd,opts:[odd,...three],ex:`${qzLink(odd)} isn't ${g.kind=='p'?'from':'on'} ${qzLink(g.id)}.`}}
};
function qzQuestions(){
  const out=[],used=new Set(),order=shuf(['member','member','from','from','odd','label','year','sample','sample']);
  for(let t=0;out.length<5&&t<60;t++){const k=order[t%order.length],x=QZ[k]();if(!x)continue;
    const key=x.q;if(used.has(key))continue;used.add(key);x.opts=shuf([...new Set(x.opts)]);if(x.opts.length<4)continue;out.push(x)}
  return out.length>=3?{qs:out,i:0,res:[]}:null;
}
const qzName=(id,plain)=>plain?id:grData().n.get(id).name;
/* Explore → Lab → Quiz → Who's that? (the second Quiz page): five photos of artists, producers and remixers in your
   collection, each with four names. The whole photo shows from the start, so it's about knowing the face, not guessing
   from a sleeve or an ear; each wrong guess lowers the points, 4, 3, 2, 1. The four names are all people or all groups, so the head count gives nothing away, and from similar genres
   and years when there are enough.
   Photos are Wikidata's (P18, on Wikimedia Commons). Artists use the Wikidata ID the artist-connections lookup saved;
   producers and remixers are found by their Discogs ID (P1953) from your records' credits. Only those IDs go to Wikidata.
   Which file belongs to whom is kept on the phone (asked again after 180 days); the pictures load as you play, and each
   shows its photographer and licence, as Commons asks */
let wtStat={best:0,games:0};try{Object.assign(wtStat,JSON.parse(KV.getItem('vinylWhoGame')||'{}'))}catch(e){}
let wtDB={at:0,a:{},d:{}};try{Object.assign(wtDB,JSON.parse(KV.getItem('vinylPhotos')||'{}'))}catch(e){}
let wt=null;const WT_AGE=180*864e5;
const wtSave=()=>{try{KV.setItem('vinylPhotos',JSON.stringify(wtDB))}catch(e){}};
// everyone who can be asked about or offered as a wrong answer: your artists (person or group) and the people in your credits
function wtPeople(){const by=new Map(),ak=new Set(),rec=(o,r)=>{const sk=smKey(r);if(!o.rs.has(sk)){o.rs.set(sk,r);const g=gkey(r);if(g)o.g[g]=(o.g[g]||0)+1;const y=+(origY(r)||r.year)||0;if(y)o.y.push(y)}};
  const names=artNames();
  recs.forEach(r=>{const k=artKey(artName(r.artist));if(!k||isVarious(k))return;const a=arts[k];
    let o=by.get('a:'+k);if(!o){o={id:'a:'+k,k,name:names.get(k)||artName(r.artist),kind:a&&a.t||'',wq:a&&a.wq||'',role:'',rs:new Map(),g:{},y:[],roles:{}};by.set(o.id,o);ak.add(k)}rec(o,r)});
  recs.forEach(r=>(r.cr||[]).forEach(([c,did,nm])=>{if(c=='f')return;const k=artKey(nm);if(!k||ak.has(k))return;
    let o=by.get('d:'+did);if(!o){o={id:'d:'+did,k,did:String(did),name:nm,kind:'P',wq:'',role:'c',rs:new Map(),g:{},y:[],roles:{}};by.set(o.id,o)}o.roles[c]=1;rec(o,r)}));
  by.forEach(o=>{o.n=o.rs.size;o.gen=Object.entries(o.g).sort((a,b)=>b[1]-a[1])[0]?.[0]||'';o.y.sort((a,b)=>a-b);o.mid=o.y[o.y.length>>1]||0;
    const d=o.did&&wtDB.d[o.did];if(d){o.wq=d[0];if(d[2])o.kind=d[2]}o.file=o.did?(d&&d[1]||''):(wtDB.a[o.wq]||'')});
  return [...by.values()]}
// ask Wikidata for what isn't known yet: photos of artists by their IDs, and producers and remixers by their Discogs IDs
async function wtLookup(P,ui){if(Date.now()-wtDB.at>WT_AGE){wtDB={at:Date.now(),a:{},d:{}}}
  const qs=[...new Set(P.filter(o=>!o.did&&o.wq&&!(o.wq in wtDB.a)).map(o=>o.wq))];
  for(let i=0;i<qs.length;i+=50){ui(`Looking up artist photos on Wikidata (${Math.min(i+50,qs.length)} of ${qs.length})…`);
    const ids=qs.slice(i,i+50),es=(await wdJSON('https://www.wikidata.org/w/api.php?action=wbgetentities&props=claims&format=json&origin=*&ids='+ids.join('|'))).entities||{};
    ids.forEach(q=>{const c=((es[q]||{}).claims||{}).P18||[],v=c.find(x=>x.rank=='preferred')||c.find(x=>x.rank!='deprecated');wtDB.a[q]=v&&v.mainsnak.datavalue?v.mainsnak.datavalue.value:''});wtSave()}
  const ds=[...new Set(P.filter(o=>o.did&&!(o.did in wtDB.d)).map(o=>o.did))];
  for(let i=0;i<ds.length;i+=150){ui(`Looking up producers and remixers on Wikidata (${Math.min(i+150,ds.length)} of ${ds.length})…`);
    const ch=ds.slice(i,i+150),q=`SELECT ?dg ?item ?img ?hum WHERE { VALUES ?dg { ${ch.map(x=>'"'+x+'"').join(' ')} } ?item wdt:P1953 ?dg . OPTIONAL { ?item wdt:P18 ?img } BIND(EXISTS { ?item wdt:P31 wd:Q5 } AS ?hum) }`;
    const j=await wdJSON('https://query.wikidata.org/sparql?format=json&query='+encodeURIComponent(q));ch.forEach(x=>wtDB.d[x]=0);
    (j.results.bindings||[]).forEach(b=>{const f=b.img?decodeURIComponent(b.img.value.split('/Special:FilePath/').pop()):'';const o=wtDB.d[b.dg.value];
      if(!o||(!o[1]&&f))wtDB.d[b.dg.value]=[b.item.value.split('/').pop(),f,b.hum&&b.hum.value=='true'?'P':'G']});wtSave()}}
// the picture at a usable size, with who took it and under what licence, from Commons
async function wtImages(files){const out={};
  for(let i=0;i<files.length;i+=20){const ch=files.slice(i,i+20);
    let j;try{const r=await fetch('https://commons.wikimedia.org/w/api.php?action=query&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=800&format=json&origin=*&titles='+ch.map(f=>encodeURIComponent('File:'+f)).join('|'));if(!r.ok)continue;j=await r.json()}catch(e){continue}
    const norm={};(j.query.normalized||[]).forEach(n=>norm[n.to]=n.from);
    Object.values(j.query.pages||{}).forEach(pg=>{const ii=(pg.imageinfo||[])[0];if(!ii)return;const m=ii.extmetadata||{},tx=h=>new DOMParser().parseFromString(String(h||''),'text/html').body.textContent.trim().replace(/\s+/g,' ');   // a parsed document stays inert: no pictures load, nothing runs
      const f=(norm[pg.title]||pg.title).replace(/^File:/,'');out[f]={u:ii.thumburl||ii.url,by:tx(m.Artist&&m.Artist.value).slice(0,80),lic:tx(m.LicenseShortName&&m.LicenseShortName.value)}})}
  return out}
async function wtStart(){const game={loading:true,msg:'Picking five photos…'};wt=game;wtDraw();
  const P=wtPeople();
  try{await wtLookup(P,m=>{if(wt===game){game.msg=m;wtDraw()}})}catch(e){if(wt!==game)return;
    if(!P.some(o=>o.file)&&!Object.keys(wtDB.a).length){wt={fail:e=='net'?"Couldn't reach Wikidata. Check that you're online.":'Wikidata is busy right now. Try again in a minute.',retry:true};wtDraw();return}}
  if(wt!==game)return;
  const P2=wtPeople(),have=P2.filter(o=>o.file&&(o.kind=='P'||o.kind=='G'));
  if(have.length<8){wt={fail:`Only ${have.length} of your artists, producers and remixers have a photo on Wikidata so far. The game needs eight. Fetching artist connections (Data → Lookups) finds more.`};wtDraw();return}
  // people with more of your records first; a few producers and remixers mixed in
  const pick=[...shuf(have.filter(o=>o.n>=3)),...shuf(have.filter(o=>o.n<3))].slice(0,12);
  const wrong=a=>{const same=P2.filter(o=>o.id!=a.id&&o.kind==a.kind&&fold(o.name)!=fold(a.name)&&(a.role?true:!o.role)),seen=new Set([fold(a.name)]),out=[];
    const tiers=[o=>o.role==a.role&&o.gen&&o.gen==a.gen&&a.mid&&Math.abs(o.mid-a.mid)<=12,o=>o.role==a.role&&o.gen==a.gen,o=>o.role==a.role,()=>true];
    for(const t of tiers){shuf(same.filter(t)).forEach(o=>{const f=fold(o.name);if(out.length<3&&!seen.has(f)){seen.add(f);out.push(o)}});if(out.length>=3)break}return out};
  const info=await wtImages(pick.map(o=>o.file));if(wt!==game)return;
  const qs=[];for(const a of pick){if(qs.length>=5)break;const im=info[a.file];if(!im||!im.u)continue;const w=wrong(a);if(w.length<3)continue;
    const ok=await new Promise(res=>{const i=new Image(),t=setTimeout(()=>res(false),12000);i.onload=()=>{clearTimeout(t);res(true)};i.onerror=()=>{clearTimeout(t);res(false)};i.src=im.u});if(wt!==game)return;
    if(ok)qs.push({a,im,opts:shuf([a,...w]),step:0,done:false,pick:null,wrong:[]})}
  if(!qs.length){wt={fail:"Couldn't load any photos right now. Check that you're online.",retry:true};wtDraw();return}
  wt={qs,i:0,score:0};wtDraw()}
function wtDraw(){const b=$('#wtz');if(!b)return;const back=`<button class="qback" data-gmode="quiz">‹ Quiz</button>`;
  if(!wt){b.innerHTML=back;wtStart();return}
  if(wt.loading){b.innerHTML=`${back}<b class="qtt">Who's that?</b><p class="mute" style="margin:8px 0 0">${esc(wt.msg)}</p>`;return}
  if(wt.fail){b.innerHTML=`${back}<b class="qtt">Who's that?</b><p class="mute" style="margin:8px 0 12px">${esc(wt.fail)}</p>${wt.retry?'<button class="btn pri" id="wtagain">Try again</button>':''}`;if($('#wtagain'))$('#wtagain').onclick=()=>{wt=null;wtDraw()};return}
  const N=wt.qs.length;
  if(wt.i>=N){const max=N*4;if(wt.was==null){wt.was=wtStat.best||0;wtStat.best=Math.max(wt.was,wt.score);wtStat.games++;try{KV.setItem('vinylWhoGame',JSON.stringify(wtStat))}catch(e){}}
    b.innerHTML=`${back}<b class="qtt" style="font-size:22px">${wt.score} of ${max} points</b><p class="mute">${wt.score>=wt.was?'Your best so far.':`Your best is ${wt.was}.`}</p><button class="btn pri" id="wtagain">Five new photos</button>`;
    $('#wtagain').onclick=()=>{wt=null;wtDraw()};return}
  const q=wt.qs[wt.i],a=q.a,pts=4-q.step,kind=a.kind=='G'?'a group':'a person';
  let h=`${back}<p class="mute" style="margin:0 0 6px;display:flex;justify-content:space-between"><span>Photo ${wt.i+1} of ${N}</span><span>Score ${wt.score}</span></p>
    <div class="qprog">${wt.qs.map((x,i)=>`<i class="${i<wt.i||x.done?(x.pick===x.a?'ok':'no'):''}"></i>`).join('')}</div>
    <div class="wtp"><img src="${esc(q.im.u)}" alt="${q.done?esc(a.name):'A photo of '+kind}"></div>`;
  if(!q.done){h+=`<div class="cqsteps">${[0,1,2,3].map(i=>`<i class="${i<=q.step?'on':''}"></i>`).join('')}</div><p class="cqres">${q.step?`${q.step} wrong guess${q.step>1?'es':''} · `:''}worth ${plur(pts,'point')} · ${kind}</p>
    <div class="lgo">${q.opts.map((o,i)=>`<button class="lga${q.wrong.includes(o)?' no':''}" data-wti="${i}"${q.wrong.includes(o)?' disabled':''}><span>${'ABCD'[i]}</span>${esc(o.name)}</button>`).join('')}</div>`}
  else{const rl=a.role?(a.roles.p&&a.roles.r?'Producer and remixer':a.roles.r?'Remixer':'Producer'):a.kind=='G'?'Group':'Artist',
      what=a.role?`${a.roles.p&&!a.roles.r?'produced':a.roles.r&&!a.roles.p?'remixed':'credited on'} ${plur(a.n,'record')} of yours`:`${plur(a.n,'album')} of yours`,
      shown=shuf([...a.rs.values()]).slice(0,2),gid='a:'+a.k;
    h+=`<p class="wtc">Photo${q.im.by?': '+esc(q.im.by):''}${q.im.lic?', '+esc(q.im.lic):''}, Wikimedia Commons</p>
    <div class="tlinfo"><b>${esc(a.name)}${q.got?` <i class="cqpts">+${q.got}</i>`:''}</b><em>${q.pick===a?'':`Not ${esc(q.pick.name)}. `}${rl} · ${what}</em></div>
    <div class="lgr">${shown.map(r=>{const c=cov[ridOf(r)];return `<button data-wtrec="${esc(r.id)}"><i${c&&c.u?` style="background-image:url(${esc(c.u)})"`:''}></i><span>${esc(r.title)}<em>${esc(artName(r.artist))}${origY(r)||r.year?' · '+esc(String(origY(r)||r.year)):''}</em></span></button>`}).join('')}</div>
    <div class="cqrow">${grData().n.has(gid)?`<button class="btn" id="wtgr" style="flex:none;padding:12px 14px">In graph</button>`:''}<button class="btn pri" id="wtnext">${wt.i<N-1?'Next photo':'See the score'}</button></div>`}
  b.innerHTML=h;
  b.querySelectorAll('[data-wti]').forEach(e=>e.onclick=()=>{if(q.done)return;const o=q.opts[+e.dataset.wti];
    if(o===a){q.done=true;q.pick=o;q.got=4-q.step;wt.score+=q.got}
    else{q.wrong.push(o);if(q.step<3)q.step++;else{q.done=true;q.pick=o;q.got=0}}
    wtDraw()});
  b.querySelectorAll('[data-wtrec]').forEach(e=>e.onclick=()=>openRecSheet(e.dataset.wtrec));
  if($('#wtgr'))$('#wtgr').onclick=()=>grOpen('a:'+a.k);
  if($('#wtnext'))$('#wtnext').onclick=()=>{wt.i++;wtDraw();window.scrollTo(0,0)}}
/* Quiz has two pages of four cards. Swipe between them like the full cards: the page follows your finger with the other
   alongside; let go past a quarter of the way (or flick) and it slides on, otherwise it springs back, and past the first or
   last page it only gives a little. The dots under the cards show the page and can be tapped. The page is kept while the
   app is open, so leaving a game brings you back to the page it is on */
let qzPage=0;
/* swipeable pages, like the full card: the track follows the finger, a quarter of the width or a flick turns the page,
   it rubber-bands at the ends; dots and the arrow keys turn pages too. o: {w,tr,n,get,set,dot (the dots' data- name),fit (height follows the page)} */
function pager(o){const {w,tr}=o;if(!w||!tr)return;const N=o.n,GAP=14,still=()=>matchMedia('(prefers-reduced-motion: reduce)').matches,pgs=[...tr.children];
  const W=()=>w.offsetWidth+GAP;
  const hgt=ms=>{if(!o.fit)return;const pg=pgs[o.get()];if(!pg)return;w.style.transition=ms?`height ${ms}ms cubic-bezier(.22,.75,.25,1)`:'none';w.style.height=pg.offsetHeight+'px'};
  const put=(dx,ms)=>{tr.style.transition=ms?`transform ${ms}ms cubic-bezier(.22,.75,.25,1)`:'none';tr.style.transform=`translateX(${-o.get()*W()+dx}px)`};
  const dots=()=>document.querySelectorAll(`[data-${o.dot}]`).forEach(d=>{const on=+d.dataset[o.dot]==o.get();d.classList.toggle('on',on);d.setAttribute('aria-selected',on)});
  const go=(pg,dx=0)=>{const to=Math.max(0,Math.min(N-1,pg)),ms=still()?0:Math.round(Math.max(140,Math.min(320,Math.abs((o.get()-to)*W()+dx)/W()*380)));
    o.set(to);dots();requestAnimationFrame(()=>{put(0,ms);hgt(ms)})};
  put(0,0);hgt(0);
  if(o.fit&&window.ResizeObserver){const ro=new ResizeObserver(()=>{if(!w.isConnected){ro.disconnect();return}hgt(0)});pgs.forEach(p=>ro.observe(p))}
  document.querySelectorAll(`[data-${o.dot}]`).forEach(d=>d.onclick=()=>go(+d.dataset[o.dot]));
  let sw=null,moved=false;
  w.addEventListener('touchstart',e=>{if(e.touches.length!=1){sw=null;return}moved=false;sw={x:e.touches[0].clientX,y:e.touches[0].clientY,lock:0,dx:0,hist:[]}},{passive:true});
  w.addEventListener('touchmove',e=>{if(!sw)return;if(e.touches.length!=1){end();return}const t=e.touches[0],dx=t.clientX-sw.x,dy=t.clientY-sw.y;
    if(!sw.lock){if(Math.hypot(dx,dy)<9)return;sw.lock=Math.abs(dx)>1.2*Math.abs(dy)?1:-1;if(sw.lock<0){sw=null;return}sw.x=t.clientX;return}
    e.preventDefault();moved=true;
    const edge=(dx>0&&o.get()==0)||(dx<0&&o.get()==N-1);sw.dx=edge?dx*.3:dx;  // rubber band past the ends
    sw.hist.push([performance.now(),dx]);if(sw.hist.length>5)sw.hist.shift();put(sw.dx,0)},{passive:false});
  const end=()=>{if(moved)setTimeout(()=>moved=false,350);if(!sw)return;const s=sw;sw=null;if(s.lock<=0)return;
    const h=s.hist,v=h.length>1?(h[h.length-1][1]-h[0][1])/Math.max(1,h[h.length-1][0]-h[0][0]):0,dir=s.dx<0?1:-1;
    const far=Math.abs(s.dx)>W()/4||Math.abs(v)>.45;go(far?o.get()+dir:o.get(),s.dx)};
  w.addEventListener('touchend',end);w.addEventListener('touchcancel',end);
  // a swipe isn't a tap on what's under it
  w.addEventListener('click',e=>{if(moved){e.stopPropagation();e.preventDefault();moved=false}},true);
  addEventListener('keydown',function k(e){if(!w.isConnected){removeEventListener('keydown',k);return}if(sheetOpen||e.target.closest&&e.target.closest('input,textarea,select'))return;
    if(e.key=='ArrowRight')go(o.get()+1);else if(e.key=='ArrowLeft')go(o.get()-1)});
  addEventListener('resize',function r(){if(!w.isConnected){removeEventListener('resize',r);return}put(0,0);hgt(0)})}
function qzPager(){pager({w:$('#qpw'),tr:$('#qtrack'),n:2,get:()=>qzPage,set:v=>qzPage=v,dot:'qpg'})}
function qzDraw(){
  const b=$('#qz');if(!b)return;
  if(qz.mode=='home'){
    // four cards, one tap each; light on dark and dark on light; sized to fill the screen above the bottom bar
    const ic={grid:`<svg viewBox="0 0 30 30" aria-hidden="true">${[0,1,2].flatMap(r=>[0,1,2].map(c=>`<rect x="${2+c*9.5}" y="${2+r*9.5}" width="7" height="7"${r==1?' class="f"':''}/>`)).join('')}</svg>`,
      mc:'<svg viewBox="0 0 30 30" aria-hidden="true"><rect x="2" y="3" width="26" height="24"/><path d="M11 11a4 4 0 1 1 5 4c-1 .5-1 1.2-1 2.5"/><circle cx="15" cy="22" r="1.3" class="f"/></svg>',
      pix:`<svg viewBox="0 0 30 30" aria-hidden="true"><rect x="2" y="2" width="26" height="26"/>${[0,1,2,3].flatMap(r=>[0,1,2,3].map(c=>((r*3+c)%3)?`<rect x="${4.5+c*5.5}" y="${4.5+r*5.5}" width="5" height="5" class="f" opacity="${(.3+((r+c)%3)*.3).toFixed(1)}"/>`:'')).join('')}</svg>`,
      zoom:'<svg viewBox="0 0 30 30" aria-hidden="true"><rect x="2" y="2" width="26" height="26"/><circle cx="13" cy="13" r="6"/><path d="M17.5 17.5l6 6"/></svg>',
      who:'<svg viewBox="0 0 30 30" aria-hidden="true"><rect x="3" y="3" width="24" height="24"/><circle cx="15" cy="12.5" r="4.5"/><path d="M7.5 27c1.2-5 4-7.5 7.5-7.5s6.3 2.5 7.5 7.5"/></svg>',
      tline:'<svg viewBox="0 0 30 30" aria-hidden="true"><path d="M15 2v26"/><rect x="3" y="4" width="8" height="8"/><rect x="19" y="17" width="8" height="8"/><path d="M11 8h4M15 21h4"/></svg>'};
    const card=(id,i,t,d,f)=>`<button class="qcard" id="${id}">${ic[i]}<b>${t}</b><span class="qd">${d}</span><span class="qf"><span>${f}</span><span class="qgo">›</span></span></button>`;
    b.innerHTML=`<div class="qpw" id="qpw"><div class="qtrack" id="qtrack"><div class="qcards">${card('qgrid','grid','Three of a kind','Three groups of three.',qzStat.grids?`${qzStat.grids} solved`:'New')}${card('qmc','mc','Five questions','Bands, places, labels.',qzStat.games?`Best ${qzStat.best}/5`:'New')}${card('qpix','pix','Pixelated covers','Sharpens as you go.',qzStat.covPix?`Best ${qzStat.covPix}/20`:'New')}${card('qzoom','zoom','Zoomed covers','Widens as you go.',qzStat.covZoom?`Best ${qzStat.covZoom}/20`:'New')}</div><div class="qcards">${card('qtline','tline','Timeline','Put albums in release order.',tmStat.best?`Best ${tmStat.best}`:'New')}${card('qwho','who',"Who's that?",'Name the artist in the photo.',wtStat.best?`Best ${wtStat.best}/20`:'New')}<div class="qcard qblank" aria-hidden="true"></div><div class="qcard qblank" aria-hidden="true"></div></div></div></div>
      <div class="qdots" role="tablist" aria-label="Quiz pages">${[0,1].map(i=>`<button class="${i==qzPage?'on':''}" data-qpg="${i}" role="tab" aria-selected="${i==qzPage}" aria-label="Page ${i+1} of 2"></button>`).join('')}</div>`;
    // down to the page's own bottom padding (the room kept for the tab bar), so nothing scrolls
    // the pages fill the screen above the bottom bar, less the page dots
    const fit=()=>{const g=$('#qpw');if(!g)return;const top=g.getBoundingClientRect().top+scrollY,pb=parseFloat(getComputedStyle(document.body).paddingBottom)||0,dh=b.querySelector('.qdots').offsetHeight;
      g.style.height=Math.max(300,innerHeight-top-pb-dh)+'px'};fit();qzPager();
    $('#qtline').onclick=()=>{grMode='tline';try{KV.setItem('vinylGraphMode','quiz')}catch(e){}render()};
    $('#qwho').onclick=()=>{grMode='whos';wt=null;try{KV.setItem('vinylGraphMode','quiz')}catch(e){}render()};
    $('#qpix').onclick=()=>cqStart('pix');$('#qzoom').onclick=()=>cqStart('zoom');
    $('#qgrid').onclick=()=>{const g=qzGrid();if(!g){toast('Not enough connections yet for a grid. Fetch artist connections in Data first.',true);return}qz={mode:'grid',...g};qzDraw()};
    $('#qmc').onclick=()=>{const m=qzQuestions();if(!m){toast('Not enough connections yet for questions. Fetch artist connections in Data first.',true);return}qz={mode:'mc',...m};qzDraw()};
    return}
  if(qz.mode=='cov'){cqDraw();return}
  const back=`<button class="qback" id="qhome">‹ Quiz</button>`;
  if(qz.mode=='grid'){const {n}=grData(),done=qz.solved.length==3||qz.miss>=3;
    const sol=(done?qz.groups:qz.solved).map(g=>{const i=qz.groups.indexOf(g)+1,got=qz.solved.includes(g);
      return `<button class="qsol c${i}${got?'':' lost'}" data-qgo="${esc(g.id)}"><b>${esc(g.title)}</b><span>${g.items.map(x=>esc(n.get(x).name)).join(' · ')}</span></button>`}).join('');
    b.innerHTML=`${back}<b class="qtt">Three of a kind</b><p class="mute" style="margin:2px 0 10px">${done?(qz.solved.length==3?'All three found. Tap a group to open it in the graph.':'Out of tries. Here are the groups; tap one to open it in the graph.'):'Tap three that belong together.'}</p>
      <div class="qgrid">${sol}${done?'':qz.left.map(x=>`<button class="qtile${qz.sel.includes(x)?' on':''}" data-qtile="${esc(x)}" aria-pressed="${qz.sel.includes(x)}">${esc(n.get(x).name)}</button>`).join('')}</div>
      <div class="qmiss">Mistakes ${[0,1,2].map(i=>`<i class="${i<qz.miss?'x':''}"></i>`).join('')}<span>${esc(qz.msg)}</span></div>
      ${done?`<button class="btn pri" id="qagain">New grid</button>`:`<div class="qzbar"><button class="btn" id="qshuf">Shuffle</button><button class="btn pri" id="qcheck"${qz.sel.length==3?'':' disabled'}>Check</button></div>`}`;
    b.querySelectorAll('[data-qtile]').forEach(e=>e.onclick=()=>{const x=e.dataset.qtile;qz.sel=qz.sel.includes(x)?qz.sel.filter(y=>y!=x):qz.sel.length<3?[...qz.sel,x]:qz.sel;qz.msg='';qzDraw()});
    if($('#qshuf'))$('#qshuf').onclick=()=>{shuf(qz.left);qzDraw()};
    if($('#qcheck'))$('#qcheck').onclick=()=>{const g=qz.groups.find(g=>!qz.solved.includes(g)&&qz.sel.every(x=>g.items.includes(x)));
      if(g){qz.solved.push(g);qz.left=qz.left.filter(x=>!g.items.includes(x));qz.msg='';if(qz.solved.length==3){qzStat.grids++;qzSave()}}
      else{qz.miss++;qz.msg=qz.groups.some(g=>qz.sel.filter(x=>g.items.includes(x)).length==2)?'One away.':'Not a group.'}
      qz.sel=[];qzDraw()};
    if($('#qagain'))$('#qagain').onclick=()=>{const g=qzGrid();if(g){qz={mode:'grid',...g};qzDraw()}};
  }else{
    const x=qz.qs[qz.i],over=qz.i>=qz.qs.length,done=qz.res[qz.i]!=null,pk=(qz.picked||[])[qz.i];
    const prog=`<div class="qprog">${qz.qs.map((_,i)=>`<i class="${qz.res[i]===true?'ok':qz.res[i]===false?'no':''}"></i>`).join('')}</div>`;
    if(over){const s=qz.res.filter(Boolean).length;
      b.innerHTML=`${back}${prog}<b class="qtt" style="font-size:22px">${s} of ${qz.qs.length} right</b><p class="mute">${s>=qzStat.best&&s?'Your best so far.':`Your best is ${qzStat.best}.`}</p><button class="btn pri" id="qagain">Five new questions</button>`;
      $('#qagain').onclick=()=>{const m=qzQuestions();if(m){qz={mode:'mc',...m};qzDraw()}};
    }else{
      b.innerHTML=`${back}<p class="mute" style="margin:0 0 6px">Question ${qz.i+1} of ${qz.qs.length}</p>${prog}<b class="qq">${esc(x.q)}</b>
        ${x.opts.map((o,i)=>`<button class="qans${!done?'':o==x.ok?' ok':o==pk?' no':' dim'}" data-qans="${esc(o)}"${done?' disabled':''}><span>${'ABCD'[i]}</span>${esc(qzName(o,x.plain))}</button>`).join('')}
        ${!done?'':`<div class="qex">${qz.res[qz.i]?'Right. ':'Not quite. '}${x.ex}</div><button class="btn pri" id="qnext">${qz.i==qz.qs.length-1?'See the score':'Next'}</button>`}`;
      b.querySelectorAll('[data-qans]').forEach(e=>e.onclick=()=>{if(qz.res[qz.i]!=null)return;qz.res[qz.i]=e.dataset.qans==x.ok;
        // the chosen answer is kept too, so it can be marked
        qz.picked=qz.picked||[];qz.picked[qz.i]=e.dataset.qans;qzDraw()});
      if($('#qnext'))$('#qnext').onclick=()=>{qz.i++;if(qz.i>=qz.qs.length){const s=qz.res.filter(Boolean).length;qzStat.games++;qzStat.best=Math.max(qzStat.best,s);qzSave()}qzDraw()};
    }
  }
  if($('#qhome'))$('#qhome').onclick=()=>{qz={mode:'home'};qzDraw()};
}
// the full card's graph icon (not for Various): an icosahedron, twelve nodes and thirty links, turning once every ten seconds
const ICO=(()=>{const f=(1+Math.sqrt(5))/2,m=Math.hypot(1,f),V=[[-1,f,0],[1,f,0],[-1,-f,0],[1,-f,0],[0,-1,f],[0,1,f],[0,-1,-f],[0,1,-f],[f,0,-1],[f,0,1],[-f,0,-1],[-f,0,1]].map(v=>v.map(c=>c/m)),E=[];
  for(let i=0;i<12;i++)for(let j=i+1;j<12;j++)if(Math.abs(Math.hypot(V[i][0]-V[j][0],V[i][1]-V[j][1],V[i][2]-V[j][2])-2/m)<.01)E.push([i,j]);return {V,E}})();
const icoRot=([x,y,z],a,b)=>{const ca=Math.cos(a),sa=Math.sin(a),cb=Math.cos(b),sb=Math.sin(b);let X=x*ca+z*sa,Z=-x*sa+z*ca,Y=y*cb-Z*sb;Z=y*sb+Z*cb;return [X,Y,Z]};
const icoStill=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const icoTilt=a=>.45+Math.sin(a*.7)*.18;
const cssVar=n=>getComputedStyle(document.documentElement).getPropertyValue(n).trim();
let icoSpin=.6,icoRun=false,icoLast=0;
// lines and nodes facing you are brighter, the ones at the back fainter
function icoDraw(c,a,b){const d=devicePixelRatio||1,w=c.clientWidth||26;if(c.width!=Math.round(w*d)){c.width=Math.round(w*d);c.height=Math.round(w*d)}
  const x=c.getContext('2d'),ink=cssVar('--ink')||'#ececec';x.setTransform(d,0,0,d,0,0);x.clearRect(0,0,w,w);const R=w*.42,m=w/2;
  const P=ICO.V.map(v=>{const [X,Y,Z]=icoRot(v,a,b),f=1/(1+Z*.25);return [m+X*R*f,m+Y*R*f,Z]});x.strokeStyle=ink;x.fillStyle=ink;x.lineWidth=1;x.lineCap='round';
  ICO.E.forEach(([i,j])=>{const p=P[i],q=P[j];x.globalAlpha=.3+.55*((p[2]+q[2])/4+.5);x.beginPath();x.moveTo(p[0],p[1]);x.lineTo(q[0],q[1]);x.stroke()});
  P.forEach(p=>{x.globalAlpha=.45+.55*(p[2]/2+.5);x.beginPath();x.arc(p[0],p[1],1.5*(1+p[2]*.15),0,7);x.fill()});x.globalAlpha=1}
// one loop while a card is open, drawing only the icons on screen
function icoLoop(t){if(!sheetOpen){icoRun=false;return}const dt=icoLast?Math.min(100,t-icoLast):0;icoLast=t;if(!icoStill())icoSpin+=dt/10000*Math.PI*2;
  const H=innerHeight;document.querySelectorAll('#sheet .gico canvas').forEach(c=>{const r=c.getBoundingClientRect();if(r.bottom>0&&r.top<H)icoDraw(c,icoSpin,icoTilt(icoSpin))});
  requestAnimationFrame(icoLoop)}
const icoStart=()=>{if(!icoRun){icoRun=true;icoLast=0;requestAnimationFrame(icoLoop)}};
const graphIconHTML=r=>{const k=artKey(artName(r.artist));return isVarious(k)?'':`<button class="gico" data-gart="${esc(k)}" aria-label="Open ${esc(artName(r.artist))} in the artist graph"><canvas aria-hidden="true"></canvas></button>`};
/* tapping the icon: the ball spins up and its twelve nodes shoot out across the screen, trailing vectors back to the icon;
   a dark veil hides the step from card to graph, and the nodes swing in and land where the real graph's nodes sit.
   go() opens the graph page under it. Tapping skips to the end; with reduced motion the graph just opens */
function graphBurst(ox,oy,go){
  if(icoStill()){go();return}
  const c=document.createElement('canvas'),d=devicePixelRatio||1,W=innerWidth,H=innerHeight;c.className='gburst';c.width=W*d;c.height=H*d;document.body.appendChild(c);
  const x=c.getContext('2d'),ink=cssVar('--ink')||'#ececec',hl=cssVar('--hl')||'#c6ff00',bg=cssVar('--bg')||'#050505',mute=cssVar('--mute')||'#7d7d7d';x.setTransform(d,0,0,d,0,0);
  const a0=icoSpin,b0=icoTilt(icoSpin),t0=performance.now(),T1=430,T2=1020,ease=t=>1-Math.pow(1-t,3),eio=t=>t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
  let tg=null,swapped=false,end=false;
  const swap=()=>{if(swapped)return;swapped=true;go();const sv=$('#gsvg');if(!sv)return;
    // settle the real graph at once, hidden, to know where its nodes sit on screen
    cancelAnimationFrame(grAnim);const to=grLayout(grCenter);grPos=to;grAlpha={};Object.keys(to).forEach(k=>grAlpha[k]=1);grDraw(grPos,grAlpha);sv.style.visibility='hidden';
    const r=sv.getBoundingClientRect(),sc=r.width/GW,at=p=>({x:r.left+p.x*sc,y:r.top+p.y*sc});
    tg={c:at(to[grCenter]),pts:[at(to[grCenter]),...Object.keys(to).filter(k=>k!=grCenter).map(k=>at(to[k]))]}};
  const finish=()=>{if(end)return;end=true;swap();const sv=$('#gsvg');if(sv)sv.style.visibility='';c.remove()};
  c.onclick=finish;
  function step(t){if(end)return;const e=t-t0;
    const sp=a0+e/1000*7,P=ICO.V.map(v=>icoRot(v,sp,b0)),k=Math.min(1,e/T1),R=13+ease(k)*Math.min(W,H)*.62;
    let pos=P.map(([X,Y,Z])=>({x:ox+X*R,y:oy+Y*R*1.2,z:Z,f:0}));
    if(e>=T1-30)swap();
    const u=e>T1&&tg?eio(Math.min(1,(e-T1)/(T2-T1))):0;
    if(u>0)pos=pos.map((p,i)=>{const q=tg.pts[i]||tg.c,f=tg.pts[i]?0:u;return {x:p.x+(q.x-p.x)*u,y:p.y+(q.y-p.y)*u,z:p.z*(1-u),f}});
    x.clearRect(0,0,W,H);
    const veil=e<T1-130?0:e<T1?(e-(T1-130))/130:Math.max(0,1-(e-T1)/300);
    if(veil>0){x.globalAlpha=veil;x.fillStyle=bg;x.fillRect(0,0,W,H)}
    x.lineCap='round';x.strokeStyle=ink;
    // vectors back to the icon, and the ball's own links, fading as the nodes land
    x.lineWidth=1;pos.forEach(p=>{x.globalAlpha=(1-u)*(.25+.35*(1-k));x.beginPath();x.moveTo(ox,oy);x.lineTo(p.x,p.y);x.stroke()});
    x.lineWidth=1.2;ICO.E.forEach(([i,j])=>{const p=pos[i],q=pos[j];x.globalAlpha=(1-u)*.55*(1-k*.35)*(1-Math.max(p.f,q.f));x.beginPath();x.moveTo(p.x,p.y);x.lineTo(q.x,q.y);x.stroke()});
    // the graph's spokes grow in from the centre node
    if(u>0){x.strokeStyle=mute;x.lineWidth=1.5;pos.forEach((p,i)=>{if(!i||p.f)return;x.globalAlpha=u;x.beginPath();x.moveTo(pos[0].x,pos[0].y);x.lineTo(p.x,p.y);x.stroke()})}
    pos.forEach((p,i)=>{const r=Math.max(1.6,2.6+(1-u)*(p.z+1)*1.3+(i==0?10*u:5*u));x.globalAlpha=1-p.f;x.beginPath();x.arc(p.x,p.y,r,0,7);
      if(i==0&&u>.3){x.fillStyle=hl;x.fill()}else if(i&&u>.6){x.fillStyle=bg;x.fill();x.strokeStyle=hl;x.lineWidth=2;x.stroke()}else{x.fillStyle=ink;x.fill()}});
    x.globalAlpha=1;
    if(e>=T2){finish();return}
    requestAnimationFrame(step)}
  requestAnimationFrame(step);
}
/* Cover quiz: five albums with a saved cover. Pixelated starts at 8×8 big pixels and sharpens to 16, 32, 64, then the
   cover; Zoomed in starts on a fifth of the cover and widens to 35%, 60%, then the whole. A wrong
   guess takes a step; points go 4, 3, 2, 1. Wrong answers are other albums from the same genre and era */
const CQ_PIX=[8,16,32,64],CQ_ZOOM=[.2,.35,.6,1];
// an album with a saved cover, once per album
function cqPool(){const seen=new Set(),out=[];recs.forEach(r=>{const c=cov[ridOf(r)];if(!c||!c.u||isVarious(artKey(artName(r.artist))))return;const k=smKey(r);if(seen.has(k))return;seen.add(k);out.push(r)});return out}
function cqWrong(r){const y=+(origY(r)||r.year)||0,k=smKey(r),a=artKey(artName(r.artist)),seen=new Set([k]),pick=[];
  const albums=[];const s2=new Set();recs.forEach(x=>{const kk=smKey(x);if(s2.has(kk)||isVarious(artKey(artName(x.artist))))return;s2.add(kk);albums.push(x)});
  const yr=x=>+(origY(x)||x.year)||0,tiers=[x=>gkey(x)==gkey(r)&&y&&Math.abs(yr(x)-y)<=8,x=>gkey(x)==gkey(r),()=>true];
  for(const t of tiers){shuf(albums.filter(x=>!seen.has(smKey(x))&&artKey(artName(x.artist))!=a&&t(x))).forEach(x=>{if(pick.length<3&&!seen.has(smKey(x))){seen.add(smKey(x));pick.push(x)}});if(pick.length>=3)break}
  return pick}
// the cover as an image the canvas may read; the 500 px one first. Nearly flat covers (all black, all white) are no fun at 8×8
async function cqImage(r){const u=cov[ridOf(r)].u;
  for(const x of [u.replace(/\/front-250$/,'/front-500'),u]){try{const res=await fetch(x,{mode:'cors'});if(res.ok){const im=await createImageBitmap(await res.blob());
    const t=document.createElement('canvas');t.width=t.height=16;const tx=t.getContext('2d');tx.drawImage(im,0,0,16,16);const d=tx.getImageData(0,0,16,16).data;let m=0,v=0;
    for(let i=0;i<d.length;i+=4)m+=(d[i]+d[i+1]+d[i+2])/3;m/=256;for(let i=0;i<d.length;i+=4){const l=(d[i]+d[i+1]+d[i+2])/3-m;v+=l*l}
    return Math.sqrt(v/256)<14?null:im}}catch(e){}}return null}
async function cqStart(mode){
  const pool=shuf(cqPool());if(pool.length<5){toast('The cover quiz needs at least five albums with a saved cover. Turn covers on (Data → Lookups) and browse your records for a while.',true);return}
  // play starts with the first cover; the rest load while you look at it
  const game={mode:'cov',kind:mode,qs:[],i:0,score:0,loading:true,more:true};qz=game;qzDraw();
  for(const r of pool){if(game.qs.length>=5||qz!==game)break;const im=await cqImage(r);if(!im)continue;
    const w=cqWrong(r);if(w.length<3)continue;game.qs.push({r,im,opts:shuf([r,...w]),step:0,done:false,pick:null,ox:Math.random(),oy:Math.random()});
    if(game.loading){game.loading=false;if(qz===game)qzDraw()}else if(qz===game&&game.waiting){game.waiting=false;qzDraw()}}
  game.more=false;if(qz!==game)return;
  if(!game.qs.length){qz={mode:'home'};qzDraw();toast("Couldn't load any covers right now. Check that you're online, or browse more records with covers on.",true);return}
  if(game.waiting){game.waiting=false;qzDraw()}
}
function cqPaint(q){const c=$('#cqc');if(!c)return;const d=devicePixelRatio||1,W=c.clientWidth||256;c.width=c.height=Math.round(W*d);const x=c.getContext('2d'),im=q.im;
  if(q.done){x.imageSmoothingEnabled=true;x.drawImage(im,0,0,c.width,c.height);return}
  if(qz.kind=='pix'){const n=CQ_PIX[q.step],t=document.createElement('canvas');t.width=t.height=n;t.getContext('2d').drawImage(im,0,0,n,n);x.imageSmoothingEnabled=false;x.drawImage(t,0,0,c.width,c.height)}
  else{const f=CQ_ZOOM[q.step],sw=im.width*f,sh=im.height*f,ox=(im.width-sw)*q.ox,oy=(im.height-sh)*q.oy;x.imageSmoothingEnabled=true;x.drawImage(im,ox,oy,sw,sh,0,0,c.width,c.height)}}
function cqDraw(){const b=$('#qz');if(!b)return;const back=`<button class="qback" id="qhome">‹ Quiz</button>`;
  if(qz.loading){b.innerHTML=`${back}<b class="qtt">Cover quiz</b><p class="mute" style="margin:8px 0 0">Picking five of your covers…</p>`;$('#qhome').onclick=()=>{qz={mode:'home'};qzDraw()};return}
  if(qz.i>=qz.qs.length&&qz.more){qz.waiting=true;b.innerHTML=`${back}<p class="mute" style="margin:8px 0 0">Loading the next cover…</p>`;$('#qhome').onclick=()=>{qz={mode:'home'};qzDraw()};return}
  if(qz.i>=qz.qs.length){const max=qz.qs.length*4,bk=qz.kind=='pix'?'covPix':'covZoom',was=qzStat[bk]||0;qzStat[bk]=Math.max(was,qz.score);qzSave();
    b.innerHTML=`${back}<b class="qtt" style="font-size:22px">${qz.score} of ${max} points</b><p class="mute">${qz.score>=was?'Your best so far.':`Your best is ${was}.`}</p><button class="btn pri" id="cqagain">Five new covers</button>`;
    $('#cqagain').onclick=()=>cqStart(qz.kind);$('#qhome').onclick=()=>{qz={mode:'home'};qzDraw()};return}
  const q=qz.qs[qz.i],pts=4-q.step,lvl=qz.kind=='pix'?`${CQ_PIX[q.step]}×${CQ_PIX[q.step]}`:`${Math.round(CQ_ZOOM[q.step]*100)}% of the cover`,ok=q.r;
  b.innerHTML=`${back}<p class="mute" style="margin:0 0 6px;display:flex;justify-content:space-between"><span>Cover ${qz.i+1} of ${qz.more?5:qz.qs.length}</span><span>Score ${qz.score}</span></p>
    <div class="qprog">${[...Array(qz.more?5:qz.qs.length)].map((_,i)=>{const x=qz.qs[i];return `<i class="${x&&(i<qz.i||x.done)?(x.pick===x.r?'ok':'no'):''}"></i>`}).join('')}</div>
    <div class="cqw${q.done?' done':''}" id="cqw"><canvas id="cqc" class="cqc" role="img" aria-label="${q.done?'The cover':'A '+(qz.kind=='pix'?'pixelated':'zoomed-in')+' cover'}"></canvas>
      <div class="cqo">${q.opts.map((o,i)=>`<button class="cqa${q.done?(o===ok?' ok':o===q.pick?' no':''):(q.wrong&&q.wrong.includes(o)?' no':'')}" data-cqi="${i}"${q.done||(q.wrong&&q.wrong.includes(o))?' disabled':''}><span>${'ABCD'[i]}</span><span class="cqt">${q.done&&o===ok&&q.pick===ok?`<i class="cqpts">+${q.got}</i>`:''}<b>${esc(o.title)}</b><em>${esc(artName(o.artist))}${q.done&&o===ok&&(origY(ok)||ok.year)?' · '+esc(String(origY(ok)||ok.year)):''}</em></span></button>`).join('')}</div></div>
    <div class="cqsteps">${[0,1,2,3].map(i=>`<i class="${i<=q.step||q.done?'on':''}"></i>`).join('')}</div>
    ${q.done?`<div class="cqrow"><button class="btn cqib" id="cqcard" aria-label="Open the card" title="Open the card"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="13" height="14"/><path d="M16 7.2a5 5 0 0 1 0 9.6"/><circle cx="16" cy="12" r="1"/></svg></button>
      <button class="btn pri" id="cqnext">${qz.i<qz.qs.length-1||qz.more?'Next cover':'See the score'}</button>
      <button class="btn cqib${ok.nx?' on':''}" id="cqnx" aria-pressed="${!!ok.nx}" aria-label="${ok.nx?'In play next':'Play next'}" title="${ok.nx?'In play next':'Play next'}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5l8 5-8 5zM15 7h6M15 12h6M4 19h17"/></svg></button></div>`
    :`<p class="cqres">${lvl} · worth ${plur(pts,'point')} · hold to peek</p>`}`;
  cqPaint(q);
  {const w=$('#cqw'),off=()=>w.classList.remove('peek');
    w.onpointerdown=e=>{if(e.target.closest('.cqa')&&!q.done)return;w.classList.add('peek')};
    w.onpointerup=w.onpointercancel=w.onpointerleave=off;w.oncontextmenu=e=>e.preventDefault()}
  $('#qhome').onclick=()=>{qz={mode:'home'};qzDraw()};
  b.querySelectorAll('[data-cqi]').forEach(e=>e.onclick=()=>{if(q.done)return;const o=q.opts[+e.dataset.cqi];
    if(o===ok){q.done=true;q.pick=o;q.got=4-q.step;qz.score+=q.got}
    else{q.wrong=[...(q.wrong||[]),o];if(q.step<3)q.step++;else{q.done=true;q.pick=o;q.got=0}}
    cqDraw()});
  if($('#cqcard'))$('#cqcard').onclick=()=>openRecSheet(ok.id);
  if($('#cqnx'))$('#cqnx').onclick=()=>{ok.nx=ok.nx?0:Date.now();save();cqDraw()};
  if($('#cqnext'))$('#cqnext').onclick=()=>{qz.i++;cqDraw()};
}
// icons for the Explore tabs and the Lab modes; only the open one shows its name
const EXI={"pick": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><rect x=\"4\" y=\"4\" width=\"16\" height=\"16\"/><circle cx=\"9\" cy=\"9\" r=\"1\"/><circle cx=\"15\" cy=\"15\" r=\"1\"/><circle cx=\"15\" cy=\"9\" r=\"1\"/><circle cx=\"9\" cy=\"15\" r=\"1\"/></svg>", "heard": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M4 9h4l5-4v14l-5-4H4z\"/><path d=\"M16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11\"/></svg>", "stats": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M5 20V12M10 20V5M15 20V9M20 20v-6\"/></svg>", "timeline": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"M12 7v5l3.5 2.5\"/></svg>", "live": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4z\"/><path d=\"M14 8v8\" stroke-dasharray=\"2 2\"/></svg>", "graph": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M9 3h6M10 3v6.5L4.5 19a1.3 1.3 0 0 0 1.1 2h12.8a1.3 1.3 0 0 0 1.1-2L14 9.5V3\"/><path d=\"M7 15h10\"/></svg>"},GMI={"knowledge": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 6.5C10 5 7 4.5 3 5v13c4-.5 7 0 9 1.5 2-1.5 5-2 9-1.5V5c-4-.5-7 0-9 1.5zM12 6.5v13\"/></svg>", "games": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><rect x=\"2\" y=\"7\" width=\"20\" height=\"10\"/><path d=\"M7 9.5v5M4.5 12h5\"/><circle cx=\"15\" cy=\"11\" r=\".9\"/><circle cx=\"18\" cy=\"13.5\" r=\".9\"/></svg>", "graph": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"3\"/><circle cx=\"4\" cy=\"5\" r=\"1.8\"/><circle cx=\"20\" cy=\"5\" r=\"1.8\"/><circle cx=\"12\" cy=\"21\" r=\"1.8\"/><path d=\"M10 10L5 6M14 10l5-4M12 15v4\"/></svg>", "slice": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M4 20L16 8l3-4-4 3L3 19z\"/><path d=\"M14 14l2 2M17 11l2 2\"/></svg>", "map": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 21s-7-6.5-7-11a7 7 0 0 1 14 0c0 4.5-7 11-7 11z\"/><circle cx=\"12\" cy=\"10\" r=\"2.5\"/></svg>", "cube": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M12 3l8 4.5v9L12 21l-8-4.5v-9z\"/><path d=\"M4 7.5l8 4.5 8-4.5M12 12v9\"/></svg>", "quiz": "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><rect x=\"3\" y=\"3\" width=\"18\" height=\"18\"/><path d=\"M9 9a3 3 0 1 1 4 2.8c-.7.3-1 .9-1 1.7V15\"/><circle cx=\"12\" cy=\"18.5\" r=\".6\"/></svg>"};
const SR_IC=`<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="M15 15l6 6"/></svg>`,X_IC=`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>`;
function artistsHTML(){
  return `<div class="seg gmode icseg" role="tablist">${['knowledge','quiz','games'].map(k=>{const t=k[0].toUpperCase()+k.slice(1),on=grMode==k||(k=='games'&&['slice','tiles'].includes(grMode))||(k=='quiz'&&['tline','whos'].includes(grMode))||(k=='knowledge'&&['graph','map','cube'].includes(grMode));return `<button class="${on?'on':''}" data-gmode="${k}" role="tab" aria-selected="${on}" aria-label="${t}" title="${t}">${GMI[k]}${on?`<span>${t}</span>`:''}</button>`}).join('')}</div>`+
    (grMode=='quiz'?'<div id="qz"></div>':grMode=='knowledge'?'<div id="knz"></div>':grMode=='games'?'<div id="gmz"></div>':grMode=='tiles'?'<div id="tlz"></div>':grMode=='tline'?'<div id="tmz"></div>':grMode=='whos'?'<div id="wtz"></div>':grMode=='map'?mapHTML():grMode=='cube'?cubeHTML():grMode=='slice'?sliceHTML():graphHTML());
}
/* Graph, Map, Cube and Slice fill the screen down to the tab bar, so the page itself never scrolls; their info panel sits
   inside the box (under the graph, over the map and the sky). Tapping a panel's title folds it to one line */
let vMin=KV.getItem('vinylInfoMin')=='1';
function vFit(){const pb=parseFloat(getComputedStyle(document.body).paddingBottom)||0;
  document.querySelectorAll('.vfit').forEach(el=>{const top=el.getBoundingClientRect().top+scrollY;el.style.height=Math.max(260,Math.floor(innerHeight-top-pb-4))+'px'})}
function vWire(){document.querySelectorAll('.vinfo,.vov').forEach(el=>{el.classList.toggle('min',vMin);
    el.onclick=e=>{if(e.target.closest('b')?.parentElement===el){vMin=!vMin;KV.setItem('vinylInfoMin',vMin?'1':'0');document.querySelectorAll('.vinfo,.vov').forEach(x=>x.classList.toggle('min',vMin))}}});
  const kb=$('#gkeyb'),kc=$('#gkeyc');if(kb&&kc){const ks=h=>{kc.hidden=h;kb.setAttribute('aria-expanded',!h);kb.classList.toggle('on',!h)};kb.onclick=e=>{e.stopPropagation();ks(!kc.hidden)};$('#gbox').addEventListener('pointerdown',e=>{if(!kc.hidden&&!e.target.closest('#gkeyc,#gkeyb'))ks(true)});}
  const gr=$('#gres');if(gr&&window.ResizeObserver){const ro=new ResizeObserver(()=>vFit());ro.observe(gr)}}
addEventListener('resize',()=>{if(!$('.vfit'))return;vFit();if($('#slc'))slSize();if($('#msvg'))mapApply();if($('#cbc'))cbKick()});
function artistsMount(){vFit();vWire();if(wanderT&&grMode!='graph')wanderStop();if(grMode=='quiz')qzDraw();else if(grMode=='knowledge')knDraw();else if(grMode=='games')gmDraw();else if(grMode=='tiles')tlDraw();else if(grMode=='tline')tmDraw();else if(grMode=='whos')wtDraw();else if(grMode=='map')mapMount();else if(grMode=='slice')slMount();else if(grMode=='cube')cbMount();else grMount()}

/* Explore → Lab → Knowledge: Graph, Map and Cube as cards, like Games and Quiz; the fourth is kept for later */
function knDraw(){const b=$('#knz');if(!b)return;
  const card=(k,t,d,f)=>`<button class="qcard" data-kn="${k}">${GMI[k]}<b>${t}</b><span class="qd">${d}</span><span class="qf"><span>${f}</span><span class="qgo">›</span></span></button>`,
    na=[...grData().n.keys()].filter(x=>x.startsWith('a:')).length;
  b.innerHTML=`<div class="qcards">${card('graph','Graph','Artists and how they connect.',na?plur(na,'artist'):'')}${card('map','Map','Where they started, where you saw them.','')}${card('cube','Cube','Places and years in 3D.','')}<div class="qcard qblank" aria-hidden="true"></div></div>`;
  const g=b.querySelector('.qcards'),top=g.getBoundingClientRect().top+scrollY,pb=parseFloat(getComputedStyle(document.body).paddingBottom)||0;
  g.style.height=Math.max(300,innerHeight-top-pb)+'px';
  b.querySelectorAll('[data-kn]').forEach(e=>e.onclick=()=>{grMode=e.dataset.kn;try{KV.setItem('vinylGraphMode','knowledge')}catch(x){}render()})}
/* Explore → Lab → Games: four cards like the Quiz page: Slice and Tiles, and two kept for later games */
function gmDraw(){const b=$('#gmz');if(!b)return;
  b.innerHTML=`<div class="qcards"><button class="qcard" id="gslice"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20L16 8l3-4-4 3L3 19z"/><path d="M14 14l2 2M17 11l2 2"/></svg><b>Slice</b><span class="qd">Cut selection B, spare A.</span><span class="qf"><span>${slStat.best?`Best ${slStat.best.toLocaleString('sv-SE')}`:'New'}</span><span class="qgo">›</span></span></button><button class="qcard" id="gtiles"><svg viewBox="0 0 30 30" aria-hidden="true">${[...Array(16).keys()].map(i=>i==10?`<rect x="16.5" y="16.5" width="5" height="5"/>`:`<rect x="${2.5+(i%4)*7}" y="${2.5+Math.floor(i/4)*7}" width="5" height="5" class="f"/>`).join('')}</svg><b>Tiles</b><span class="qd">Slide a cover back together.</span><span class="qf"><span>${tlStat.solved?`Best ${tlStat.bestMv} moves`:'New'}</span><span class="qgo">›</span></span></button>${'<div class="qcard qblank" aria-hidden="true"></div>'.repeat(2)}</div>`;
  const g=b.querySelector('.qcards'),top=g.getBoundingClientRect().top+scrollY,pb=parseFloat(getComputedStyle(document.body).paddingBottom)||0;
  g.style.height=Math.max(300,innerHeight-top-pb)+'px';
  $('#gslice').onclick=()=>{grMode='slice';try{KV.setItem('vinylGraphMode','games')}catch(e){}render()};
  $('#gtiles').onclick=()=>{grMode='tiles';try{KV.setItem('vinylGraphMode','games')}catch(e){}render()};
}
/* Explore → Lab → Quiz → Timeline (the second Quiz page): build a timeline one album at a time. One album starts it; each new one, shown at the
   top, goes in the gap you tap. Newest is at the top and oldest at the bottom, as on the Timeline tab, said by the axis
   labels and by every gap ("Between 1983 and 1968"). The album then takes its true place either way; a wrong place costs one of three lives.
   Albums from the same year are right on either side. Only albums with a looked-up original year take part (a reissue's
   pressing year would make it unfair); ones with a saved cover come first. A game in progress stays if you leave */
let tmStat={best:0,games:0};try{Object.assign(tmStat,JSON.parse(KV.getItem('vinylTimeline')||'{}'))}catch(e){}
let tm=null;
const tmY=r=>+origY(r);
function tmStart(){const seen=new Set(),pool=[];recs.forEach(r=>{if(!origY(r)||isVarious(artKey(artName(r.artist))))return;const k=smKey(r);if(seen.has(k))return;seen.add(k);pool.push(r)});
  if(pool.length<10){tm={fail:`Timeline needs at least ten albums with an original year; you have ${pool.length}. Look them up in Data → Lookups (original years).`};return}
  const deck=[...shuf(pool.filter(r=>cov[ridOf(r)]?.u)),...shuf(pool.filter(r=>!cov[ridOf(r)]?.u))].slice(0,80);
  tm={deck,placed:[deck[0]],i:1,miss:0,right:0,last:null,done:false};tmStat.games++;tmSave()}
const tmSave=()=>{try{KV.setItem('vinylTimeline',JSON.stringify(tmStat))}catch(e){}};
const tmCov=r=>{const c=cov[ridOf(r)];return c&&c.u?` style="background-image:url(${esc(c.u)})"`:''};
// what a gap means, in words: newer than the first, between two, older than the last
function tmGap(k){const p=tm.placed,a=p[k-1],b=p[k];
  if(!a)return `Newer than ${tmY(b)}`;if(!b)return `Older than ${tmY(a)}`;const x=tmY(a),y=tmY(b);return x==y?`Also ${x}`:`Between ${x} and ${y}`}
function tmPlace(k){if(tm.done)return;const r=tm.deck[tm.i],y=tmY(r),p=tm.placed;
  const ok=(k==0||tmY(p[k-1])>=y)&&(k==p.length||tmY(p[k])<=y);
  p.push(r);p.sort((a,b)=>tmY(b)-tmY(a));tm.i++;if(ok)tm.right++;else tm.miss++;tm.last={r,ok};
  if(tm.miss>=3||tm.i>=tm.deck.length){tm.done=true;tm.newBest=tm.right>tmStat.best;if(tm.newBest)tmStat.best=tm.right;tmSave()}
  tmDraw()}
function tmDraw(){const b=$('#tmz');if(!b)return;const back=`<button class="qback" data-gmode="quiz">‹ Quiz</button>`;
  if(!tm)tmStart();
  if(tm.fail){b.innerHTML=`${back}<b class="qtt">Timeline</b><p class="mute" style="margin:8px 0 0">${esc(tm.fail)}</p>`;tm=null;return}
  const p=tm.placed,L=tm.last,cur=tm.done?null:tm.deck[tm.i],row=r=>`<button class="tmi${L&&L.r===r?(L.ok?' new':' new no'):''}" data-tmrec="${esc(r.id)}"><span class="y">${tmY(r)}</span><i${tmCov(r)}></i><span>${esc(r.title)}<em>${esc(artName(r.artist))}</em></span></button>`;
  let h=`${back}<p class="mute" style="margin:0 0 8px;display:flex;justify-content:space-between"><span>${plur(tm.right,'album')} placed right</span><span>Lives ${'●'.repeat(3-tm.miss)}${'○'.repeat(tm.miss)}</span></p>`;
  if(L)h+=`<p class="tmres ${L.ok?'ok':'no'}">${L.ok?'Right':'Not quite'}: ${esc(L.r.title)} is from ${tmY(L.r)}.</p>`;
  if(cur)h+=`<div class="tmcur"><i${tmCov(cur)}></i><div><b>${esc(cur.title)}</b><em>${esc(artName(cur.artist))}</em><small>Tap where it goes · newest at the top</small></div></div>`;
  else h+=`<div class="tmcur" style="display:block"><b style="font-size:20px">${plur(tm.right,'album')} placed right</b><em>${tm.miss>=3?'Three misses. ':'That was every album you have a year for. '}${tm.newBest&&tm.right?'Your best so far.':`Your best is ${tmStat.best}.`} The timeline runs ${tmY(p[p.length-1])}–${tmY(p[0])}.</em><button class="btn pri" id="tmagain" style="margin:10px 0 0">New timeline</button></div>`;
  h+=`<div class="tmax">▲ Newer</div><div class="tml">`;
  p.forEach((r,k)=>{if(cur)h+=`<button class="tmg" data-tmk="${k}">${tmGap(k)}</button>`;h+=row(r)});
  if(cur)h+=`<button class="tmg" data-tmk="${p.length}">${tmGap(p.length)}</button>`;
  h+=`</div><div class="tmax">▼ Older</div>`;
  b.innerHTML=h;
  b.querySelectorAll('[data-tmk]').forEach(e=>e.onclick=()=>tmPlace(+e.dataset.tmk));
  b.querySelectorAll('[data-tmrec]').forEach(e=>e.onclick=()=>openRecSheet(e.dataset.tmrec));
  if($('#tmagain'))$('#tmagain').onclick=()=>{tm=null;tmDraw();window.scrollTo(0,0)}}
/* Explore → Lab → Games → Tiles: one of your covers cut into a 4×4 sliding puzzle with one tile missing. It's shuffled
   with real slides from the solved board, so it can always be solved. Tap a tile in the gap's row or column to slide it
   (and the ones between) over; hold the board to see the whole cover. A game in progress stays when you leave Tiles */
// the label logos (the game and the full card's logo) were taken out in v124; their saved lists go too
try{['vinylLogos','vinylLogoGame','vinylLogoMini'].forEach(k=>{if(KV.getItem(k)!=null)KV.removeItem(k)})}catch(e){}
let tlStat={games:0,solved:0,bestMv:0,bestT:0};try{Object.assign(tlStat,JSON.parse(KV.getItem('vinylTiles')||'{}'))}catch(e){}
let tl=null,tlTick=0;
const tlTime=ms=>{const t=Math.round(ms/1000);return Math.floor(t/60)+':'+String(t%60).padStart(2,'0')};
function tlShuffle(){const o=[...Array(16).keys()];let e=15,prev=-1;
  for(let i=0;i<300||o.every((v,j)=>v==j);i++){const r=e>>2,c=e&3,n=[];if(r)n.push(e-4);if(r<3)n.push(e+4);if(c)n.push(e-1);if(c<3)n.push(e+1);
    const k=n.filter(x=>x!=prev),j=k[Math.floor(Math.random()*k.length)];[o[e],o[j]]=[o[j],o[e]];prev=e;e=j}
  return o}
async function tlStart(){const pool=shuf(cqPool());if(!pool.length){tl={fail:'Tiles needs albums with a saved cover. Turn covers on (Data → Lookups) and browse your records for a while.'};tlDraw();return}
  const game={loading:true};tl=game;tlDraw();
  for(const r of pool.slice(0,12)){const im=await cqImage(r);if(tl!==game)return;if(!im)continue;
    const c=document.createElement('canvas');c.width=c.height=Math.min(600,im.width);c.getContext('2d').drawImage(im,0,0,c.width,c.height);
    let url;try{url=c.toDataURL('image/jpeg',.88)}catch(e){continue}
    tl={r,url,o:tlShuffle(),mv:0,t0:0,t1:0,done:false};tlStat.games++;tlSave();tlDraw();return}
  tl={fail:"Couldn't load a cover right now. Check that you're online.",retry:true};tlDraw()}
const tlSave=()=>{try{KV.setItem('vinylTiles',JSON.stringify(tlStat))}catch(e){}};
function tlPlace(){const b=$('#tlb');if(!b)return;b.classList.toggle('done',tl.done);
  b.querySelectorAll('.tlt').forEach(t=>{const i=tl.o.indexOf(+t.dataset.v);t.style.left=(i%4)*25+'%';t.style.top=(i>>2)*25+'%'});
  const m=$('#tlmv');if(m)m.textContent=plur(tl.mv,'move')}
function tlMove(i){if(tl.done)return;const e=tl.o.indexOf(15);if(i==e)return;
  let step;if((i>>2)==(e>>2))step=i>e?1:-1;else if((i&3)==(e&3))step=i>e?4:-4;else return;
  if(!tl.t0)tl.t0=Date.now();
  for(let k=e;k!=i;k+=step){[tl.o[k],tl.o[k+step]]=[tl.o[k+step],tl.o[k]];tl.mv++}
  if(tl.o.every((v,j)=>v==j)){tl.done=true;tl.t1=Date.now();const t=tl.t1-tl.t0;tl.newMv=!tlStat.bestMv||tl.mv<tlStat.bestMv;tl.newT=!tlStat.bestT||t<tlStat.bestT;
    tlStat.solved++;if(tl.newMv)tlStat.bestMv=tl.mv;if(tl.newT)tlStat.bestT=t;tlSave();tlPlace();setTimeout(tlDraw,450);return}
  tlPlace()}
function tlDraw(){const b=$('#tlz');if(!b)return;clearInterval(tlTick);
  const back=`<button class="qback" data-gmode="games">‹ Games</button>`;
  if(!tl){b.innerHTML=back;tlStart();return}
  if(tl.loading){b.innerHTML=`${back}<p class="mute" style="margin:8px 0 0">Picking one of your covers…</p>`;return}
  if(tl.fail){b.innerHTML=`${back}<p class="mute" style="margin:8px 0 12px">${esc(tl.fail)}</p>${tl.retry?'<button class="btn pri" id="tlnew">Try again</button>':''}`;if($('#tlnew'))$('#tlnew').onclick=()=>{tl=null;tlDraw()};return}
  const r=tl.r,y=origY(r)||r.year,tiles=[...Array(16).keys()].map(v=>`<div class="tlt${v==15?' e':''}" data-v="${v}" style="background-image:url(${tl.url});background-position:${(v%4)*100/3}% ${(v>>2)*100/3}%"></div>`).join('');
  b.innerHTML=`${back}<div class="tlhd"><span id="tlmv">${plur(tl.mv,'move')}</span><span id="tltm">${tlTime(tl.t0?(tl.t1||Date.now())-tl.t0:0)}</span></div>
    <div class="tlb${tl.done?' done':''}" id="tlb" role="img" aria-label="${tl.done?'The cover':'A sliding puzzle of an album cover'}">${tiles}<div class="tlpk" style="background-image:url(${tl.url})"></div></div>`+
    (tl.done?`<div class="tlinfo"><b>${esc(r.title)}</b><em>${esc(artName(r.artist))}${y?' · '+esc(String(y)):''}</em></div>
      <p class="tlok">Solved in ${plur(tl.mv,'move')} · ${tlTime(tl.t1-tl.t0)}</p>
      <p class="mute" style="margin:4px 0 0;font-size:12px">${tl.newMv&&tl.newT?'Your best yet, in moves and time.':tl.newMv?'Your fewest moves yet.':tl.newT?'Your fastest yet.':`Best ${plur(tlStat.bestMv,'move')} · ${tlTime(tlStat.bestT)}`}</p>
      <div class="cqrow"><button class="btn cqib" id="tlcard" aria-label="Open the card" title="Open the card"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="13" height="14"/><path d="M16 7.2a5 5 0 0 1 0 9.6"/><circle cx="16" cy="12" r="1"/></svg></button>
      <button class="btn pri" id="tlnew">New cover</button>
      <button class="btn cqib${r.nx?' on':''}" id="tlnx" aria-pressed="${!!r.nx}" aria-label="${r.nx?'In play next':'Play next'}" title="${r.nx?'In play next':'Play next'}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5l8 5-8 5zM15 7h6M15 12h6M4 19h17"/></svg></button></div>`
    :`<p class="cqres">Tap a tile in the gap's row or column · hold to peek</p><div class="cqrow"><button class="btn" id="tlshuf" style="flex:1">Shuffle</button><button class="btn" id="tlnew" style="flex:1">New cover</button></div>`);
  tlPlace();
  $('#tlnew').onclick=()=>{tl=null;tlDraw()};
  if($('#tlshuf'))$('#tlshuf').onclick=()=>{Object.assign(tl,{o:tlShuffle(),mv:0,t0:0,t1:0});tlDraw()};
  if($('#tlcard'))$('#tlcard').onclick=()=>openRecSheet(r.id);
  if($('#tlnx'))$('#tlnx').onclick=()=>{r.nx=r.nx?0:Date.now();save();tlDraw()};
  // a tap slides; a hold shows the whole cover until you let go
  const bd=$('#tlb');let hold=0,peeked=false,down=null;
  bd.onpointerdown=e=>{down=e.target.closest('.tlt');peeked=false;clearTimeout(hold);hold=setTimeout(()=>{peeked=true;bd.classList.add('peek')},300)};
  bd.onpointerup=()=>{clearTimeout(hold);if(peeked){bd.classList.remove('peek');return}if(down&&!tl.done)tlMove(tl.o.indexOf(+down.dataset.v));down=null};
  bd.onpointercancel=bd.onpointerleave=()=>{clearTimeout(hold);bd.classList.remove('peek');down=null};bd.oncontextmenu=e=>e.preventDefault();
  if(!tl.done)tlTick=setInterval(()=>{const t=$('#tltm');if(!t||!tl||tl.done){clearInterval(tlTick);return}if(tl.t0)t.textContent=tlTime(Date.now()-tl.t0)},1000)}
/* Explore → Lab → Games → Slice: a silly game built on your selections. Album covers fly up from the bottom; slice the ones
   in selection B with a swipe, and spare selection A: slicing one of those ends the game at once. Slicing any other
   album, or letting a B fall, costs one of three lives. Covers not seen yet are drawn as text cards until they load */
let slStat={best:0,games:0};try{slStat={...slStat,...JSON.parse(KV.getItem('vinylSliceSel')||'{}')}}catch(e){}
let sl=null,slRaf=0,slFetching=false,slCol={hl:'#c6ff00',red:'#ff2e88',line2:'#3b3b3b',mono:'monospace',s1:'#c6ff00',s2:'#ff6a2b'};const slImgs=new Map();
function slPools(){const seen=new Set(),P={cut:[],keep:[],other:[]};
  // one card per album; selected copies first, so an album in A or B counts as A or B
  recs.filter(r=>r.fav==1||r.fav==2).concat(recs.filter(r=>r.fav!=1&&r.fav!=2)).forEach(r=>{if(!r.fav&&isVarious(artKey(artName(r.artist))))return;const k=smKey(r);if(seen.has(k))return;seen.add(k);
    (r.fav==2?P.cut:r.fav==1?P.keep:P.other).push(r)});
  // the rest: albums with a saved cover first, so the sky isn't all text cards
  P.other=shuf(P.other.filter(r=>cov[ridOf(r)]?.u)).concat(shuf(P.other.filter(r=>!cov[ridOf(r)]?.u))).slice(0,120);
  shuf(P.cut);shuf(P.keep);return P}
function slImg(r){const rid=ridOf(r);if(slImgs.has(rid))return slImgs.get(rid);const c=cov[rid];if(!c||!c.u)return null;
  const i=new Image();i.decoding='async';i.src=c.u;slImgs.set(rid,i);return i}
// covers in selections B and A you haven't browsed to yet are looked up in the background, about a second each
async function slFetch(P){if(slFetching||!covOn()||navigator.onLine===false)return;slFetching=true;
  for(const r of [...P.cut,...P.keep.slice(0,12)]){const rid=ridOf(r);if(haveCov(rid))continue;if(!$('#slc'))break;
    try{const res=await findCover(r);cov[rid]=res||{n:Date.now()};saveCov()}catch(e){break}}
  slFetching=false}
function sliceHTML(){return `<div class="mapw vfit" id="slw"><canvas id="slc" aria-label="Slice: swipe across the covers in selection B"></canvas><div class="slov" id="slov"></div></div>`}
function slSize(){const c=$('#slc');if(!c)return;const d=devicePixelRatio||1,w=c.clientWidth,h=c.clientHeight;
  c.width=Math.round(w*d);c.height=Math.round(h*d);if(sl){sl.W=w;sl.H=h}}
function slCard(){const el=$('#slov');if(!el)return;const P=sl?sl.P:slPools(),m=P.cut.length;
  const chip=n=>`<span class="slsel c${n}">${SELN[n]}</span>`;
  if(sl&&sl.over){const o=sl.over,nb=sl.score>0&&sl.newBest;
    el.innerHTML=`<div><p class="slk${o.a?' bad':''}">Game over</p>
      <p class="slw">${o.a?`You sliced ${esc(artName(o.r.artist))}, ${esc(o.r.title)}. That one is in selection A.`:esc(o.why)}</p>
      <p class="sls">${sl.score.toLocaleString('sv-SE')}</p>
      <p class="mute">${nb?'New best!':`Best ${slStat.best.toLocaleString('sv-SE')}`} · ${plur(sl.cut,'album')} from B sliced${sl.maxCombo>1?` · longest combo ${sl.maxCombo}`:''}</p>
      <div class="slb"><button class="btn" data-gmode="games">‹ Games</button><button class="btn pri" data-slgo="1">Again</button>${sl.last?`<button class="btn" data-slrec="${esc(sl.last.id)}">Open ${esc(sl.last.title)}</button>`:''}</div></div>`;return}
  el.innerHTML=`<div><p class="slk">Slice</p>
    <p class="slw">Swipe across the covers in ${chip(2)} selection B.<br>Spare everything else, and never touch ${chip(1)} selection A: slicing one ends the game.</p>
    <p class="mute">B +100, more for several in one swipe. Slicing another album or letting a B fall costs a life; you have three.${slStat.best?` Best ${slStat.best.toLocaleString('sv-SE')}.`:''}</p>
    ${m?`<div class="slb"><button class="btn" data-gmode="games">‹ Games</button><button class="btn pri" data-slgo="1">Start</button></div><p class="mute" style="font-size:11px">${plur(m,'album')} in B, ${P.keep.length} in A. Change them on the Selected tab or any record card.</p>`:'<p class="mute">Selection B is empty, so there is nothing to slice. Hold a record\'s card until it steps to B, or pick B on its full card.</p><div class="slb"><button class="btn" data-gmode="games">‹ Games</button></div>'}</div>`}
function slStart(){const c=$('#slc');if(!c)return;const P=sl?sl.P:slPools();if(!P.cut.length)return;
  sl={P,items:[],fx:[],trail:[],ix:{},score:0,lives:3,t:0,next:.3,cut:0,maxCombo:0,last:null,over:null,stroke:null,W:c.clientWidth,H:c.clientHeight,lt:0};
  slSize();$('#slov').innerHTML='';slFetch(P);if(!slRaf)slRaf=requestAnimationFrame(slTick)}
function slEnd(why,r){if(sl.over)return;sl.over={a:!!r,r,why};slStat.games++;sl.newBest=sl.score>slStat.best;if(sl.newBest)slStat.best=sl.score;
  try{KV.setItem('vinylSliceSel',JSON.stringify(slStat))}catch(e){}
  try{navigator.vibrate&&navigator.vibrate(r?[120,60,220]:200)}catch(e){}
  setTimeout(slCard,r?700:400)}
function slSpawn(){const {W,H}=sl,s=Math.max(56,Math.min(W,H)*.2),n=1+(Math.random()<Math.min(.6,.15+sl.t/60)?1:0)+(Math.random()<Math.min(.35,sl.t/120)?1:0);
  for(let i=0;i<n;i++){const u=Math.random(),kind=u<.5?'cut':u<.66&&sl.P.keep.length?'keep':'other';
    const pool=sl.P[kind].length?sl.P[kind]:sl.P.cut,j=sl.ix[kind]=((sl.ix[kind]??-1)+1)%pool.length,r=pool[j];
    const g=H*1.5,apex=H*(.1+.32*Math.random()),x=W*(.12+.76*Math.random()),vy=-Math.sqrt(2*g*(H+s*.6-apex)),tUp=-vy/g,tx=W*(.2+.6*Math.random());
    sl.items.push({r,kind:pool==sl.P[kind]?kind:'cut',x,y:H+s*.6,vx:(tx-x)/(tUp*2),vy,g,rot:(Math.random()-.5)*.8,vr:(Math.random()-.5)*2.4,s,img:slImg(r)})}}
function slLabel(text,x,y,col){sl.fx.push({label:text,x,y,col,age:0})}
function slCut(it,ang){sl.items.splice(sl.items.indexOf(it),1);const nx=-Math.sin(ang),ny=Math.cos(ang);
  [1,-1].forEach(side=>sl.fx.push({...it,half:true,a:ang-it.rot,side,vx:it.vx+nx*side*140,vy:it.vy*.3+ny*side*140-60,vr:it.vr+side*3,age:0}));
  if(it.kind=='cut'){const st=sl.stroke;st.hits++;const pts=100*st.hits;sl.score+=pts;sl.cut++;sl.last=it.r;sl.maxCombo=Math.max(sl.maxCombo,st.hits);
    slLabel('+'+pts,it.x,it.y-it.s*.6,slCol.hl);try{navigator.vibrate&&navigator.vibrate(12)}catch(e){}}
  else if(it.kind=='keep'){slLabel('THAT WAS A!',it.x,it.y-it.s*.6,slCol.red);slEnd('',it.r)}
  else{sl.lives--;slLabel('NOT IN B',it.x,it.y-it.s*.6,slCol.red);try{navigator.vibrate&&navigator.vibrate(60)}catch(e){}
    if(sl.lives<=0)slEnd(`Three lives gone. The last one was ${artName(it.r.artist)}, ${it.r.title}.`)}}
function slSwipe(x0,y0,x1,y1,dt){if(!sl||sl.over)return;const dx=x1-x0,dy=y1-y0,L=Math.hypot(dx,dy);if(L<2||L/Math.max(dt,1)<.25)return;
  const ang=Math.atan2(dy,dx);
  for(const it of sl.items.slice()){const t=Math.max(0,Math.min(1,((it.x-x0)*dx+(it.y-y0)*dy)/(L*L))),px=x0+dx*t,py=y0+dy*t;
    if(Math.hypot(it.x-px,it.y-py)<it.s*.42)slCut(it,ang)}}
function slCover(x,it){const s=it.s,h=s/2;x.save();x.translate(it.x,it.y);x.rotate(it.rot);
  if(it.half){x.rotate(it.a);x.beginPath();x.rect(-s,it.side>0?0:-s,2*s,s);x.rotate(-it.a);x.clip()}
  if(it.kind!='other'){x.strokeStyle=it.kind=='keep'?slCol.s1:slCol.s2;x.lineWidth=3;x.strokeRect(-h-6,-h-6,s+12,s+12)}
  const im=it.img;if(im&&im.complete&&im.naturalWidth)x.drawImage(im,-h,-h,s,s);
  else{let hs=0;for(const ch of it.r.artist)hs=(hs*31+ch.charCodeAt(0))%360;x.fillStyle=`hsl(${hs},35%,22%)`;x.fillRect(-h,-h,s,s);
    x.fillStyle='#eee';x.textBaseline='top';const lines=[];[[artName(it.r.artist),'700'],[it.r.title,'400']].forEach(([t,wt])=>{x.font=`${wt} ${Math.round(s/8.5)}px ${slCol.mono}`;
      let cur='';String(t).toUpperCase().split(/\s+/).forEach(wd=>{const tr=cur?cur+' '+wd:wd;if(x.measureText(tr).width>s-10&&cur){lines.push([cur,x.font]);cur=wd}else cur=tr});if(cur)lines.push([cur,x.font])});
    lines.slice(0,6).forEach(([t,f],i)=>{x.font=f;x.fillText(t,-h+5,-h+5+i*s/7.5,s-10)})}
  x.lineWidth=2;x.strokeStyle='#000';x.strokeRect(-h,-h,s,s);x.restore()}
function slTick(now){const c=$('#slc');if(!c||!sl){slRaf=0;return}
  const dt=Math.min(.05,sl.lt?(now-sl.lt)/1000:0);sl.lt=now;const {W,H}=sl,sp=1+Math.min(.7,sl.t/90),d=dt*sp;
  if(!sl.over){sl.t+=dt;sl.next-=dt;if(sl.next<=0){slSpawn();sl.next=Math.max(.45,1-sl.t/90)*(.7+.6*Math.random())}}
  sl.items.forEach(it=>{it.x+=it.vx*d;it.y+=it.vy*d;it.vy+=it.g*d;it.rot+=it.vr*d});
  for(const it of sl.items.slice())if(it.vy>0&&it.y-it.s>H){sl.items.splice(sl.items.indexOf(it),1);
    if(it.kind=='cut'&&!sl.over){sl.lives--;slLabel('MISSED',Math.max(40,Math.min(W-40,it.x)),H-30,slCol.red);try{navigator.vibrate&&navigator.vibrate(60)}catch(e){}
      if(sl.lives<=0)slEnd(`Three lives gone. ${artName(it.r.artist)}, ${it.r.title} fell through.`)}}
  sl.fx.forEach(f=>{f.age+=dt;if(f.half){f.x+=f.vx*d;f.y+=f.vy*d;f.vy+=f.g*d;f.rot+=f.vr*d}else f.y-=30*dt});
  sl.fx=sl.fx.filter(f=>f.half?f.y-f.s<H:f.age<.9);
  const k=devicePixelRatio||1,x=c.getContext('2d');x.setTransform(k,0,0,k,0,0);x.clearRect(0,0,W,H);
  sl.fx.filter(f=>f.half).forEach(f=>slCover(x,f));sl.items.forEach(it=>slCover(x,it));
  // the blade: a lime trail of the last fifth of a second
  const tr=sl.trail=sl.trail.filter(p=>now-p.t<180);
  if(tr.length>1){x.lineCap='round';x.lineJoin='round';
    for(let i=1;i<tr.length;i++){const f=1-(now-tr[i].t)/180;x.strokeStyle=slCol.hl;x.globalAlpha=Math.max(0,f);x.lineWidth=2+7*f;x.beginPath();x.moveTo(tr[i-1].x,tr[i-1].y);x.lineTo(tr[i].x,tr[i].y);x.stroke()}
    x.globalAlpha=1}
  const mono=slCol.mono;
  sl.fx.filter(f=>!f.half).forEach(f=>{x.globalAlpha=Math.max(0,1-f.age/.9);x.fillStyle=f.col;x.font=`700 15px ${mono}`;x.textAlign='center';x.fillText(f.label,f.x,f.y)});
  x.globalAlpha=1;x.textAlign='left';x.textBaseline='top';x.fillStyle=slCol.hl;x.font=`700 26px ${mono}`;x.fillText(sl.score.toLocaleString('sv-SE'),12,10);
  for(let i=0;i<3;i++){const lx=W-14-i*18,on=i<sl.lives;x.strokeStyle=on?slCol.hl:slCol.line2;x.lineWidth=2;x.strokeRect(lx-12,14,12,12);if(on){x.fillStyle=slCol.hl;x.fillRect(lx-9,17,6,6)}}
  if(sl.stroke&&sl.stroke.hits>1){x.textAlign='center';x.fillStyle=slCol.hl;x.font=`700 13px ${mono}`;x.fillText(`COMBO ×${sl.stroke.hits}`,W/2,16)}
  // after the game, keep animating until the last pieces have fallen
  if(sl.over&&!sl.items.length&&!sl.fx.length){slRaf=0;return}
  slRaf=requestAnimationFrame(slTick)}
function slMount(){const c=$('#slc');if(!c)return;
  slCol={hl:cssVar('--hl'),red:cssVar('--red'),line2:cssVar('--line2'),mono:cssVar('--mono')||'monospace',s1:cssVar('--s1'),s2:cssVar('--s2')};
  // a round left half-way (another tab, another mode) isn't resumed: back here it's the start card again
  if(sl&&!sl.over)sl=null;slSize();slCard();slFetch(sl?sl.P:slPools());
  let last=null;
  c.onpointerdown=e=>{if(!sl||sl.over)return;c.setPointerCapture(e.pointerId);const b=c.getBoundingClientRect();last={x:e.clientX-b.left,y:e.clientY-b.top,t:performance.now()};sl.stroke={hits:0};sl.trail=[last]};
  c.onpointermove=e=>{if(!last||!sl)return;const b=c.getBoundingClientRect(),p={x:e.clientX-b.left,y:e.clientY-b.top,t:performance.now()};
    slSwipe(last.x,last.y,p.x,p.y,p.t-last.t);sl.trail.push(p);last=p};
  c.onpointerup=c.onpointercancel=()=>{last=null}}

/* Explore → Lab → Cube: a map on the floor and time going up. Every artist with a home town is a dot above it, raised
   to the middle year of its records (original years where known), so busy cities grow towers. Colour is the genre
   family and dot size how many of its records you have.
   Drag to turn, pinch or scroll to zoom, tap a dot to centre on it; the corner button steps through 3D, top, front and side */
// the selection colours: electronic purple, hip hop lime, jazz orange; related genres are tones drawn towards them
// ([colour, hue turn, lightness, saturation]), so light mode follows the selection colours' darker shades
const CB_FAM=[['Electronic',/^(Electronic|Ambient|IDM|Drum n Bass)/,['--s3',0,0,0]],['Industrial · EBM',/^(Industrial|EBM|Metal)/,['--s3',-30,-6,0]],
  ['New wave · pop',/^(New Wave|Pop)/,['--s3',34,8,0]],['Hip hop',/^Hip Hop/,['--s1',0,0,0]],['Jazz · blues',/^(Jazz|Blues)/,['--s2',0,0,0]],
  ['Soul · R&B · world',/^(Funk|R&B|Gospel|Reggae|World|Latin|Brass)/,['--s2',-16,2,0]],['Classical · film',/^(Classical|Soundtrack|Spoken|Comedy|Stage)/,['--s2',24,8,-45]],
  ['Rock · folk',/^(Alternative|Rock|Folk|Country|Punk)/,null]];
// the floor shows North America and Europe (with the Caribbean); artists from farther away are left out and counted
const CB_BOX={w:-135,e:45,s:15,n:72};
const CB_VIEWS=[['3D',null],['Top',[0,Math.PI/2-.001]],['Front',[0,.06]],['Side',[-Math.PI/2,.06]]];
let cbCache=null,cbSel=null,cbRaf=0,cbProjd=[],cbCol={};
const cbV={yaw:-.55,pit:.55,ty:-.55,tp:.55,z:1,tz:1,cx:.5,cz:.5,tcx:.5,tcz:.5,cy:.3,tcy:.3,turn:true,vi:0};
function cbData(){const key=grKey()+':'+plcVer+':'+Object.keys(arts).length;if(cbCache&&cbCache.key==key)return cbCache;
  const g=artGroups(),pts=[];let tot=0;
  g.forEach(o=>{if(isVarious(o.k))return;tot++;const q=artPlace(o.k);if(!q)return;
    const at=plcChain(q).ch.find(x=>plc.wd[x]&&plc.wd[x].ll);if(!at)return;
    const ys=o.rs.map(effY).filter(y=>y>1900&&y<2100).sort((a,b)=>a-b);if(!ys.length)return;
    const gc={};o.rs.forEach(r=>{const k=(r.genre||'').split(/,\s*/)[0];gc[k]=(gc[k]||0)+1});const gen=Object.entries(gc).sort((a,b)=>b[1]-a[1])[0][0];
    let f=CB_FAM.findIndex(x=>x[1].test(gen));if(f<0)f=8;
    const [lat,lon]=plc.wd[at].ll;
    pts.push({k:o.k,name:o.name,c:o.rs.length,yr:ys[ys.length>>1],y0:ys[0],y1:ys[ys.length-1],f,gen,q:at,pl:plc.wd[at].n,lat,lon})});
  const far=pts.length,outK=new Map();for(let i=pts.length-1;i>=0;i--){const p=pts[i];if(p.lon<CB_BOX.w||p.lon>CB_BOX.e||p.lat<CB_BOX.s||p.lat>CB_BOX.n){outK.set(p.k,p.pl);pts.splice(i,1)}}
  const out=far-pts.length;
  if(!pts.length)return cbCache={key,pts,tot,out,outK,cities:[],y0:1960,y1:2020};
  // the floor covers only where your artists come from: west to east and south to north each stretched to fill it, so
  // the two run at different scales and the empty oceans and poles around them are cropped away; north is away from you
  const xs=pts.map(p=>p.lon),ys=pts.map(p=>p.lat),x0=Math.min(...xs),x1=Math.max(...xs),z0=Math.min(...ys),z1=Math.max(...ys),
    sx=Math.max(x1-x0,4),sz=Math.max(z1-z0,3),ux=v=>.04+.92*(v-(x0+x1)/2+sx/2)/sx,uz=v=>.04+.92*(v-(z0+z1)/2+sz/2)/sz;
  const yA=Math.floor(Math.min(...pts.map(p=>p.yr))/10)*10,yB=Math.max(yA+10,Math.ceil((Math.max(...pts.map(p=>p.yr))+1)/10)*10);
  // artists from one town spiral out around it, oldest in the middle, so each town is a tower, not a single stack of dots
  const by=new Map();pts.forEach(p=>{if(!by.has(p.q))by.set(p.q,[]);by.get(p.q).push(p)});
  const cities=[];by.forEach((l,q)=>{l.sort((a,b)=>a.yr-b.yr||b.c-a.c);const bx=ux(l[0].lon),bz=uz(l[0].lat);
    l.forEach((p,j)=>{const an=j*2.39996,r=.0045*Math.sqrt(j);p.x=bx+Math.cos(an)*r;p.z=bz+Math.sin(an)*r;p.h=(p.yr-yA)/(yB-yA)*.8});
    cities.push({name:l[0].pl,n:l.length,x:bx,z:bz})});
  cities.sort((a,b)=>b.n-a.n);
  return cbCache={key,pts,tot,out,outK,cities,y0:yA,y1:yB}}
function cbP(x,y,z,W,H){x-=cbV.cx;z-=cbV.cz;y-=cbV.cy;const c=Math.cos(cbV.yaw),s=Math.sin(cbV.yaw),X=x*c+z*s,Z=-x*s+z*c,cp=Math.cos(cbV.pit),sp=Math.sin(cbV.pit),
  Y=y*cp+Z*sp,Z2=Z*cp-y*sp,k=Math.min(W,H)*.6*cbV.z,f=2.2/(2.2+Z2);return [W/2+X*k*f,H*.42-Y*k*f,Z2,f]}
const cbColOf=f=>f<8&&cbCol.fam?cbCol.fam[f]:cbCol.mute;
function cbTone(t){if(!t)return cbCol.mute;const h=cssVar(t[0]),n=parseInt(h.slice(1),16),r=(n>>16)/255,g=((n>>8)&255)/255,b=(n&255)/255,
  mx=Math.max(r,g,b),mn=Math.min(r,g,b),l=(mx+mn)/2,d=mx-mn,sa=d?d/(1-Math.abs(2*l-1)):0;
  let hu=!d?0:mx==r?((g-b)/d)%6:mx==g?(b-r)/d+2:(r-g)/d+4;hu=hu*60;
  return `hsl(${Math.round((hu+t[1]+360)%360)} ${Math.round(Math.max(0,Math.min(100,sa*100+t[3])))}% ${Math.round(Math.max(10,Math.min(90,l*100+t[2])))}%)`}
function cbDraw(){const c=$('#cbc');if(!c)return false;const W=c.clientWidth,H=c.clientHeight,d=devicePixelRatio||1;
  if(c.width!=Math.round(W*d)||c.height!=Math.round(H*d)){c.width=Math.round(W*d);c.height=Math.round(H*d)}
  const x=c.getContext('2d'),D=cbData(),P=(a,b,e)=>cbP(a,b,e,W,H),line=(a,b)=>{x.beginPath();x.moveTo(a[0],a[1]);x.lineTo(b[0],b[1]);x.stroke()};
  x.setTransform(d,0,0,d,0,0);x.clearRect(0,0,W,H);x.lineWidth=1;
  // floor grid and the cube's edges
  x.strokeStyle=cbCol.line;for(let g=0;g<=1.001;g+=.25){line(P(g,0,0),P(g,0,1));line(P(0,0,g),P(1,0,g))}
  x.strokeStyle=cbCol.line2;[[0,0],[1,0],[0,1],[1,1]].forEach(([a,b])=>line(P(a,0,b),P(a,.8,b)));
  x.globalAlpha=.5;[[0,0,1,0],[0,0,0,1],[1,1,1,0],[1,1,0,1]].forEach(([a,b,e,f])=>line(P(a,.8,b),P(e,.8,f)));x.globalAlpha=1;
  // years up the corner nearest the left of the screen
  const cn=[[0,0],[1,0],[0,1],[1,1]].map(([a,b])=>({a,b,p:P(a,0,b)})).sort((u,v)=>u.p[0]-v.p[0])[0];
  x.font=`500 10px ${cbCol.mono}`;x.fillStyle=cbCol.mute;x.textAlign='right';
  const step=(D.y1-D.y0)>50?20:10;for(let y=D.y0;y<=D.y1;y+=step){const p=P(cn.a,(y-D.y0)/(D.y1-D.y0)*.8,cn.b);x.fillText(y,p[0]-6,p[1]+3)}
  // faint stems, then the dots, farthest first
  const pr=D.pts.map(p=>{const q=P(p.x,p.h,p.z);return {p,q}}).sort((a,b)=>b.q[2]-a.q[2]);cbProjd=pr;
  const zr=Math.sqrt(cbV.z);x.globalAlpha=.07;x.strokeStyle=cbCol.ink;pr.forEach(({p,q})=>{if(p.c>1)line(P(p.x,0,p.z),q)});x.globalAlpha=1;
  pr.forEach(({p,q})=>{const r=(1.2+Math.min(9,Math.sqrt(p.c)*1.5))*q[3]*zr;if(q[0]<-9||q[0]>W+9||q[1]<-9||q[1]>H+9)return;
    const col=cbColOf(p.f),dim=cbSel&&p.k!=cbSel?.5:1;x.fillStyle=col;x.strokeStyle=col;x.beginPath();x.arc(q[0],q[1],r,0,7);
    x.globalAlpha=.5*dim;x.fill();x.globalAlpha=.95*dim;x.stroke()});x.globalAlpha=1;
  // the biggest towns on the floor
  x.textAlign='center';x.font=`600 10px ${cbCol.mono}`;x.fillStyle=cbCol.ink;
  const lb=[];D.cities.slice(0,cbV.z>1.8?14:7).filter(t=>t.n>1).forEach(t=>{const p=P(t.x,0,t.z),n=t.name.toUpperCase().slice(0,16),w=n.length*6.2;
    if(lb.some(b=>Math.abs(b[0]-p[0])<(b[2]+w)/2+4&&Math.abs(b[1]-p[1])<12))return;lb.push([p[0],p[1],w]);x.globalAlpha=.8;x.fillText(n,p[0],p[1]+13)});x.globalAlpha=1;
  const s=cbSel&&D.pts.find(p=>p.k==cbSel);
  if(s){const q=P(s.x,s.h,s.z),g=P(s.x,0,s.z);x.strokeStyle=cbCol.ink;x.lineWidth=1.5;line(g,q);x.beginPath();x.arc(q[0],q[1],7*q[3]*zr,0,7);x.stroke();
    x.beginPath();x.ellipse(g[0],g[1],6,2.5,0,0,7);x.stroke();x.fillStyle=cbCol.ink;x.textAlign='left';x.font=`600 11px ${cbCol.mono}`;
    x.fillText(s.name.length>24?s.name.slice(0,23)+'…':s.name,q[0]+10,q[1]-6)}
  return true}
function cbPan(dx,dy){const c=$('#cbc');if(!c)return;if(cbV.turn){cbV.turn=false;cbV.vi=0;const b=$('#cbvw');if(b)b.textContent='3D'}
  const k=Math.min(c.clientWidth,c.clientHeight)*.6*cbV.z,X=-dx/k,Z=dy/(k*Math.max(.35,Math.sin(cbV.pit))),co=Math.cos(cbV.yaw),si=Math.sin(cbV.yaw),cl=v=>Math.max(-.2,Math.min(1.2,v));
  cbV.cx=cbV.tcx=cl(cbV.cx+X*co-Z*si);cbV.cz=cbV.tcz=cl(cbV.cz+X*si+Z*co)}
function cbKick(){if(!cbRaf)cbRaf=requestAnimationFrame(cbTick)}
function cbTick(){cbRaf=0;if(cbV.turn)cbV.ty+=.0025;const e=(a,b)=>a+(b-a)*.12;
  cbV.yaw=e(cbV.yaw,cbV.ty);cbV.pit=e(cbV.pit,cbV.tp);cbV.z=e(cbV.z,cbV.tz);cbV.cx=e(cbV.cx,cbV.tcx);cbV.cz=e(cbV.cz,cbV.tcz);cbV.cy=e(cbV.cy,cbV.tcy);
  if(!cbDraw())return;
  const still=!cbV.turn&&Math.abs(cbV.yaw-cbV.ty)+Math.abs(cbV.pit-cbV.tp)+Math.abs(cbV.z-cbV.tz)+Math.abs(cbV.cx-cbV.tcx)+Math.abs(cbV.cz-cbV.tcz)+Math.abs(cbV.cy-cbV.tcy)<1e-4;
  if(!still&&!document.hidden)cbKick()}
function cubeHTML(){return `<div class="mapw vfit" id="cbw"><canvas id="cbc" aria-label="Your artists in a cube: a map on the floor, the year going up"></canvas>
    <div class="mzb"><button class="fx" data-cbz="1" aria-label="Zoom in">+</button><button class="fx" data-cbz="-1" aria-label="Zoom out">−</button><button class="fx cbvw" id="cbvw" aria-label="Change the view">${CB_VIEWS[cbV.vi][0]}</button></div>
    <div class="ginfo vov" id="cbinfo"></div></div>`}
// everyone who isn't on the floor, with the reason, most records first
let cbMiss=false;
const CB_WHY=[['far','Farther away','From outside North America and Europe.'],['nf','Not found on MusicBrainz','Fetch artist connections tries these again with looser name matching.'],
  ['nl','Not looked up yet','Data → Lookups → Artist connections.'],['np','No home town','MusicBrainz knows the artist but not where they are from.'],
  ['nm','Home town not on the map yet','Waiting for its coordinates: Data → Lookups → Places and events.'],['ny','No release year','None of their records has a year.']];
function cbMissing(){const D=cbData(),on=new Set(D.pts.map(p=>p.k)),out={};CB_WHY.forEach(w=>out[w[0]]=[]);
  artGroups().forEach(o=>{if(isVarious(o.k)||on.has(o.k))return;const a=arts[o.k];let w,pl='';
    if(D.outK&&D.outK.has(o.k)){w='far';pl=D.outK.get(o.k)}else if(!a)w='nl';else if(!a.m)w='nf';else{const q=artPlace(o.k);
      if(!q)w='np';else if(!plcChain(q).ch.some(x=>plc.wd[x]&&plc.wd[x].ll)){w='nm';pl=(plc.wd[q]||{}).n||''}else w='ny'}
    out[w].push({k:o.k,name:o.name,c:o.rs.length,pl})});
  Object.values(out).forEach(a=>a.sort((x,y)=>y.c-x.c||x.name.localeCompare(y.name)));return out}
function cbMissHTML(){const m=cbMissing(),n=Object.values(m).reduce((s,a)=>s+a.length,0);
  return `<b>Not on the map</b><p class="mute" style="margin:4px 0 0">${plur(n,'artist')}, most records first. Tap one to open it in the graph.</p>`+
    CB_WHY.filter(w=>m[w[0]].length).map(([k,t,d])=>`<label style="margin-top:12px">${t} · ${m[k].length}</label><p class="mute" style="margin:2px 0 0;font-size:12px">${d}</p>
      <div class="mlist">${m[k].slice(0,60).map(a=>`<button data-qgo="a:${esc(a.k)}"><span>${esc(a.name)}${a.pl?` <em>${esc(a.pl)}</em>`:''}</span><em>${a.c}</em></button>`).join('')}${m[k].length>60?`<p class="mute">And ${m[k].length-60} more.</p>`:''}</div>`).join('')+
    `<button class="btn" data-cbmiss="0" style="margin-top:10px">‹ Back to the map</button>`}
function cbInfo(){const el=$('#cbinfo');if(!el)return;const D=cbData();
  if(cbMiss&&!cbSel){el.innerHTML=cbMissHTML();return}
  const s=cbSel&&D.pts.find(p=>p.k==cbSel);
  if(!s){const fam=[...new Set(D.pts.map(p=>p.f))].sort((a,b)=>a-b);
    el.innerHTML=`<b>Map and time</b><p class="mute" style="margin:4px 0 0">${D.pts.length} of ${plur(D.tot,'artist')} placed. The floor is North America and Europe, cropped to where your artists are from; the year goes up.${D.out?` ${plur(D.out,'artist')} from farther away ${D.out==1?'is':'are'} left out.`:''} Bigger dots, more records.</p>`+
      (D.pts.length<D.tot*.6?`<p class="mute" style="margin:4px 0 0">The rest need their home town: Data → Lookups, artist connections and places.</p>`:'')+
      `<p class="cbleg">${fam.map(f=>`<span><i style="background:${cbColOf(f)}"></i>${f<8?CB_FAM[f][0]:'Other'}</span>`).join('')}</p>`+
      (D.tot>D.pts.length?`<button class="btn" data-cbmiss="1">Not on the map · ${D.tot-D.pts.length} ›</button>`:'');return}
    el.innerHTML=`<b>${esc(s.name)}</b><p class="mute" style="margin:4px 0 0">${esc(s.pl)} · ${s.y0==s.y1?s.y0:`${s.y0}–${s.y1}`} · ${esc(s.gen||'no genre')} · ${plur(s.c,'record')}</p><button class="btn" data-qgo="a:${esc(s.k)}">Open in the graph</button>`}
function cbMount(){const c=$('#cbc');if(!c)return;
  cbCol={fam:CB_FAM.map(f=>cbTone(f[2])),ink:cssVar('--ink'),mute:cssVar('--mute'),line:cssVar('--line'),line2:cssVar('--line2'),hl:cssVar('--hl'),mono:cssVar('--mono')||'monospace'};
  cbInfo();cbKick();
  if(plcPending()&&!plcState.run&&navigator.onLine!==false)plcRun().then(()=>{cbCache=null;cbInfo();cbKick()});
  const pts=new Map();let last=null,moved=0,two=false;
  const vb=$('#cbvw'),setV=i=>{cbV.vi=i;vb.textContent=CB_VIEWS[i][0];const v=CB_VIEWS[i][1];cbV.turn=!v;if(!v){cbV.tcx=cbV.tcz=.5;cbV.tcy=.3;cbV.tz=1}if(v){cbV.ty=v[0]+Math.round((cbV.yaw-v[0])/(2*Math.PI))*2*Math.PI;cbV.tp=v[1]}else cbV.tp=.55;cbKick()};
  vb.onclick=()=>setV((cbV.vi+1)%CB_VIEWS.length);
  c.onpointerdown=e=>{try{c.setPointerCapture(e.pointerId)}catch(_){}if(!pts.size)two=false;pts.set(e.pointerId,[e.clientX,e.clientY]);if(pts.size>1)two=true;last=null;moved=0};
  c.onpointermove=e=>{if(!pts.has(e.pointerId))return;const pv=pts.get(e.pointerId);pts.set(e.pointerId,[e.clientX,e.clientY]);moved+=Math.abs(e.clientX-pv[0])+Math.abs(e.clientY-pv[1]);
    if(pts.size==1&&two)return;
    if(pts.size==1&&moved>6&&e.shiftKey){cbPan(e.clientX-pv[0],e.clientY-pv[1]);cbKick()}
    else if(pts.size==1&&moved>6){if(cbV.turn||cbV.vi){cbV.turn=false;cbV.vi=0;vb.textContent='3D'}
      cbV.ty+=(e.clientX-pv[0])*.008;cbV.tp=Math.max(-.05,Math.min(Math.PI/2-.001,cbV.tp+(e.clientY-pv[1])*.008));cbV.yaw=cbV.ty;cbV.pit=cbV.tp;cbKick()}
    else if(pts.size==2){const [a,b]=[...pts.values()],dd=Math.hypot(a[0]-b[0],a[1]-b[1]),mid=[(a[0]+b[0])/2,(a[1]+b[1])/2];
      if(last){cbV.tz=Math.max(.6,Math.min(12,cbV.tz*dd/last.d));cbV.z=cbV.tz;cbPan(mid[0]-last.m[0],mid[1]-last.m[1])}last={d:dd,m:mid};cbKick()}};
  c.onpointerup=c.onpointercancel=e=>{const tap=pts.size==1&&!two&&moved<8;pts.delete(e.pointerId);last=null;if(!tap)return;
    const r=c.getBoundingClientRect(),px=e.clientX-r.left,py=e.clientY-r.top;let best=null,bd=18;
    cbProjd.forEach(({p,q})=>{const dd=Math.hypot(q[0]-px,q[1]-py);if(dd<bd){bd=dd;best=p}});
    cbSel=best?best.k:null;if(best){cbV.tcx=best.x;cbV.tcz=best.z;cbV.tcy=best.h;if(cbV.tz<2.2)cbV.tz=2.2}cbInfo();cbKick()};
  c.onwheel=e=>{e.preventDefault();cbV.tz=Math.max(.6,Math.min(12,cbV.tz*Math.exp(-e.deltaY/300)));cbKick()};
  document.querySelectorAll('[data-cbz]').forEach(b=>b.onclick=()=>{cbV.tz=Math.max(.6,Math.min(12,cbV.tz*(+b.dataset.cbz>0?1.8:1/1.8)));cbKick()});
}

/* Explore → Lab → Map: where your artists come from, and where you saw them live, on an outline of the world kept
   inside the app (Natural Earth, simplified; world.json). Places get their coordinates from Wikidata with the place lookup,
   concert cities by name. Pinch or scroll to zoom, drag to pan; dots that are close together merge until you zoom in */
let mapLayer='from',mapView=null,mapWorld=null,mapPts=[],mapSel=null,mapCl=[],mapTapC=()=>{};
try{const m=JSON.parse(KV.getItem('vinylMap')||'{}');if(m.v&&m.l!='seen')mapView=m.v}catch(e){}
const mapSave=()=>{try{KV.setItem('vinylMap',JSON.stringify({l:mapLayer,v:mapView}))}catch(e){}};
const MW=1000;  // the world is 1000 units wide, Web Mercator
const mProj=(lat,lon)=>{const la=Math.max(-82,Math.min(84,lat))*Math.PI/180;return [(lon+180)/360*MW,(1-Math.log(Math.tan(Math.PI/4+la/2))/Math.PI)/2*MW]};
async function mapLoad(){
  if(mapWorld)return mapWorld;
  const w=await (await fetch('world.json')).json(),Q=w.q,arcs=w.a.split(';').map(a=>{const n=a.split(',').map(Number),out=[];let x=0,y=0;
    for(let i=0;i<n.length;i+=2){x+=n[i];y+=n[i+1];out.push([x/Q,y/Q])}return out});  // [longitude, latitude]
  // shapes that cross the date line (Russia's far east, Fiji) jump from +180° to −180°: carry on past 180° instead,
  // or the jump draws a line across the whole map and confuses land and sea
  const unwrap=pts=>{const o=[];let off=0,prev=null;for(const [lo,la] of pts){if(prev!==null){const d=lo+off-prev;if(d>180)off-=360;else if(d<-180)off+=360}const L=lo+off;o.push([L,la]);prev=L}return o};
  const polar=pts=>pts.every(p=>p[1]<-55);  // Antarctica stays off the map
  const pt=([lo,la])=>{const p=mProj(la,lo);return p[0].toFixed(1)+' '+p[1].toFixed(1)};
  // borders and coasts: every arc once; land: rings made of arcs (a negative number is an arc read backwards)
  const lines=arcs.filter(a=>!polar(a)).map(a=>'M'+unwrap(a).map(pt).join('L')).join('');
  const land=w.land.map(r=>{let pts=[];r.forEach((i,j)=>{let a=i<0?arcs[~i].slice().reverse():arcs[i];if(j)a=a.slice(1);pts=pts.concat(a)});
    return polar(pts)?'':'M'+unwrap(pts).map(pt).join('L')+'Z'}).join('');
  return mapWorld={lines,land};
}
// where each artist comes from: its own place, or the nearest place above it that has coordinates
function mapFrom(){const g=artGroups(),by=new Map();
  g.forEach(o=>{const q=artPlace(o.k);if(!q)return;
    const ch=plcChain(q).ch,at=ch.find(x=>plc.wd[x]&&plc.wd[x].ll);if(!at)return;
    if(!by.has(at))by.set(at,{id:'p:'+at,q:at,name:plc.wd[at].n,ll:plc.wd[at].ll,items:[]});by.get(at).items.push({k:o.k,name:o.name,c:o.rs.length})});
  return [...by.values()].map(p=>({...p,n:p.items.length}))}
// where you saw them: one dot per concert city
function mapSeen(){const by=new Map(),own=new Map();artGroups().forEach(o=>own.set(akey(o.name),o.k));
  gigs.forEach(g=>{const vk=g.v+'|'+g.c,vl=(plc.venue||{})[vk],k=vl?vk:g.c+'|'+(g.co||''),ll=vl||(plc.city||{})[k]||g.cl;if(!ll)return;
    if(!by.has(k))by.set(k,{id:'c:'+k,name:vl?g.v:g.c,ll,items:[],nights:new Map()});
    const c=by.get(k),nk=g.v+'|'+g.d;if(!c.nights.has(nk))c.nights.set(nk,{v:g.v,d:g.d,acts:[]});c.nights.get(nk).acts.push({a:g.a,k:own.get(akey(g.a))})});
  return [...by.values()].map(c=>({...c,n:c.nights.size,items:[...c.nights.values()].sort((a,b)=>a.d<b.d?1:-1)}))}
function mapHTML(){
  // only where your artists come from; pan, pinch and the +/− buttons do the rest
  return `<div class="mapw vfit" id="mapw"><svg id="msvg" role="img" aria-label="Map"><path class="mland"/><path class="mline"/><g id="mdots"></g></svg>
    <div class="mzb"><button class="fx" data-mzi="1" aria-label="Zoom in">+</button><button class="fx" data-mzi="-1" aria-label="Zoom out">−</button></div>
    <div class="ginfo vov" id="minfo"></div></div>`;
}
function mapStatus(){const miss=plcAreas().filter(a=>!(a in plc.mb)).length+Object.entries(plc.wd).filter(([q,o])=>!('ll' in o)&&o.n!==q).length,
    cities=gigCities().filter(k=>!(k in (plc.city||{}))).length,need=mapLayer=='from'?miss:cities;
  if(!Object.keys(arts).length)return '<p class="mute">The map fills in as <b>Data → Lookups → Artist connections</b> finds where your artists come from.</p>';
  return need?(plcState.run?`<p class="mute">Placing ${need} ${mapLayer=='from'?'places':'concert cities'} on the map… This takes a minute or so; the dots appear by themselves.</p>`
    :`<p class="mute">${need} ${mapLayer=='from'?'places':'concert cities'} not on the map yet.</p><button class="btn" id="mplc">Place them now</button>`):''}
const BOX={world:[[-60,-170],[75,180]],eu:[[35,-11],[64,32]],na:[[24,-128],[52,-65]]};
function mapFit(bb){const w=$('#mapw');if(!w)return;const [a,b]=[mProj(bb[1][0],bb[0][1]),mProj(bb[0][0],bb[1][1])],vw=Math.max(.4,b[0]-a[0]),vh=Math.max(.4,b[1]-a[1]),ar=w.clientHeight/w.clientWidth;
  const W=Math.max(vw,vh/ar)*1.1;mapView={cx:(a[0]+b[0])/2,cy:(a[1]+b[1])/2,w:W};mapApply()}
// all dots, with room around them for the dots themselves and their names
function mapFitDots(){if(!mapPts.length)return mapFit(BOX.world);const la=mapPts.map(p=>p.ll[0]),lo=mapPts.map(p=>p.ll[1]);
  const pa=Math.max(.6,(Math.max(...la)-Math.min(...la))*.12),po=Math.max(1,(Math.max(...lo)-Math.min(...lo))*.18);
  mapFit([[Math.min(...la)-pa,Math.min(...lo)-po*.5],[Math.max(...la)+pa,Math.max(...lo)+po*1.5]])}
function mapApply(){const sv=$('#msvg'),w=$('#mapw');if(!sv||!w||!mapView)return;const ar=w.clientHeight/w.clientWidth;
  mapView.w=Math.max(.3,Math.min(MW*1.6,mapView.w));const h=mapView.w*ar;sv.setAttribute('viewBox',`${mapView.cx-mapView.w/2} ${mapView.cy-h/2} ${mapView.w} ${h}`);mapDots();mapSave()}
// dots: merged when they'd overlap on screen, sized by how many artists (or nights)
function mapDots(){const g=$('#mdots'),w=$('#mapw');if(!g||!w||!mapView)return;const u=mapView.w/w.clientWidth,cl=[];
  mapPts.map(p=>({p,xy:p.xy||(p.xy=mProj(p.ll[0],p.ll[1]))})).sort((a,b)=>b.p.n-a.p.n).forEach(({p,xy})=>{
    const c=cl.find(c=>Math.hypot(c.x-xy[0],c.y-xy[1])/u<20);if(c){c.ps.push(p);c.n+=p.n}else cl.push({x:xy[0],y:xy[1],ps:[p],n:p.n})});
  // sizes on a gentle log scale against the biggest dot: one artist about 5 px across the radius, the biggest about 15
  const col=mapLayer=='from'?'var(--hl)':'var(--p)',mx=Math.log(1+Math.max(1,...cl.map(c=>c.n)));
  // names don't overlap each other or other dots: the busiest places get theirs first, the rest show as you zoom in
  cl.sort((a,b)=>b.n-a.n);
  const rad=c=>(3.5+11*Math.log(1+c.n)/Math.max(mx,Math.log(8)))*u,boxes=cl.map(c=>{const r=rad(c);return [c.x-r,c.y-r,c.x+r,c.y+r,c]});
  g.innerHTML=cl.map((c,i)=>{const r=(3.5+11*Math.log(1+c.n)/Math.max(mx,Math.log(8)))*u,sel=mapSel&&c.ps.some(p=>p.id==mapSel),big=c.ps[0];
    const lbl=c.ps.length>1?`${big.name} +${c.ps.length-1}`:big.name;
    let show=c.ps.length>1||c.n>=2||mapView.w<MW/6||sel;
    // the name goes right of the dot, or left when the right is taken
    let left=false;
    if(show){const w=lbl.length*6.6*u,x0=mapView.cx-mapView.w/2+4*u,x1=mapView.cx+mapView.w/2-4*u,
        free=b=>b[0]>=x0&&b[2]<=x1&&!boxes.some(o=>o[4]!==c&&b[0]<o[2]&&b[2]>o[0]&&b[1]<o[3]&&b[3]>o[1]);  // on screen, and clear of the rest
      const R=[c.x+r+3*u,c.y-6*u,c.x+r+3*u+w,c.y+6*u],Lb=[c.x-r-3*u-w,c.y-6*u,c.x-r-3*u,c.y+6*u];
      if(sel||free(R))boxes.push(R);else if(free(Lb)){boxes.push(Lb);left=true}else show=false}
    return `<g class="mdot" data-mc="${i}"><circle cx="${c.x}" cy="${c.y}" r="${r+3*u}" fill="${col}" opacity=".14"/><circle cx="${c.x}" cy="${c.y}" r="${r}" fill="${col}" stroke="var(--bg)" stroke-width="${u}"${sel?` stroke="var(--ink)" stroke-width="${2*u}"`:''}/>`+
      (show?`<text x="${left?c.x-r-3*u:c.x+r+3*u}" y="${c.y+3.5*u}" font-size="${10.5*u}" fill="var(--ink)"${left?' text-anchor="end"':''}>${esc(lbl)}</text>`:'')+`</g>`}).join('');
  mapCl=cl.map(c=>({...c,r:(3.5+11*Math.log(1+c.n)/Math.max(mx,Math.log(8)))*u}));
  mapTapC=c=>{if(!c){if(mapSel){mapSel=null;mapInfo(null);mapDots()}return}
    if(c.ps.length>1){const la=c.ps.map(p=>p.ll[0]),lo=c.ps.map(p=>p.ll[1]),pd=Math.max(.05,(Math.max(...la)-Math.min(...la))*.3);mapFit([[Math.min(...la)-pd,Math.min(...lo)-pd],[Math.max(...la)+pd,Math.max(...lo)+pd]])}
    else{mapSel=c.ps[0].id;mapInfo(c.ps[0]);mapDots()}}}
// below the map: what it shows, and anything still to be placed; the tapped dot gets the card over the map
function mapInfo(p){const el=$('#minfo');if(!el)return;mapCard(p);
  {el.innerHTML=`<b>${mapLayer=='from'?'Where your artists come from':'Where you saw them'}</b><p class="mute" style="margin:4px 0 0">${mapPts.length?`${mapPts.length} ${mapLayer=='from'?'places':'cities'} · ${mapPts.reduce((t,x)=>t+x.n,0)} ${mapLayer=='from'?'artists':'concert nights'}. Tap a dot; dots close together merge until you zoom in.`:'Nothing on the map yet.'}</p>${mapStatus()}`;
    if($('#mplc'))$('#mplc').onclick=async()=>{$('#mplc').textContent='Placing…';await plcRun();if(grMode=='map'&&view=='ex')render()}}}
// the card for a tapped dot, over the bottom of the map so the dot stays in view
function mapCard(p){const w=$('#mapw');if(!w)return;let el=$('#mcard');if(!p){if(el)el.remove();return}
  if(!el){el=document.createElement('div');el.id='mcard';el.className='mcard';w.appendChild(el)}
  const x='<button class="fx mcx" data-mclose="1" aria-label="Close">✕</button>';
  if(mapLayer=='from'){const up=plcChain(p.q).ch.slice(1,4).map(q=>plc.wd[q].n),ons=plcChain(p.q).reg.map(q=>plc.wd[q].n),its=p.items.slice().sort((a,b)=>b.c-a.c);
    el.innerHTML=`${x}<b>${esc(p.name)}</b><p class="mute">${plur(p.n,'artist')} from here${up.length?' · in '+esc(up.join(', ')):''}${ons.length?' · on '+esc(ons.join(', ')):''}</p>
      <div class="mlist">${its.slice(0,30).map(a=>`<button data-qgo="a:${esc(a.k)}"><span>${esc(a.name)}</span><em>${plur(a.c,'record')}</em></button>`).join('')}${its.length>30?`<p class="mute">And ${its.length-30} more.</p>`:''}</div>
      <div class="mbtns"><button class="btn pri" data-mshow="from:${esc(p.q)}">Show records</button><button class="btn" data-qgo="${esc(p.id)}">Open in the graph</button></div>`}
  else{const own=[...new Set(p.items.flatMap(nt=>nt.acts.filter(a=>a.k).map(a=>a.k)))];
    el.innerHTML=`${x}<b>${esc(p.name)}</b><p class="mute">${plur(p.n,'concert night')} here${own.length?` · ${plur(own.length,'act')} you own records by`:''}</p>
      <div class="mlist">${p.items.slice(0,20).map(nt=>`<div class="mnight"><span>${esc(nt.v)} · ${esc(gigDate(nt.d))}</span>${nt.acts.map(a=>a.k?`<button data-qgo="a:${esc(a.k)}">${esc(a.a)}</button>`:`<i>${esc(a.a)}</i>`).join(', ')}</div>`).join('')}</div>
      ${own.length?`<div class="mbtns"><button class="btn pri" data-mshow="art:${esc(own.join('|'))}">Show records</button></div>`:''}`}
  el.scrollTop=0}
async function mapMount(){
  mapPts=mapLayer=='from'?mapFrom():mapSeen();mapInfo(mapSel&&mapPts.find(p=>p.id==mapSel)||null);
  // places looked up before the map have no coordinates yet: fetch them now, and redraw when they arrive
  if(plcPending()&&!plcState.run&&navigator.onLine!==false){plcRun().then(()=>{if(view=='ex'&&exTab=='graph'&&grMode=='map'){mapPts=mapLayer=='from'?mapFrom():mapSeen();mapInfo(null);mapDots()}});mapInfo(null)}
  const wd=await mapLoad().catch(()=>null),sv=$('#msvg');if(!sv)return;
  if(!wd){$('#mapw').insertAdjacentHTML('beforeend','<p class="mute mfail">The map outline could not be loaded. It needs to be online once.</p>')}
  else{sv.querySelector('.mland').setAttribute('d',wd.land);sv.querySelector('.mline').setAttribute('d',wd.lines)}
  if(!mapView)mapFitDots();else mapApply();
  // drag to pan, two fingers or the wheel to zoom
  const pts=new Map();let last=null;
  const toU=(cx,cy)=>{const r=sv.getBoundingClientRect(),u=mapView.w/r.width,h=mapView.w*r.height/r.width;return [mapView.cx-mapView.w/2+(cx-r.left)*u,mapView.cy-h/2+(cy-r.top)*u]};
  const zoomAt=(f,cx,cy)=>{const [ux,uy]=toU(cx,cy),nw=Math.max(.3,Math.min(MW*1.6,mapView.w/f)),k=nw/mapView.w;mapView.cx=ux-(ux-mapView.cx)*k;mapView.cy=uy-(uy-mapView.cy)*k;mapView.w=nw;mapApply()};
  let moved=0;
  sv.onpointerdown=e=>{try{sv.setPointerCapture(e.pointerId)}catch(_){}pts.set(e.pointerId,[e.clientX,e.clientY]);last=null;if(pts.size==1)moved=0};
  sv.onpointermove=e=>{if(!pts.has(e.pointerId))return;const prev=pts.get(e.pointerId);pts.set(e.pointerId,[e.clientX,e.clientY]);moved+=Math.abs(e.clientX-prev[0])+Math.abs(e.clientY-prev[1]);
    if(pts.size==1){const r=sv.getBoundingClientRect(),u=mapView.w/r.width;mapView.cx-=(e.clientX-prev[0])*u;mapView.cy-=(e.clientY-prev[1])*u;mapApply()}
    else if(pts.size==2){const [a,b]=[...pts.values()],d=Math.hypot(a[0]-b[0],a[1]-b[1]);if(last)zoomAt(d/last,(a[0]+b[0])/2,(a[1]+b[1])/2);last=d}};
  // a tap (no drag): the dot under the finger, with a little room around it; nothing there closes the panel
  sv.onpointerup=e=>{const tap=pts.size==1&&moved<10;pts.delete(e.pointerId);last=null;if(!tap)return;
    const [ux,uy]=toU(e.clientX,e.clientY),u=mapView.w/sv.getBoundingClientRect().width;let best=null,bd=Infinity;
    mapCl.forEach(c=>{const dd=Math.hypot(c.x-ux,c.y-uy);if(dd<c.r+12*u&&dd<bd){bd=dd;best=c}});mapTapC(best)};
  sv.onpointercancel=e=>{pts.delete(e.pointerId);last=null};
  sv.onwheel=e=>{e.preventDefault();zoomAt(Math.exp(-e.deltaY/300),e.clientX,e.clientY)};
  sv.ondblclick=e=>zoomAt(2,e.clientX,e.clientY);
  document.querySelectorAll('[data-mz]').forEach(b=>b.onclick=()=>{const k=b.dataset.mz;k=='fit'?mapFitDots():mapFit(BOX[k])});
  document.querySelectorAll('[data-mzi]').forEach(b=>b.onclick=()=>{const r=sv.getBoundingClientRect();zoomAt(+b.dataset.mzi>0?1.8:1/1.8,r.left+r.width/2,r.top+r.height/2)});
}
// from a quiz answer or group straight to the graph
function grOpen(id){if(!grData().n.has(id))return;
  if(grTrail[grTrail.length-1]!=id)grTrail=[...grTrail.filter(x=>x!=id),id].slice(-5);
  grCenter=id;grPage=0;grSave();grMode='graph';try{KV.setItem('vinylGraphMode','graph')}catch(e){}render();window.scrollTo(0,0)}
let dPage=0;  // Data → App: 0 Sync, 1 Phone storage, 2 App
let dTab='col';try{dTab=KV.getItem('vinylDataTab')||'col'}catch(e){}
const lkOpen=new Set();let lkAll=false;
// the token field: shown until a token is saved, then only a line and Remove; the token itself is never shown again
function dgTokHTML(){return dgTok()?`<div class="dtok"><p class="mute">Your Discogs token is saved on this phone.</p><button class="chip" id="dtokx">Remove token</button></div>`:
  `<div class="dtok"><label for="dtok">Discogs token</label><p class="mute" style="margin:0 0 8px">Discogs now asks apps to sign in. Make a personal access token on <a href="https://www.discogs.com/settings/developers" target="_blank" rel="noopener">Discogs → Settings → Developers</a> and paste it here. It stays on this phone: it isn't in backups and is only ever sent to Discogs.</p>
  <div class="frow"><input type="password" id="dtok" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste your token"><button class="chip" id="dtoks">Save</button></div><p class="mute" id="dtokmsg"></p></div>`}
async function dgTokSave(){const i=$('#dtok'),m=$('#dtokmsg'),t=(i&&i.value||'').trim();if(!t){m.textContent='Paste your token first.';return}
  m.textContent='Checking with Discogs…';
  // Discogs leaves the cross-site headers off a refusal, so a wrong token shows up here as a failed request
  let r;try{r=await fetch('https://api.discogs.com/oauth/identity',{headers:{Authorization:'Discogs token='+t}})}catch(e){m.textContent=navigator.onLine===false?"Couldn't reach Discogs. Try again when you're online.":"Discogs didn't accept this token. Check that you copied all of it.";return}
  if(!r.ok){m.textContent="Discogs didn't accept this token. Check that you copied all of it.";return}
  try{KV.setItem('vinylDgToken',t)}catch(e){}lkOpen.add('dg');dataView('Discogs token saved. Details from Discogs can look up again.')}
function lkStats(){
  const rids=new Set(),albums=new Set(),done={dg:0,oy:0,sm:new Set()},oyHas=new Set(),bp12=new Set(),bpDone=new Set();
  recs.forEach(r=>{const rid=ridOf(r),num=/^\d+$/.test(rid);if(num)rids.add(rid);if(oyOK(r.oy))oyHas.add(rid);
    if(is12(r)&&num){bp12.add(rid);if(r.bpmD)bpDone.add(rid)}
    if(!isVarious(artKey(artName(r.artist)))){const k=smKey(r);albums.add(k);if(r.smd)done.sm.add(k)}});
  const dgDone=new Set(recs.filter(r=>r.dd&&r.crd&&r.tld).map(ridOf)).size,allR=new Set(recs.map(ridOf));
  const oyDone=[...allR].filter(rid=>oyHas.has(rid)||(oyNone[rid]&&Date.now()-oyNone[rid]<30*864e5)).length;
  const g=artGroups();let ad=0;g.forEach((o,k)=>{const a=arts[k];if(a&&(a.m?a.e:Date.now()-(a.n||0)<=60*864e5))ad++});
  const pa=plcAreas(),pd=pa.filter(x=>x in plc.mb).length;
  return [
    {id:'dg',name:'Details from Discogs',done:dgDone,total:rids.size,unit:'releases',sec:dgTok()?1.1:2.5,st:dgState,run:dgRun,prog:'dgprog',btn:'dgb',label:'Fetch details from Discogs',text:dgText,dep:dgTok()?'':'Needs your Discogs token',extra:dgTokHTML(),
      what:'The exact speed, genres, styles and country of each release, its tracklist with track lengths, and who produced, remixed or featured on it.',
      more:`Your Discogs export leaves out the speed. It's filled in where the format makes it clear (LP 33⅓, 7" 45, shellac 78); this looks up the rest, records with an unclear speed first. Records without a genre get the first Discogs genre. Tracklists come from MusicBrainz where it has the release, and from Discogs otherwise. With your token about 50 releases a minute; it keeps going where it left off and sends each record's Discogs number to Discogs and MusicBrainz.`},
    {id:'ar',name:'Artist connections',done:ad,total:g.size,unit:'artists',sec:8,st:artState,run:artRun,prog:'arprog',btn:'arb',label:'Fetch artist connections',text:artText,
      what:'Band members, groups, where artists come from, and the festivals and benefit concerts they played, for the graph in Lab.',
      more:`Looked up on MusicBrainz, most-collected artists first, at roughly an artist every five to ten seconds; it keeps going where it left off. An artist is found through one of your releases when it's linked to Discogs, otherwise by name (ignoring hyphens, apostrophes, a leading "The" and other spellings MusicBrainz knows) or by searching for one of your records. A joint credit such as "Eminem Featuring Dr. Dre" or a conductor with an orchestra takes its first artist's home town. Artists not found before version 109 get one more try. This sends Discogs numbers, artist names and album titles to MusicBrainz.`},
    {id:'pl',name:'Places and events',done:pd,total:pa.length,unit:'places',sec:.5,st:null,prog:'plprog',btn:'plb',label:'Connect places and events',text:plcText,dep:'Runs by itself after artist connections',
      what:'Which region, state and country each place is in (Amityville is on Long Island, in New York), and what artists took part in, such as Live Aid.',
      more:`From Wikidata, a minute or so at a time. It sends only place and artist ids to Wikidata.`},
    {id:'si',name:'Similar artists',done:[...g.keys()].filter(k=>arts[k]&&arts[k].sim).length,total:[...g.keys()].filter(k=>arts[k]&&arts[k].m).length,unit:'artists',sec:1.4,st:siState,run:siRun,prog:'siprog',btn:'sib',label:'Fetch similar artists',text:siText,dep:'After artist connections',
      what:'Artists people often listen to together with yours, from ListenBrainz. Ones in your collection are linked in the graph; others are suggested under an artist, to dig for next.',
      more:`From ListenBrainz's open similar-artists data, one artist a second or so. It sends MusicBrainz artist ids to ListenBrainz.`},
    {id:'sm',name:'Samples',done:done.sm.size,total:albums.size,unit:'albums',sec:7,st:smState,run:smRun,prog:'smprog',btn:'smb',label:'Fetch samples',text:smText,
      what:'Which tracks your records sample, and who sampled them, for the graph in Lab.',
      more:`Looked up on MusicBrainz one album at a time (one pressing of each), hip hop, electronic and dance first; it keeps going where it left off. MusicBrainz knows samples well for well-known hip hop and electronic records and less elsewhere. This sends Discogs numbers, artist names and titles to MusicBrainz.`},
    {id:'oy',name:'Original release year',done:oyDone,total:allR.size,unit:'releases',sec:2.2,st:oyState,run:oyRun,prog:'oyprog',btn:'oyb',label:'Fetch original years',text:oyText,
      what:'The year each album first came out, shown in bold on the cards.',
      more:`The Released year from Discogs is the year of your pressing. This looks it up on MusicBrainz at about one record every two seconds, keeps going where it left off, and sends a record's Discogs number, and sometimes its artist and title, to MusicBrainz.`},
    {id:'bp',name:'Tempo for 12" singles',done:bpDone.size,total:bp12.size,unit:'12"s',sec:8,st:bpState,run:bpmRun,prog:'bpprog',btn:'bpb',label:'Fetch tempos',text:bpText,
      what:'A suggested tempo for each track on your 12" singles and EPs.',
      more:`Measured BPM from AcousticBrainz (through MusicBrainz) and Deezer's BPM by artist and title. Expect about half of them to be found, and some to be half or double the real tempo or from another mix, so check them on the record sheet, where you can also tap along or let it listen. It takes about 8 seconds a record, keeps going where it left off, and sends each record's Discogs number to Discogs and MusicBrainz and its artist and track titles to Deezer.`},
    {id:'td',name:'Tidal links',done:[...allR].filter(tdDone).length,total:allR.size,unit:'releases',sec:3,st:tdState,run:tdRun,prog:'tdprog',btn:'tdb',label:'Fetch Tidal links',text:tdText,
      what:'Which album on Tidal each record is, for the Tidal button on the cover of the record card. Without a link, the button searches Tidal for the artist and title.',
      more:`MusicBrainz links many albums to Tidal, mostly well-known ones, so expect a third to a half to be found. About one record every three seconds; it keeps going where it left off, tries again after two months for ones not found, and sends Discogs numbers, and sometimes artist and title, to MusicBrainz.`},
  ].map(x=>({...x,left:Math.max(0,x.total-x.done)}));
}
function lkSummary(){const L2=lkStats(),tot=L2.reduce((t,x)=>t+x.total,0),dn=L2.reduce((t,x)=>t+Math.min(x.done,x.total),0),h=L2.reduce((t,x)=>t+x.left*x.sec,0)/3600;
  return `${lkAll?'Updating · ':''}${tot?Math.floor(dn/tot*100):100}% done${h>0.02?` · about ${h<1.5?Math.max(1,Math.round(h*60))+' min':Math.round(h*10)/10+' h'} left`:''}`}
// bars and counts follow the running lookup without redrawing the page
let lkT=0;function lkRefresh(){if(view!='data'||dTab!='lk'||!$('#lksum'))return;const now=Date.now();if(now-lkT<800)return;lkT=now;
  lkStats().forEach(x=>{const n=$('#lkn-'+x.id),b=$('#lkb-'+x.id),r=$('#lk-'+x.id);if(n)n.textContent=`${x.done.toLocaleString('en')} / ${x.total.toLocaleString('en')} ${x.unit}`;
    if(b)b.style.width=(x.total?Math.max(1.5,x.done/x.total*100):0)+'%';if(r)r.classList.toggle('run',!!(x.st&&x.st.run))});
  $('#lksum').textContent=lkSummary();const a=$('#lkall');if(a)a.textContent=lkAll?'Pause':'Update all'}
// Update everything: each lookup in turn, stopping when one is paused or can't reach its service
async function runAll(){
  if(lkAll){lkAll=false;lkStats().forEach(x=>{if(x.st&&x.st.run)x.run()});lkT=0;lkRefresh();return}
  lkAll=true;lkT=0;lkRefresh();
  for(const x of lkStats()){if(!lkAll)break;if(!x.st||!x.left)continue;
    await x.run();if(/Paused|Could not|busy/i.test(x.st.msg||''))break}
  lkAll=false;lkT=0;if(view=='data'&&dTab=='lk')dataView()}
function dataView(msg=''){
  setH('Data');
  let h='<!--msg-->';
  const u=!staged&&dTab=='col'&&getUndo();  // the undo box sits on Collection, with the imports
  if(u)h+=`<div class="box"><b>${u.what=='clear'?'Records cleared':u.what=='restore'?'Collection restored':'Collection imported'} on ${when(u.at)}</b>${u.note?`<p>${esc(u.note)}</p>`:''}<p>Undo puts back the ${u.n} record${u.n==1?'':'s'} you had before${u.what=='clear'?'':' the '+undoWord(u)}, with their locations, selections and notes.</p>
    <div class="chips" style="margin-bottom:0"><button class="chip on" id="und">Undo ${undoWord(u)}</button><button class="chip" id="undx">Keep it</button></div></div>`;
  if(staged){
    const c={};staged.forEach(r=>c[r.cat]=(c[r.cat]||0)+1);
    const p=planImport(),n=p.pick.length,g=p.gone,gw=g.filter(hasWork);
    const pl=s=>s==1?'':'s',cnt=(f,t)=>{const k=g.filter(f).length;return k?`${k} ${t}`:''};
    const what=[cnt(placed,'placed'),cnt(r=>r.fav,'selected'),cnt(r=>r.genre||r.comment,'with a genre or comment'),cnt(r=>r.played||r.nx,'with play history')].filter(Boolean);
    const line=r=>{const l=L(r.loc),bits=[placed(r)?[l.name,slotLabel(l,r.section),'#'+r.pos].filter(Boolean).join(' · '):'',r.fav?'●':'',r.comment?'✎ '+r.comment.replace(/\s+/g,' '):''].filter(Boolean);
      return `<li><b>${esc(r.title)}</b> · ${esc(r.artist)}${bits.length?`<span>${esc(bits.join(' · '))}</span>`:''}</li>`};
    h+=`<label>What should be imported?</label><p class="mute">Found ${staged.length} rows. Pick the formats you want to keep track of.</p>`+
      Object.keys(CATS).filter(k=>c[k]).map(k=>`<label class="ck"><input type="checkbox" data-cat="${k}" ${sel[k]?'checked':''}> ${CATS[k]} <span class="mute">(${c[k]})</span></label>`).join('')+
      `<label>Preview</label><div class="tiles">${tile(n,'After import')+tile(p.added.length,'New')+tile(g.length,'Removed')}</div>`+
      (p.pair.size?`<p class="mute">${p.pair.size} record${pl(p.pair.size)} already in the app keep their location, genre, comment, selection and play history where the file leaves those empty.</p>`:'')+
      (g.length?`<div class="box warn"><b>${g.length} record${pl(g.length)} in the app ${g.length==1?'is':'are'} not in this import and will be removed${what.length?`: ${what.join(', ')}`:''}.</b>`+
        (p.unticked.length?`<p>${p.unticked.length} of them ${p.unticked.length==1?'is':'are'} in the file, in a format you have unticked.</p>`:'')+
        (gw.length?`<p>Records you have set up that will be removed:</p><ul class="gone">${gw.slice(0,25).map(line).join('')}</ul>${gw.length>25?`<p>And ${gw.length-25} more.</p>`:''}`:'')+
        `<p>You can undo the import afterwards in this tab.</p></div>`:'')+
      `<button class="btn pri" id="go">${g.length?`Import ${n} and remove ${g.length}`:`Import ${n} records`}</button><button class="btn" id="no">Cancel</button>`;
  }else{
    const sec=t=>`<h2 class="dh">${t}</h2>`,more=t=>`<details class="more"><summary>More</summary><p>${t}</p></details>`;
    h+=`<div class="seg" role="tablist" style="margin:12px 0 4px">${[['col','Collection'],['lk','Lookups'],['app','App']].map(([k,t])=>`<button class="${dTab==k?'on':''}" data-dtab="${k}" role="tab" aria-selected="${dTab==k}">${t}</button>`).join('')}</div>`;
    if(dTab=='col'){
      const pl=recs.filter(placed).length,gn=recs.filter(r=>r.genre).length,sl=recs.filter(r=>r.fav).length;
      h+=sec('Collection')+`<div class="dkv"><span>Records</span><b>${recs.length.toLocaleString('en')}</b><span>Placed</span><b>${pl.toLocaleString('en')}</b><span>With a genre</span><b>${gn.toLocaleString('en')}</b><span>Selected</span><b>${sl}</b><span>Concerts</span><b>${gigs.length}</b></div>`+
      sec('Import')+
      `<div class="dimp"><div><b>Records (CSV)</b><span>Your Discogs export, or a backup from this app. Records you have already set up keep their location, genre, comment and selection.</span></div><button class="chip" id="imp">Choose</button></div>
      ${more(`Label, catalogue number, rating, folder, where and when you bought it, price, condition and Discogs notes are read too, and they follow the file exactly: a value you move or clear on Discogs moves or clears here at the next import. Also read are Genre, Comment, Selected, Last played, Plays and Play next from this app's own export. A record without a genre gets one from its Discogs folder when the folder names a genre. Two copies of the same release are told apart by their Date Added.`)}
      <div class="dimp"><div><b>Concerts (CSV)</b><span id="gigmsg">${gigs.length?`${gigs.length} concerts imported. ${recs.filter(r=>gigsFor(r).length).length} of your records are by artists you've seen live.`:'Concerts you marked as attended on setlist.fm. None imported yet.'}</span></div><button class="chip" id="gimp">Choose</button></div>
      ${more(`setlist.fm doesn't let web apps fetch them, so run <b>tools/setlistfm_export.py</b> on a computer (see the README) and choose the CSV it writes. Importing again replaces the list. They show as LIVE tags, on the record sheet, in Explore → Live and in the Artists graph.`)}
      <div class="dimp"><div><b>Tidal albums (CSV)</b><span id="tdmsg">${tdLinked()?`${plur(tdLinked(),'record')} ${tdLinked()==1?'has':'have'} a Tidal link.`:'Your albums from Tidal, with their links. None imported yet.'}</span></div><button class="chip" id="tdimp">Choose</button></div>
      ${more(`A CSV with a title, an artist and a Tidal album link, like the liked albums Soundiiz exports from Tidal. Each album is matched to your records by artist and title; matched records get the Tidal button on their card. Importing again adds to the links you have.`)}
      <input type="file" id="file" accept=".csv,text/csv,text/plain" hidden><input type="file" id="gfile" accept=".csv,text/csv,text/plain" hidden><input type="file" id="tdfile" accept=".csv,text/csv,text/plain" hidden>`+
      sec('Back up')+`<div class="dimp"><div><b>Full backup</b><span>Everything Crate keeps on this phone in one file: your records and everything looked up (credits, samples, artist connections, places and events, original years, tempos), concerts and settings. Restore it on a new phone or after clearing the browser. Cover images aren't included; they come back by themselves. ${bkWhen()?`Last saved ${bkWhen()}.`:'Not saved yet.'}</span></div></div>
      <button class="btn pri" id="bexp">Save full backup</button><button class="btn" id="bimp">Restore from backup</button><input type="file" id="bfile" accept=".json,application/json" hidden>
      <div class="dimp"><div><b>Spreadsheet (CSV)</b><span>Every record's location, genre, comment, selection, plays, years and tempo, for spreadsheets or to import again. It leaves out credits, samples and artist connections.</span></div></div>
      <button class="btn" id="exp">Export CSV</button>
      <p class="mute" style="margin-top:16px">Storage locations are added and edited on the Storage tab.</p>`;
    }else if(dTab=='lk'){
      const L2=lkStats(),left=L2.reduce((t,x)=>t+x.left*x.sec,0)/3600;
      // one line for the overall state, one row per lookup; what each does and its own button open on tap
      h+=sec('Lookups')+`<div class="lktop"><p class="mute" id="lksum">${lkSummary()}</p><button class="btn pri" id="lkall" title="Runs every lookup below in this order, and picks up where it stopped">${lkAll?'Pause':'Update all'}</button></div>
      <div class="lkr lkcv${lkOpen.has('cv')?' open':''}" id="lk-cv"><div class="lkhr"><button class="lkh" data-lko="cv" aria-expanded="${lkOpen.has('cv')}"><b>Album covers</b><span>as you browse</span></button><button class="tog${covOn()?'':' off'}" id="cvt" role="switch" aria-checked="${covOn()}" aria-label="Album covers"></button></div>
        <div class="lkx"><p class="mute">Looked up as records scroll into view, and saved on this phone. Covers come from MusicBrainz and the Cover Art Archive.</p><div class="chips" style="margin:6px 0 0"><button class="chip" id="cvd">Test a cover lookup</button></div><p class="mute" id="cvmsg"></p></div></div>`+
      L2.map(x=>`<div class="lkr${lkOpen.has(x.id)?' open':''}${x.st&&x.st.run?' run':''}" id="lk-${x.id}"><button class="lkh" data-lko="${x.id}" aria-expanded="${lkOpen.has(x.id)}"><b>${x.name}</b><span id="lkn-${x.id}">${x.done.toLocaleString('en')} / ${x.total.toLocaleString('en')} ${x.unit}</span></button>
        <div class="lkb"><i id="lkb-${x.id}" style="width:${x.total?Math.max(1.5,x.done/x.total*100):0}%"></i></div>
        <div class="lkx">${x.dep?`<p class="lkd">${x.dep}</p>`:''}<p class="mute">${x.what}</p>${more(x.more)}<p class="mute" id="${x.prog}">${x.text()}</p>${x.extra||''}${x.btn?`<button class="btn" id="${x.btn}">${x.st&&x.st.run?'Pause':x.label}</button>`:''}</div></div>`).join('');
    }else{
      const u=getUndo();
      h+=`<div class="qdots dpdots" role="tablist" aria-label="App pages">${['Sync','Phone storage','App'].map((t,i)=>`<button class="${i==dPage?'on':''}" data-dpg="${i}" role="tab" aria-selected="${i==dPage}" aria-label="${t}, page ${i+1} of 3"></button>`).join('')}</div>
      <div class="qpw dpw" id="dpw"><div class="qtrack" id="dtrack"><div class="dpg">`+sec('Sync and backup')+`<div id="sycard"><p class="mute">Starting…</p></div></div><div class="dpg">`+sec('Phone storage')+`<div id="stor"><p class="mute">Measuring…</p></div></div><div class="dpg">`+
      sec('App')+`<div class="dimp"><div><b>Scanlines</b><span>Faint lines over the screen, like an old monitor.</span></div><button class="tog${scanOn()?'':' off'}" id="scant" role="switch" aria-checked="${scanOn()}" aria-label="Scanlines"></button></div>
      <p class="mute">Crate · version ${APP_VERSION} · ${APP_DATE}</p><button class="btn" id="upd">Check for updates</button><p class="mute" id="updmsg" style="min-height:1.4em"></p>
      <div class="dzone"><h2 class="dh">Danger zone</h2><p class="mute">Each of these asks before it removes anything.</p>
      ${u?'<button class="btn dng" id="dzu">Drop undo copy</button>':''}<button class="btn dng" id="scc">Clear saved covers</button>${gigs.length?'<button class="btn dng" id="gclr">Remove concerts</button>':''}<button class="btn dng" id="clr">Clear all records</button></div></div></div></div>`;
    }
  }
  // messages from an import or a change show at the top of the tab
  $('#app').innerHTML=h.replace('<!--msg-->',msg?`<div class="box">${esc(msg)}</div>`:'');
  if(msg)window.scrollTo(0,0);
  if($('#stor'))fillStorage();
  if($('#sycard'))window.CrateSync?.card();
  if($('#dpw'))pager({w:$('#dpw'),tr:$('#dtrack'),n:3,get:()=>dPage,set:v=>dPage=v,dot:'dpg',fit:1});
  if(staged){
    document.querySelectorAll('[data-cat]').forEach(i=>i.onchange=()=>{sel[i.dataset.cat]=i.checked?1:0;dataView()});
    // replacing a collection: the undo box at the top carries the summary; a first import shows it below
    $('#go').onclick=()=>{const had=recs.length,m=finishImport();if(had){dataView();window.scrollTo(0,0)}else dataView(m)};
    $('#no').onclick=()=>{staged=null;dataView()};
  }else{
    const on=(id,f)=>{const e=$('#'+id);if(e)e.onclick=f};
    on('imp',()=>$('#file').click());
    if($('#file'))$('#file').onchange=async e=>{const f=e.target.files[0];if(!f)return;
      const txt=await readText(f);
      if(/^\s*\{/.test(txt)&&txt.includes('"crate"'))return restoreFull(txt);
      if(/(^|,)"?setlist id"?(,|\r?\n)/i.test(txt.split(/\r?\n/)[0]))return dataView('That is a concerts file. Choose it under Concerts (CSV) instead.');
      const r=stage(txt);
      if(!r||!r.length)return dataView('No records found. Check that the file has artist and title columns.');
      staged=r;dataView()};
    on('exp',exportCSV);on('bexp',exportFull);on('bimp',()=>$('#bfile').click());
    if($('#bfile'))$('#bfile').onchange=async e=>{const f=e.target.files[0];if(f)restoreFull(await readText(f))};
    on('gimp',()=>$('#gfile').click());on('tdimp',()=>$('#tdfile').click());
    if($('#tdfile'))$('#tdfile').onchange=async e=>{const f=e.target.files[0];if(!f)return;
      const m=tdImport(await readText(f));
      if(!m)return dataView('No Tidal albums found. The file needs title, artist and Tidal link columns.');
      dataView(`Matched ${m.hit} of ${plur(m.albums,'Tidal album')} to ${plur(m.recs,'record')}. ${plur(tdLinked(),'record')} now ${tdLinked()==1?'has':'have'} a Tidal link.`)};
    if($('#gfile'))$('#gfile').onchange=async e=>{const f=e.target.files[0];if(!f)return;
      const g=stageGigs(await readText(f));
      if(!g||!g.length)return dataView('No concerts found. Choose the CSV that tools/setlistfm_export.py writes.');
      gigs=g;saveGigs();const a=new Set(g.map(x=>akey(x.a))).size,m=recs.filter(r=>gigsFor(r).length).length;
      dataView(`Imported ${g.length} concerts by ${a} artists. ${m} of your records are by artists you've seen live.`)};
    on('gclr',async()=>{if(!await ask('Remove all imported concerts? Your records are not affected.','Remove concerts',true))return;gigs=[];saveGigs();dataView('Concerts removed.')});
    on('oyb',oyRun);on('arb',artRun);on('plb',plcRun);on('smb',smRun);on('sib',siRun);on('dgb',dgRun);on('dtoks',dgTokSave);on('dtokx',()=>{if(!confirm('Remove your Discogs token from this phone?'))return;try{KV.removeItem('vinylDgToken')}catch(e){}lkOpen.add('dg');dataView()});
    if($('#dtok'))$('#dtok').onkeydown=e=>{if(e.key=='Enter')dgTokSave()};on('bpb',bpmRun);on('tdb',tdRun);on('lkall',runAll);
    on('scant',()=>{const v=!scanOn();try{KV.setItem('vinylScan',v?'1':'0')}catch(e){}scanApply();const t=$('#scant');t.classList.toggle('off',!v);t.setAttribute('aria-checked',v)});
    on('upd',async()=>{$('#updmsg').textContent='Checking...';const m=await checkUpdate(true);if($('#updmsg'))$('#updmsg').textContent=m});
    on('cvt',()=>{try{KV.setItem('vinylCoverOff',covOn()?'1':'0')}catch(e){}dataView()});
    on('cvd',async()=>{$('#cvmsg').textContent='Testing...';const m=await covDiag();if($('#cvmsg'))$('#cvmsg').textContent=m});
    on('scc',async()=>{if(!await ask('Clear the saved album covers? They are fetched again as you browse.','Clear saved covers',true))return;clearCovers()});
    on('dzu',async()=>{if(!await ask('Drop the undo copy? You can no longer undo the last import or clear.','Drop undo copy',true))return;dropUndo();dataView('Undo copy dropped.')});
    on('clr',async()=>{const sy=window.CrateSync?.on;
      if(!recs.length||!await ask(sy?`Delete all ${recs.length} records on this device? Your other devices and Dropbox keep them, and this device fills up again from Dropbox at the next sync.`:`Delete all ${recs.length} records and their placements? You can undo this in the Data tab.`,'Clear all records',true))return;
      const clear=()=>{setUndo('clear',`Cleared ${recs.length} records.`);recs=[];save()};
      if(sy)await window.CrateSync.forgetLocal(clear);else clear();render();window.scrollTo(0,0)});
  }
  if($('#und'))$('#und').onclick=async()=>{const u=getUndo();
    if(!await ask(`Go back to the ${u.n} records you had before the ${undoWord(u)} on ${when(u.at)}? Changes you made since then are lost.`,`Undo ${undoWord(u)}`))return;
    dataView(restoreUndo());window.scrollTo(0,0)};
  if($('#undx'))$('#undx').onclick=()=>{dropUndo();dataView()};
}

/* sheets */
const genreList=()=>[...new Set([...GENRES,...recs.map(r=>r.genre).filter(Boolean)])].sort((a,b)=>a.localeCompare(b));
function setNote(r,g,c){r.genre=(g||'').trim();r.comment=(c||'').trim();prep(r)}
// record sheet: format tags under the title (the speed is already in the line above), Discogs details below the comment
const bigArtHTML=r=>thumbHTML(r).replace('class="thumb"','class="thumb big"').replace(/src="([^"]*)\/front-250"/,(m,u)=>`src="${u}/front-500" data-sm="${u}/front-250"`); // a big cover that fails falls back to the small one (data-sm), then goes
/* the tracklist on the full card, under the header: one row with the count and total length, tap to open. Vinyl is grouped by
   side and multi-disc sets by disc, each with its length when every track has one; a track's own artist shows under its
   title when it isn't the record's; 12" tempos from the tempo lookup sit in their track's row, tap one to use it.
   Hold a title for half a second to make it a favourite (r.tf: the titles' keys, so they survive a new tracklist from the
   other source); favourites get a lime line and a bold lime title, and the closed row counts them */
let tkOpen=false;try{tkOpen=KV.getItem('vinylTkOpen')=='1'}catch(e){}
const tkKey=t=>akey(t.t)||t.p||'',tkIsFav=(r,t)=>(r.tf||[]).includes(tkKey(t));
const durS=d=>{if(!d)return 0;return d.split(':').reduce((t,x)=>t*60+(+x),0)};
const durF=n=>{const h=Math.floor(n/3600),m=Math.floor(n%3600/60),x=String(n%60).padStart(2,'0');return h?`${h}:${String(m).padStart(2,'0')}:${x}`:`${m}:${x}`};
// the time bar: each side (or disc) as a bar of its tracks, each as long as the track, favourites lime; shown while closed too
function tkBars(r,gs,sum){const tl=r.tl||[],b=gs.filter(g=>sum(g.l));if(!b.length)return '';
  return `<div class="tkms">${b.map(g=>`<div class="tkm"><span>${esc(g.g.replace('Side ','').replace('Disc ','D'))}</span><span class="tkbar">${g.l.map(t=>`<i data-tki="${tl.indexOf(t)}"${tkIsFav(r,t)?' class="f"':''} style="flex-grow:${durS(t.d)}" title="${esc((t.p?t.p+' · ':'')+t.t+' · '+t.d)}"></i>`).join('')}</span></div>`).join('')}</div>`}
function tracksHTML(r){const tl=r.tl||[];
  if(!tl.length)return r.tld?'':`<label>Tracklist</label><p class="mute" style="margin:0">Not looked up yet: Data → Lookups → Details from Discogs.</p>`;
  const sum=l=>l.every(t=>t.d)?l.reduce((n,t)=>n+durS(t.d),0):0,ra=akey(artName(r.artist));
  const grp=t=>{const p=t.p||'',d=p.match(/^(?:CD)?(\d+)[-.]\d+/i),v=p.match(/^([A-Z])\d*[a-z]?$/i);return d?'Disc '+d[1]:v?'Side '+v[1].toUpperCase():''};
  const gs=[];tl.forEach(t=>{const g=grp(t),l=gs[gs.length-1];if(l&&l.g==g)l.l.push(t);else gs.push({g,l:[t]})});
  const T=(r.bpmT||[]).filter(t=>t.ab||t.dz),bpm=t=>T.find(x=>x.p&&x.p==t.p)||T.find(x=>akey(x.t)==akey(t.t));
  const src=t=>[t.ab?`${t.ab} AcousticBrainz`:'',t.dz?`${t.dz} Deezer${t.x?'':' (other mix?)'}`:''].filter(Boolean).join(' · ');
  const row=t=>{const b=bpm(t),v=b&&trackBpm(b),a=t.a&&akey(artName(t.a))!=ra?t.a:'';
    return `<div class="tkr${tkIsFav(r,t)?' tkf':''}" data-tkr="${tl.indexOf(t)}"><span>${esc(t.p||'')}</span><span data-tk="${esc(tkKey(t))}">${esc(t.t)}${a?`<em>${esc(a)}</em>`:''}</span><span>${t.d?esc(t.d):''}${v?`<button class="tkb" data-bu="${v}" title="${esc(src(b))}. Tap to use it" aria-label="Use ${v} BPM">${Math.round(v)}</button>`:''}</span></div>`};
  const tot=sum(tl),head=gs.length>1||gs[0].g,nf=tl.filter(t=>tkIsFav(r,t)).length;
  return `<label>Tracklist</label><div class="tkl${tkOpen?' open':''}" id="tkl"><button class="tkh" id="tkh" aria-expanded="${tkOpen}"><b>${plur(tl.length,'track')}${tot?' · '+durF(tot):''}${nf?` · <span class="tkn">★ ${nf}</span>`:''}</b><i aria-hidden="true">›</i></button>
    ${tkBars(r,gs,sum)}<div class="tkx">${gs.map(g=>{const n=sum(g.l);return (head&&g.g?`<div class="tkg"><span>${esc(g.g)}</span><span>${n?durF(n):''}</span></div>`:'')+g.l.map(row).join('')}).join('')}</div></div>`}
function tagRowHTML(r){const t=fmtTags(r.fmt);
  return t.length?`<div class="ftags">${t.map(x=>`<span class="tag">${esc(x)}</span>`).join('')}</div>`:''}
function detailsHTML(r){
  const rid=ridOf(r),v=rpmOf(r),bt=/^\d{4}/.test(r.bought||'')?r.bought:'';
  const rows=[
    ['Label',[uniqList(r.label),r.catno].filter(Boolean).join(' · ')],
    ['Pressing',origY(r)&&r.year&&r.year!=origY(r)?`This edition ${r.year}`:''],
    ['Country',r.cty],
    ['Speed',isVinyl(r)?(v?rpmTxt(v)+(r.rpmX?'':' (from the format)'):(r.dd?'Not listed on Discogs':'Not known yet. Data → Lookups → Details from Discogs')):''],
    ['Genres',(r.dg||[]).join(', ')],['Styles',(r.ds||[]).join(', ')],
    ['Rating',r.rating?'★'.repeat(r.rating)+'☆'.repeat(5-r.rating):''],
    ['Condition',[r.mc?'Media '+cond(r.mc):'',r.sc?'Sleeve '+cond(r.sc):''].filter(Boolean).join(' · ')],
    ['Bought',[r.shop,bt,r.price!==''&&r.price!=null?`${+r.price} ${r.cur||''}`.trim():''].filter(Boolean).join(' · ')],
    ['Folder',r.folder&&!/^uncategori[sz]ed$/i.test(r.folder)?r.folder:''],
    ['Discogs notes',r.dnote]].filter(x=>x[1]);
  const link=/^\d+$/.test(rid)?`<a class="dlink" href="https://www.discogs.com/release/${rid}" target="_blank" rel="noopener">Open on Discogs ↗</a>`:'';
  return rows.length||link?`<label>From Discogs</label><div class="dl">${rows.map(([k,x])=>`<div><span>${k}</span>${esc(x)}</div>`).join('')}</div>${link}`:'';
}
/* listen: the tempo of what's playing, from the microphone. Nothing is recorded or kept.
   Onsets: energy jumps in three bands (kick, snare, hats), measured on exact 256-sample hops.
   Tempo: the onsets are folded onto each candidate beat length (weighted towards 120 BPM) to pick the beat, then
   autocorrelation over many beats refines it to a fraction of a hop. The 12-band visualizer reads an analyser on each screen frame. */
const LB=12,LS={on:false};
async function listenStart(cb,srcFn){
  if(LS.on)return;
  const AC=window.AudioContext||window.webkitAudioContext;
  if(!AC)throw new Error('This browser can\'t analyse sound.');
  let stream=null;
  if(!srcFn){
    if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia)throw new Error(window.isSecureContext?'This browser has no microphone access.':'The microphone only works when the app is opened over https.');
    stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
  }
  const ac=new AC();try{await ac.resume()}catch(e){}
  const src=srcFn?srcFn(ac):ac.createMediaStreamSource(stream);
  const an=ac.createAnalyser();an.fftSize=2048;an.smoothingTimeConstant=.55;an.minDecibels=-85;an.maxDecibels=-20;src.connect(an);
  const flt=(type,f,q)=>{const b=ac.createBiquadFilter();b.type=type;b.frequency.value=f;if(q)b.Q.value=q;src.connect(b);return b};
  const mg=ac.createChannelMerger(3);
  flt('lowpass',150).connect(mg,0,0);flt('bandpass',1500,.8).connect(mg,0,1);flt('highpass',6000).connect(mg,0,2);
  const sp=ac.createScriptProcessor(256,3,1),mute=ac.createGain();mute.gain.value=0;
  mg.connect(sp);sp.connect(mute);mute.connect(ac.destination);
  const prev=[0,0,0],W=[1,.8,.5];
  Object.assign(LS,{on:true,stream,ac,an,sp,env:[[],[],[]],lvl:0,fps:ac.sampleRate/256,t0:performance.now(),est:[],cb,bins:new Uint8Array(an.frequencyBinCount)});
  const ny=ac.sampleRate/2,N=an.frequencyBinCount;
  LS.edges=Array.from({length:LB+1},(_,i)=>Math.min(N-1,Math.max(1,Math.round(35*Math.pow(16000/35,i/LB)/ny*N))));
  sp.onaudioprocess=e=>{
    const ib=e.inputBuffer;
    for(let c=0;c<3;c++){const x=ib.getChannelData(Math.min(c,ib.numberOfChannels-1));let E=0;for(let i=0;i<x.length;i++)E+=x[i]*x[i];
      const lg=Math.log(1e-9+E/x.length);if(c==0)LS.lvl=Math.max(LS.lvl*.995,E/x.length);
      LS.env[c].push(Math.max(0,lg-prev[c])*W[c]);prev[c]=lg}
  };
  LS.tick=setInterval(lsTick,1000);
  const frame=()=>{if(!LS.on)return;lsDraw();LS.raf=requestAnimationFrame(frame)};frame();
}
function lsTempo(envs,fps){
  const n=Math.min(...envs.map(e=>e.length));if(n<fps*4)return null;
  // keep only rises above the local average (about 0.4 s), band by band
  const w=Math.round(fps*.2),os=envs.map(env=>{const cs=new Float64Array(n+1),o=new Float32Array(n);
    for(let i=0;i<n;i++)cs[i+1]=cs[i]+env[i];
    for(let i=0;i<n;i++){const a=Math.max(0,i-w),b=Math.min(n,i+w+1);o[i]=Math.max(0,env[i]-(cs[b]-cs[a])/(b-a))}
    return o});
  // 1. pick the beat: fold the onsets onto each candidate beat length and see how much lands on the beat and the
  //    half-beat. A wrong guess like 2/3 or 3/2 of the tempo smears out; half and double are left to the 120 BPM weighting.
  const o=new Float32Array(n);let tot=0;
  os.forEach(b=>{let t=0;for(let i=0;i<n;i++)t+=b[i];if(!t)return;for(let i=0;i<n;i++)o[i]+=b[i]/t});
  for(let i=0;i<n;i++)tot+=o[i];if(!tot)return null;
  const B=32,h=new Float64Array(B),g=q=>h[(q+B)%B]+h[(q+B+1)%B]+h[(q+B-1)%B];
  let best=0,bL=0,bF=0;
  for(let L=fps*60/200;L<=fps*60/55;L+=.25){
    h.fill(0);for(let i=0;i<n;i++)h[Math.floor((i%L)/L*B)]+=o[i];
    let m=0;for(let p=0;p<B;p++){const v=g(p)+g(p+B/2);if(v>m)m=v}
    const v=m/tot*Math.exp(-.5*Math.pow(Math.log2(60*fps/L/120)/.9,2));if(v>best){best=v;bL=L;bF=m/tot}}
  if(!bL)return null;
  // 2. fine tune: autocorrelation over as many beats as the window holds; errors add up over many beats, so this pins it down
  const maxL=Math.min(n-1,Math.ceil(bL*12)),lo=Math.floor(bL-2),ac=new Float32Array(maxL+2);
  const at=x=>{const i=Math.floor(x),f=x-i;if(i<lo||i+1>maxL)return 0;
    for(const j of [i,i+1])if(ac[j]===0){let t=0;for(const b of os)for(let k=j;k<n;k++)t+=b[k]*b[k-j];ac[j]=t/(n-j)||1e-12}
    return ac[i]*(1-f)+ac[i+1]*f};
  const fine=L=>{let t=0;for(let k=1;k*L<=maxL;k++)t+=at(k*L);return t};
  let fL=bL,fv=fine(bL);for(let x=bL-1;x<=bL+1;x+=.01){const v=fine(x);if(v>fv){fv=v;fL=x}}
  // confidence: share of the onsets on the beat grid, against the 6 of 32 slots an even spread would put there
  return {bpm:60*fps/fL,conf:bF/(6/B)};
}
function lsTick(){
  if(!LS.on)return;
  const s=(performance.now()-LS.t0)/1000,e=lsTempo(LS.env,LS.fps),quiet=LS.lvl<1e-7;
  if(e&&!quiet)LS.est.push(e);
  const last=LS.est.slice(-4),steady=s>=8&&last.length==4&&last.every(x=>x.conf>1.6&&Math.abs(x.bpm/last[3].bpm-1)<.005);
  if(steady||s>=20)return listenFinish();
  LS.cb({s,e:quiet?null:e,quiet});
}
function listenFinish(){if(!LS.on)return;const cb=LS.cb,e=LS.est[LS.est.length-1]||null;listenStop();cb&&cb({done:true,e})}
function listenStop(){
  if(!LS.on)return;LS.on=false;clearInterval(LS.tick);cancelAnimationFrame(LS.raf);
  try{LS.sp.onaudioprocess=null;LS.sp.disconnect()}catch(e){}
  if(LS.stream)LS.stream.getTracks().forEach(t=>t.stop());
  try{LS.ac.close()}catch(e){}
  document.querySelectorAll('#lviz i').forEach(i=>i.style.transform='');
}
function lsDraw(){
  const bars=document.querySelectorAll('#lviz i');if(!bars.length)return;
  const d=LS.bins;LS.an.getByteFrequencyData(d);
  for(let b=0;b<LB;b++){const a=LS.edges[b],z=Math.max(a+1,LS.edges[b+1]);let m=0;for(let i=a;i<z;i++)m=Math.max(m,d[i]);
    bars[b].style.transform=`scaleY(${Math.max(.03,m/255).toFixed(3)})`}
}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState=='hidden')listenStop()});
function tempoHTML(r){
  const b=bpmOf(r),T=(r.bpmT||[]).filter(t=>t.ab||t.dz);
  const src=t=>[t.ab?`${t.ab} AcousticBrainz`:'',t.dz?`${t.dz} Deezer${t.x?'':' (other mix?)'}`:''].filter(Boolean).join(' · ');
  return `<label>Tempo</label><div class="tempo"><div class="tv"><b id="bpmv">${b?Math.round(b.v*10)/10:'—'}</b><span id="bpms">${b?(b.sure?'BPM · confirmed':'BPM · suggested, may be half or double'):r.bpmD?'Not found online. Tap along to measure it':'Tap along on the beat to measure it'}</span></div><button class="tap" id="tap" aria-label="Tap along on the beat">TAP</button></div>
  <button class="btn lsn${LS.on?' on':''}" id="lsn">${LS.on?'■ Stop listening':'● Listen'}</button>
  <div class="lviz${LS.on?' on':''}" id="lviz" aria-hidden="true">${'<i></i>'.repeat(LB)}</div>
  ${b?`<div class="qact" style="margin:10px 0 0"><button class="chip" id="bh">×½</button><button class="chip" id="bd">×2</button>${b.sure?'<button class="chip" id="bclr">Clear</button>':'<button class="chip on" id="bok">Confirm</button>'}</div>`:''}
  ${T.length&&!(r.tl&&r.tl.length)?`<div class="dl tks">${T.map(t=>`<div><span>${esc(t.p||'·')}</span><p class="gv">${esc(t.t)}<em>${esc(src(t))}</em><button class="chip sm" data-bu="${trackBpm(t)}">Use ${trackBpm(t)}</button></p></div>`).join('')}</div>`:''}${T.length&&r.tl&&r.tl.length?'<p class="mute" style="margin:8px 0 0">Each track\'s tempo is in the tracklist; tap one to use it.</p>':''}`;
}
/* sharing a record: plain text that works in any app, plus an optional picture card with the cover.
   Where the record is stored is never shared. The choices are remembered on this phone */
let shareOpt={cov:1,disc:1,gb:1,cm:0,pl:0};try{Object.assign(shareOpt,JSON.parse(KV.getItem('vinylShare')||'{}'))}catch(e){}
function shareText(r){
  const o=shareOpt,f=(r.fmt||'').split(',')[0].trim(),oy=origY(r),b=bpmOf(r);
  const yr=r.year&&oy&&oy!=String(r.year)?`${r.year} (first released ${oy})`:(r.year||oy||'');
  const lines=[`${r.title} — ${r.artist}`,[f,yr,o.disc?[r.label,r.catno].filter(Boolean).join(' '):''].filter(Boolean).join(' · ')];
  if(o.gb){const g=[r.genre,b?bpmTxt(b):''].filter(Boolean).join(' · ');if(g)lines.push(g)}
  if(o.cm&&r.comment)lines.push(r.comment.trim());
  if(o.pl&&nPlays(r))lines.push(`Played ${nPlays(r)} time${nPlays(r)==1?'':'s'}, last on ${r.played}`);
  lines.push('https://www.discogs.com/release/'+ridOf(r));
  return lines.filter(Boolean).join('\n');
}
// the picture card: 1080 × 1350, Crate's colours, the cover when one is saved
async function shareImage(r){
  const W=1080,H=1350,c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d');
  const MONO='"SF Mono",ui-monospace,Menlo,Consolas,monospace';
  x.fillStyle='#050505';x.fillRect(0,0,W,H);x.strokeStyle='#c6ff00';x.lineWidth=8;x.strokeRect(4,4,W-8,H-8);
  const A=80,S=W-2*A;let img=null;const cv=cov[ridOf(r)];
  if(cv&&cv.u&&covOn())for(const u of [cv.u.replace(/\/front-250$/,'/front-500'),cv.u]){
    try{const res=await fetch(u,{mode:'cors'});if(res.ok){img=await createImageBitmap(await res.blob());break}}catch(e){}}
  if(img){const k=Math.max(S/img.width,S/img.height),w=img.width*k,h=img.height*k;
    x.save();x.beginPath();x.rect(A,A,S,S);x.clip();x.drawImage(img,A+(S-w)/2,A+(S-h)/2,w,h);x.restore()}
  else{x.fillStyle='#151515';x.fillRect(A,A,S,S);const m=A+S/2;
    x.fillStyle='#0e0e0e';x.strokeStyle='#3f3f3f';x.lineWidth=3;x.beginPath();x.arc(m,m,S*.4,0,7);x.fill();x.stroke();
    x.fillStyle='#c6ff00';x.beginPath();x.arc(m,m,S*.14,0,7);x.fill();x.fillStyle='#050505';x.beginPath();x.arc(m,m,S*.015,0,7);x.fill()}
  const fit=(t,max)=>{if(x.measureText(t).width<=max)return t;while(t.length&&x.measureText(t+'…').width>max)t=t.slice(0,-1);return t+'…'};
  let y=A+S+80;x.textBaseline='alphabetic';
  x.fillStyle='#ececec';x.font=`700 54px ${MONO}`;x.fillText(fit(r.title,S),A,y);
  y+=58;x.fillStyle='#b5b5b5';x.font=`500 40px ${MONO}`;x.fillText(fit(r.artist,S),A,y);
  const f=(r.fmt||'').split(',')[0].trim(),meta=[origY(r)||r.year,f,shareOpt.disc?r.label:''].filter(Boolean).join(' · ');
  y+=52;x.fillStyle='#7d7d7d';x.font=`500 32px ${MONO}`;x.fillText(fit(meta,S),A,y);
  const b=bpmOf(r),tags=shareOpt.gb?[r.genre,b?bpmTxt(b):''].filter(Boolean):[];
  y+=40;let tx=A;x.font=`500 28px ${MONO}`;
  for(const t of tags){const w=x.measureText(t).width+32;x.strokeStyle='#3b3b3b';x.lineWidth=2;x.strokeRect(tx,y,w,48);x.fillStyle='#b5b5b5';x.fillText(t,tx+16,y+34);tx+=w+14}
  x.fillStyle='#c6ff00';x.font=`700 30px ${MONO}`;const brand='CRATE';x.fillText(brand,W-A-x.measureText(brand).width,H-56);
  return new Promise(res=>c.toBlob(res,'image/png'));
}
function shareSheet(id){
  const r=recs.find(x=>x.id==id);if(!r)return;
  sheetDraw=null;const body=$('#sheetbody');let blob=null,url='',gen=0;
  const ck=(k,t)=>`<label class="ck"><input type="checkbox" data-so="${k}" ${shareOpt[k]?'checked':''}> ${t}</label>`;
  const pic=async()=>{const n=++gen;if(url){URL.revokeObjectURL(url);url=''}blob=null;const im=$('#shimg');if(im)im.hidden=true;
    if(!shareOpt.cov)return;const b=await shareImage(r);if(n!=gen||!b)return;blob=b;url=URL.createObjectURL(b);
    const e=$('#shimg');if(e){e.src=url;e.hidden=false}};
  const done=()=>{if(url)URL.revokeObjectURL(url)};
  body.innerHTML=`<b class="sht">Share ${esc(r.title)}</b>
    <p class="mute" style="margin:4px 0 6px">Always: title, artist, year, format and the Discogs link. Where it's stored is never shared.</p>
    ${ck('cov','Picture card with the album cover')}${ck('disc','Label, catalogue number and original year')}${ck('gb','Genre and tempo')}${ck('cm','My comment')}${ck('pl','Plays and last played')}
    <img class="shimg" id="shimg" alt="Picture card preview" hidden>
    <div class="shtx" id="shtx"></div>
    <button class="btn pri" id="sgo">Share…</button>
    <button class="btn" id="scp">Copy text</button>
    <button class="btn" id="sbk">Back</button>`;
  const txt=()=>{$('#shtx').textContent=shareText(r)};txt();pic();
  body.querySelectorAll('[data-so]').forEach(i=>i.onchange=()=>{shareOpt[i.dataset.so]=i.checked?1:0;
    try{KV.setItem('vinylShare',JSON.stringify(shareOpt))}catch(e){}txt();if(i.dataset.so!='cm'&&i.dataset.so!='pl')pic()});
  const copy=async()=>{try{await navigator.clipboard.writeText(shareText(r));toast('Copied.')}catch(e){toast("Couldn't copy the text.",true)}};
  $('#scp').onclick=copy;
  $('#sbk').onclick=()=>{done();openRecSheet(id)};
  $('#sgo').onclick=async()=>{
    const text=shareText(r),title=`${r.title} — ${r.artist}`;
    if(!navigator.share){copy();return}
    try{
      if(shareOpt.cov&&!blob)await pic();
      const file=blob&&new File([blob],(r.artist+' - '+r.title).replace(/[^\w\- ]+/g,'').trim().slice(0,60)+'.png',{type:'image/png'});
      if(file&&navigator.canShare&&navigator.canShare({files:[file]}))await navigator.share({files:[file],title,text});
      else await navigator.share({title,text});
    }catch(e){if(e&&e.name!='AbortError')copy()}
  };
  showSheet();
}
// the big album art on the record sheet, with the share button in its top-right corner
const shareArtHTML=r=>bigArtHTML(r).replace(/<\/span>$/,`<button class="shb" data-share="${esc(r.id)}" aria-label="Share this record"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="5.5" r="2.6"/><circle cx="18" cy="18.5" r="2.6"/><path d="M8.3 10.8l7.4-4M8.3 13.2l7.4 4"/></svg></button>${td.f[ridOf(r)]?`<a class="shb tdl" href="${tidalURL(r)}" target="_blank" rel="noopener" aria-label="Open in Tidal" title="Open in Tidal">${TD_IC}</a>`:''}</span>`);
// a full card's starting state: where it is (or would go), and its genre and comment
const recState=r=>({lid:placed(r)?r.loc:defaultLoc(r)?.id,sec:placed(r)?r.section:null,cm:r.comment||'',gn:r.genre||''});
// a full card's markup; '' when there is no storage location yet
function recSheetHTML(r,st){
  const l=L(st.lid);if(!l)return '';
  if(single(l))st.sec=1;
  const {lid,sec,cm,gn}=st,n=sec?inSlot(l.id,sec).filter(x=>x.id!=r.id).length:0;
  let slots='';
  if(!single(l)){
    slots=`<label>${unitOf(l)[0].toUpperCase()+unitOf(l).slice(1)}</label>`+diagramHTML(l,{size:'pick',attr:'data-s',hi:new Set(sec?[sec]:[]),sel:sec});
  }
  return `${shareArtHTML(r)}<div class="sh shd"><div><b>${esc(r.title)}</b><span class="s">${esc(r.artist)}</span><span class="s">${metaHTML(r)}</span><span class="tw">${tagHTML(r)}${liveTag(r)}${rqChip(r)}</span></div><div class="rcol">${bpmChip(r)}${graphIconHTML(r)}</div></div>
    ${tagRowHTML(r)}
    ${tracksHTML(r)}
    <label>Selection</label>${selSegHTML(r)}
    ${tempoHTML(r)}
    <label>Listening</label><p class="mute" style="margin:0 0 8px">${ago(r.played)}${nPlays(r)>1?` · ${nPlays(r)} plays in all`:''}${r.nx?' · In play next':''}</p>
    ${playBtns(r)}
    <label for="gn">Genre</label><input type="text" id="gn" list="gl" value="${esc(gn)}" placeholder="e.g. Electronic" autocomplete="off">
    <datalist id="gl">${genreList().map(g=>`<option value="${esc(g)}">`).join('')}</datalist>
    <label for="cm">Comment</label><textarea id="cm" placeholder="Condition, notes, who has borrowed it...">${esc(cm)}</textarea>
    ${liveSheetHTML(r)}
    ${detailsHTML(r)}
    ${locs.length>1?`<label>Location</label><div class="chips">${locs.map(x=>`<button class="chip${x.id==lid?' on':''}" data-pl="${esc(x.id)}">${esc(x.name)}</button>`).join('')}</div>`:''}
    ${slots}
    ${sec?`<label>Position${single(l)?'':' in '+esc(slotLabel(l,sec))}</label><input type="number" id="pos" min="1" max="${n+1}" inputmode="numeric" value="${placed(r)&&r.loc==lid&&r.section==sec?r.pos:n+1}">
    <p class="mute">Holds ${n} other record${n==1?'':'s'}${l.cap?` of ${l.cap}`:''}. ${l.mode=='drawers'?'#1 is at the front of the drawer. Records at or behind this position move one place back.':'Records at or after this position shift one place along.'}${l.cap&&n>=l.cap?' This one is already full.':''}</p>`:''}
    ${sec||placed(r)?`<button class="btn pri" id="ok">${sec?'Save location':'Save as not placed'}</button>`:''}
    ${placed(r)?'<button class="btn dng" id="rm">Remove from storage</button>':''}<button class="btn" id="cx">Close</button>`;
}
function openRecSheet(id){
  const r=recs.find(x=>x.id==id);if(!r)return;
  let {lid,sec,cm,gn}=recState(r);
  let taps=[],tapT=0; // tap tempo state lives across redraws of the sheet
  const setBpm=v=>{r.bpm=v?Math.round(v*10)/10:0;sheetDirty=true;save();draw()};
  const body=$('#sheetbody');body.innerHTML='';
  const draw=sheetDraw=()=>{
    const st={lid,sec,cm,gn},h=recSheetHTML(r,st);
    if(!h){body.innerHTML='<p>Add a storage location on the Storage tab first.</p><button class="btn" id="cx">Close</button>';$('#cx').onclick=closeSheet;return}
    sec=st.sec;
    body.innerHTML=h;
    body.querySelectorAll('[data-pl]').forEach(b=>b.onclick=()=>{lid=b.dataset.pl;sec=null;draw()});
    body.querySelectorAll('[data-s]').forEach(b=>b.onclick=()=>{sec=sec==+b.dataset.s?null:+b.dataset.s;draw()});
    covScan();
    // genre and comment are kept as you type
    const note=()=>{gn=$('#gn').value;cm=$('#cm').value;setNote(r,gn,cm);sheetDirty=true;saveSoon()};
    $('#gn').oninput=note;$('#cm').oninput=note;
    // tap tempo: the average of the last taps; saved by itself 2.5 s after the last tap, once there are 5 or more
    $('#tap').onpointerdown=e=>{e.preventDefault();const now=performance.now();
      if(taps.length&&now-taps[taps.length-1]>2500)taps=[];taps.push(now);if(taps.length>12)taps.shift();
      const sEl=$('#bpms'),vEl=$('#bpmv');clearTimeout(tapT);
      if(taps.length<2){vEl.textContent='…';sEl.textContent='Keep tapping on the beat';return}
      const v=60000*(taps.length-1)/(taps[taps.length-1]-taps[0]);vEl.textContent=v.toFixed(1);
      sEl.textContent=taps.length<5?`Keep tapping (${taps.length})`:'Tapped. Stop to save it';
      if(taps.length>=5)tapT=setTimeout(()=>{taps=[];setBpm(v)},2500)};
    const bv=()=>bpmOf(r)?.v||0;
    if($('#bh'))$('#bh').onclick=()=>setBpm(bv()/2);
    if($('#bd'))$('#bd').onclick=()=>setBpm(bv()*2);
    if($('#bok'))$('#bok').onclick=()=>setBpm(r.bpmSug);
    if($('#bclr'))$('#bclr').onclick=()=>setBpm(0);
    // listen: live estimate while it listens; a steady result is saved like a tapped one
    $('#lsn').onclick=async()=>{
      if(LS.on){listenFinish();return}
      const say=t=>{const x=$('#bpms');if(x)x.textContent=t};
      try{
        await listenStart(u=>{
          if(u.done){
            if(u.e&&u.e.conf>1.45){setBpm(u.e.bpm);say(`Heard ${u.e.bpm.toFixed(1)} BPM · saved. Use ×½ or ×2 if it's off`)}
            else{draw();say('No steady beat heard. Turn it up, or hold the phone closer')}
            return}
          const v=$('#bpmv');if(v)v.textContent=u.e?u.e.bpm.toFixed(1):'…';
          say(u.quiet?'Listening · too quiet, turn it up':`Listening · ${Math.round(u.s)} s${u.e?u.e.conf>1.6?' · beat found':' · finding the beat':''}`);
        });
        draw();say('Listening · hold the phone near the speaker');$('#bpmv').textContent='…';
      }catch(err){draw();say(err&&err.name=='NotAllowedError'?'Microphone not allowed. Allow it in the browser settings':(err&&err.message)||'Could not start the microphone')}
    };
    body.querySelectorAll('[data-bu]').forEach(b=>b.onclick=()=>setBpm(+b.dataset.bu));
    // hold a track title for half a second to make it a favourite, or to take it away; a scroll or a short tap does nothing
    body.querySelectorAll('[data-tk]').forEach(el=>{let tm=null,x0=0,y0=0;
      const stop=()=>{clearTimeout(tm);tm=null;el.classList.remove('hold')};
      el.addEventListener('pointerdown',e=>{if(e.button)return;x0=e.clientX;y0=e.clientY;el.classList.add('hold');
        tm=setTimeout(()=>{tm=null;el.classList.remove('hold');const k=el.dataset.tk,f=r.tf||[],on=!f.includes(k);
          r.tf=on?[...f,k]:f.filter(x=>x!=k);if(!r.tf.length)delete r.tf;save();
          const t=(r.tl||[]).find(x=>tkKey(x)==k);toast(`${on?'★ Favourite':'No longer a favourite'}: ${t?t.t:''}`);draw()},500)});
      el.addEventListener('pointermove',e=>{if(tm&&Math.hypot(e.clientX-x0,e.clientY-y0)>10)stop()});
      ['pointerup','pointercancel','pointerleave'].forEach(n=>el.addEventListener(n,()=>{if(tm)stop()}));
      el.addEventListener('contextmenu',e=>e.preventDefault())});
    body.querySelectorAll('[data-tki]').forEach(e=>e.onclick=()=>{tkOpen=true;$('#tkl').classList.add('open');$('#tkh').setAttribute('aria-expanded',true);try{KV.setItem('vinylTkOpen','1')}catch(x){}
      const row=body.querySelector(`.tkr[data-tkr="${e.dataset.tki}"]`);if(!row)return;row.scrollIntoView({block:'center',behavior:still()?'auto':'smooth'});row.classList.remove('tkhit');void row.offsetWidth;row.classList.add('tkhit')});
    if($('#tkh'))$('#tkh').onclick=()=>{tkOpen=!tkOpen;$('#tkl').classList.toggle('open',tkOpen);$('#tkh').setAttribute('aria-expanded',tkOpen);try{KV.setItem('vinylTkOpen',tkOpen?'1':'0')}catch(e){}};
    $('#cx').onclick=()=>{clearTimeout(tapT);closeSheet()};
    if($('#ok'))$('#ok').onclick=()=>{place(r,sec?lid:null,sec,sec?parseInt($('#pos').value)||null:null);sheetDirty=true;closeSheet()};
    if($('#rm'))$('#rm').onclick=()=>{place(r,null,null);sheetDirty=true;closeSheet()};
  };
  draw();showSheet();
}
function placeSheet(){
  sheetDraw=null;
  const rs=qOrder.map(id=>recs.find(r=>r.id==id)).filter(Boolean);if(!rs.length)return;
  const ids=new Set(rs.map(r=>r.id)),f=rs[0];
  let lid=placed(f)?f.loc:defaultLoc(f)?.id,sec=placed(f)?f.section:null,pos=null;
  const body=$('#sheetbody');
  const draw=()=>{
    const l=L(lid);if(!l){body.innerHTML='<p>Add a storage location on the Storage tab first.</p><button class="btn" id="cx">Close</button>';$('#cx').onclick=closeSheet;return}
    if(single(l))sec=1;
    // positions count only the records that stay where they are; the numbered ones are taken out first
    const others=sec?inSlot(l.id,sec).filter(x=>!ids.has(x.id)):[],n=others.length;
    if(pos==null||pos>n+1)pos=n+1;
    const full=l.cap&&n+rs.length>l.cap;
    body.innerHTML=`<b class="sht">Place ${rs.length} record${rs.length==1?'':'s'}</b>
    ${locs.length>1?`<label>Location</label><div class="chips">${locs.map(x=>`<button class="chip${x.id==lid?' on':''}" data-pl="${esc(x.id)}">${esc(x.name)}</button>`).join('')}</div>`:''}
    ${single(l)?'':`<label>${unitOf(l)[0].toUpperCase()+unitOf(l).slice(1)}</label>`+diagramHTML(l,{size:'pick',attr:'data-s',hi:new Set(sec?[sec]:[]),sel:sec})}
    ${sec?`<label for="pos">Number 1 goes at</label><input type="number" id="pos" min="1" max="${n+1}" inputmode="numeric" value="${pos}">
    <p class="mute">${single(l)?esc(l.name):esc(slotLabel(l,sec))} holds ${n} other record${n==1?'':'s'}${l.cap?` of ${l.cap}`:''}. ${l.mode=='drawers'?'#1 is at the front of the drawer. Records at or behind this position move back to make room.':'Records at or after this position move along to make room.'}</p>
    ${full?`<div class="box warn">That makes ${n+rs.length} records, more than the ${l.cap} it holds.</div>`:''}
    <ol class="qlist" id="qprev"></ol>
    <button class="btn az" id="ok">Place ${rs.length} record${rs.length==1?'':'s'}</button>`:`<p class="mute">Choose a ${unitOf(l)} for number 1.</p>`}
    <button class="btn" id="cx">Cancel</button>`;
    const prev=()=>{const e=$('#qprev');if(!e)return;const p=Math.min(Math.max(parseInt($('#pos').value)||1,1),n+1);
      e.innerHTML=rs.map((r,i)=>`<li><b>${i+1}</b>${esc(r.title)} <span>→ #${p+i}</span></li>`).join('')};
    prev();
    if($('#pos'))$('#pos').oninput=()=>{pos=parseInt($('#pos').value)||1;prev()};
    body.querySelectorAll('[data-pl]').forEach(b=>b.onclick=()=>{lid=b.dataset.pl;sec=null;pos=null;draw()});
    body.querySelectorAll('[data-s]').forEach(b=>b.onclick=()=>{sec=sec==+b.dataset.s?null:+b.dataset.s;pos=null;draw()});
    $('#cx').onclick=closeSheet;
    if($('#ok'))$('#ok').onclick=()=>{
      const p=Math.min(Math.max(parseInt($('#pos').value)||1,1),n+1);
      rs.forEach(r=>place(r,null,null));
      rs.forEach((r,i)=>place(r,lid,sec,p+i));
      // placed, so they leave their selection and drop out of the list
      rs.forEach(r=>r.fav=0);save();
      qOrder=[];sheetDirty=true;closeSheet();toast(`Placed ${rs.length} record${rs.length==1?'':'s'} and took ${rs.length==1?'it':'them'} out of the selection.`)};
  };
  draw();showSheet();
}
function locSheet(id){
  sheetDraw=null;
  const o=id?L(id):null;
  const l=o?{...o,formats:[...(o.formats||[])]}:{id:'l'+Date.now().toString(36),name:'',mode:'grid',cols:3,rows:4,stack:1,w:78,h:20,d:30,cap:0,formats:[]};
  // sizes remembered per layout while you switch between them in the editor
  const dims={units:{w:l.mode=='units'?l.w:78,h:l.mode=='units'?l.h:20,d:l.mode=='units'?l.d||30:30},drawers:{w:l.mode=='drawers'?l.w:40,h:l.mode=='drawers'?l.h:15,d:l.mode=='drawers'?l.d:50}};
  let lastMode=l.mode;
  const body=$('#sheetbody'),nPlaced=o?recs.filter(r=>r.loc===o.id&&r.section).length:0;
  body.innerHTML=`<b class="sht">${o?'Edit storage location':'New storage location'}</b>
  <label>Name</label><input type="text" id="ln" value="${esc(l.name)}" placeholder="e.g. Hallway shelf">
  <label>Layout</label><select id="lm"><option value="grid" ${l.mode=='grid'?'selected':''}>Grid section</option><option value="units" ${l.mode=='units'?'selected':''}>Shelves</option><option value="drawers" ${l.mode=='drawers'?'selected':''}>Drawers</option></select>
  <label id="lc">Columns</label><input type="number" id="lcols" min="1" max="12" value="${l.cols}" inputmode="numeric">
  <div id="lsw"><label>Units stacked above each other</label><input type="number" id="lstack" min="1" max="30" value="${l.stack||1}" inputmode="numeric"></div>
  <label id="lr">Rows</label><input type="number" id="lrows" min="1" max="30" value="${l.rows}" inputmode="numeric">
  <div id="ldim"><label id="ldw">Width (cm)</label><input type="number" id="lw" min="5" max="400" step="0.5" value="${l.w||78}" inputmode="decimal">
  <label id="ldh">Height (cm)</label><input type="number" id="lh" min="2" max="400" step="0.5" value="${l.h||20}" inputmode="decimal">
  <label id="ldd">Depth (cm)</label><input type="number" id="ld" min="5" max="400" step="0.5" value="${l.d||30}" inputmode="decimal"></div>
  <label id="lcl">Capacity per section (0 for no limit)</label><input type="number" id="lcap" min="0" value="${l.cap||0}" inputmode="numeric">
  <label>Usually holds</label>${Object.keys(CATS).map(k=>`<label class="ck"><input type="checkbox" data-lf="${k}" ${l.formats.includes(k)?'checked':''}> ${CATS[k]}</label>`).join('')}
  <label>Preview</label><div id="lprev"></div>
  ${nPlaced?`<p class="mute">${nPlaced} placed record${nPlaced==1?'':'s'} keep their section, shelf or drawer numbers when you change the layout. A change that would remove a numbered one that holds records is not allowed.</p>`:''}
  <p class="mute err" id="lmsg"></p>
  <button class="btn pri" id="ok">Save</button>${o?'<button class="btn dng" id="del">Delete location</button>':''}<button class="btn" id="cx">Cancel</button>`;
  const num=(id,lo,hi,def)=>{const v=parseFloat($(id).value);return Math.max(lo,Math.min(hi,isFinite(v)?v:def))};
  const form=()=>{const m=$('#lm').value,u=m=='units',sz=m!='grid',df=dims[m]||{};return {id:l.id,name:$('#ln').value.trim()||'Storage',mode:m,
    cols:Math.round(num('#lcols',1,12,1)),rows:Math.round(num('#lrows',1,30,1)),stack:u?Math.round(num('#lstack',1,30,1)):1,
    w:sz?num('#lw',5,400,df.w):undefined,h:sz?num('#lh',2,400,df.h):undefined,d:sz?num('#ld',5,400,df.d):undefined,cap:Math.round(num('#lcap',0,100000,0)),
    formats:[...body.querySelectorAll('[data-lf]:checked')].map(i=>i.dataset.lf)}};
  const lab=()=>{const m=$('#lm').value,u=m=='units',dr=m=='drawers',one=unitOf({mode:m});
    // switching layout: keep each layout's own sizes in the fields
    if(m!==lastMode){if(dims[lastMode])dims[lastMode]={w:+$('#lw').value,h:+$('#lh').value,d:+$('#ld').value};
      if(dims[m]){$('#lw').value=dims[m].w;$('#lh').value=dims[m].h;$('#ld').value=dims[m].d}lastMode=m}
    $('#lc').textContent=u?'Units side by side':dr?'Drawers side by side':'Columns of sections';
    $('#lr').textContent=u?'Shelves per unit':dr?'Drawers stacked':'Rows of sections';
    $('#lcl').textContent=`Capacity per ${one} (0 for no limit)`;
    ['w','h','d'].forEach((k,i)=>$('#ld'+k).textContent=`${['Width','Height','Depth'][i]} of each ${one} (cm)`);
    $('#lsw').style.display=u?'':'none';$('#ldim').style.display=u||dr?'':'none';
    const f=form();$('#lprev').innerHTML=diagramHTML(f,{size:'prev'});};
  lab();
  body.querySelectorAll('input,select').forEach(e=>{e.oninput=lab;e.onchange=lab});
  $('#cx').onclick=closeSheet;
  $('#ok').onclick=()=>{
    const n=form(),total=nSlots(n);
    const top=Math.max(0,...recs.filter(r=>r.loc===n.id&&r.section).map(r=>r.section));
    if(top>total){$('#lmsg').textContent=`Records are placed up to ${unitOf(n)} ${top}, but this layout only has ${total}. Make it at least ${top}, or move those records first.`;return}
    if(n.mode=='grid'){delete n.w;delete n.h;delete n.d}
    if(o)locs[locs.indexOf(o)]=n;else locs.push(n);
    save();closeSheet();render();
  };
  if($('#del'))$('#del').onclick=async()=>{
    const k=recs.filter(r=>r.loc===l.id&&r.section).length;
    if(!await ask(`Delete ${o.name}?${k?` ${k} placed records will become not placed.`:''}`,'Delete location',true))return;
    recs.forEach(r=>{if(r.loc===l.id){r.loc=null;r.section=null;r.pos=null}});
    locs=locs.filter(x=>x.id!==l.id);save();closeSheet();render();
  };
  showSheet();
}
// confirmations in the app's own style rather than the browser's pop-up; resolves true for the first button
function ask(text,ok,danger=false){return new Promise(res=>{
  const d=document.createElement('div');d.id='dlg';if(danger)d.className='dng';d.setAttribute('role','alertdialog');d.setAttribute('aria-modal','true');
  d.innerHTML=`<div><p>${esc(text)}</p><button class="btn ${danger?'dng':'pri'}" data-a="1">${esc(ok)}</button><button class="btn" data-a="0">Cancel</button></div>`;
  const key=e=>{if(e.key=='Escape')end(false)};
  const end=v=>{d.remove();document.removeEventListener('keydown',key);res(v)};
  d.onclick=e=>{e.stopPropagation();const b=e.target.closest('[data-a]');if(b)end(b.dataset.a=='1');else if(e.target==d)end(false)};
  document.addEventListener('keydown',key);document.body.appendChild(d);d.querySelector('[data-a="1"]').focus()})}
let sheetOpen=false;
// a change made on the record sheet redraws the sheet straight away, and the page behind it once the sheet closes
let sheetDraw=null,sheetDirty=false;
const refresh=()=>{if(sheetOpen&&sheetDraw){sheetDirty=true;sheetDraw()}else render()};
// a sheet always opens at its top, not where the last one was left scrolled
function showSheet(){icoStart();$('#sheet').classList.add('open');if(!sheetOpen){const sb=$('#sheetbody');if(!still()&&sb.querySelector('.shd')){sb.classList.remove('trk');void sb.offsetWidth;sb.classList.add('trk');setTimeout(()=>sb.classList.remove('trk'),260)}$('#sheetbody').scrollTop=0;try{history.pushState({sheet:1,...navState()},'')}catch(e){}}sheetOpen=true}
function sheetGone(){listenStop();saveNow();if(!sheetOpen)return false;sheetOpen=false;sheetDraw=null;$('#sheet').classList.remove('open','full');
  if(sheetDirty){sheetDirty=false;render()}return true}
function closeSheet(){if(sheetGone())try{if(history.state&&history.state.sheet)history.back()}catch(e){}}
window.addEventListener('popstate',e=>{
  if(tv){tvClose();return}
  if(sheetGone())return;  // an open card or sheet: closing it is the step back
  const st=e.state||{};
  if(st.v){exitArmed=false;if(navKeyOf(st)!=navKey()){navRestoring=true;view=st.v;exTab=st.ex||exTab;grMode=st.gm||grMode;qOrder=[];lim=100;render();navRestoring=false;window.scrollTo(0,0)}return}
  // before the first page: a second back closes the app
  if(exitArmed){exitArmed=false;history.back();return}
  exitArmed=true;toast('Press back again to close Crate.');setTimeout(()=>exitArmed=false,3000);
  try{history.pushState(navState(),'')}catch(e){}
});
$('#sheet').onclick=e=>{if(e.target.id=='sheet')closeSheet()};

/* full card: swipe left for the next record and right for the previous one, in the order of the list behind the card
   (arrow keys do the same on a keyboard). The card follows your finger with its neighbour alongside, like a carousel;
   let go past a quarter of the way (or flick) and it slides on, otherwise it springs back. Only on a record's own card */
{
  const sb=$('#sheetbody'),GAP=14;
  const still=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
  let sw=null,busy=false;
  const curId=()=>sheetOpen?sb.querySelector('.shb')?.dataset.share:null;
  // Records and Selected: the whole list in its order, past the records drawn so far; elsewhere the cards on the page
  const nbr=(cur,dir)=>{const ids=(view=='rec'||view=='fav')&&$('#list')?matches().map(r=>r.id):[...new Set([...document.querySelectorAll('#app .rec[data-id]')].map(e=>e.dataset.id))],i=ids.indexOf(cur);return i<0?null:ids[i+dir]||null};
  // the neighbouring card, drawn as it will open, beside the current one
  const mkPeek=id=>{const r=recs.find(x=>x.id==id),h=r&&recSheetHTML(r,recState(r));if(!h)return null;
    const p=document.createElement('div');p.className='peek';p.inert=true;p.setAttribute('aria-hidden','true');p.innerHTML=h;
    p.style.left=sb.offsetLeft+'px';p.style.width=sb.offsetWidth+'px';$('#sheet').appendChild(p);return p};
  const dropPeek=()=>document.querySelectorAll('#sheet>.peek').forEach(p=>p.remove());
  const W=()=>sb.offsetWidth+GAP;
  const put=(dx,p,dir,ms)=>{const tr=ms?`transform ${ms}ms cubic-bezier(.22,.75,.25,1)`:'none';
    sb.style.transition=tr;sb.style.transform=dx?`translateX(${dx}px)`:'';
    if(p){p.style.transition=tr;p.style.transform=`translateX(${dx+dir*W()}px)`}};
  const clear=()=>{sb.style.transition='';sb.style.transform='';dropPeek()};
  // finish: slide on to the neighbour (go) or back to where it was
  const settle=(dx,p,dir,nx,go)=>{
    const w=W(),to=go?-dir*w:0,ms=still()?0:Math.round(Math.max(140,Math.min(320,Math.abs(to-dx)/w*380)));busy=true;
    requestAnimationFrame(()=>{put(to,p,dir,ms);
      setTimeout(()=>{if(go&&sheetOpen){listenStop();saveNow();openRecSheet(nx);sb.scrollTop=0}clear();busy=false},ms+20)})};
  // at the first or last card it only gives a little
  const nudge=dir=>{if(still())return;try{sb.animate([{transform:'none'},{transform:`translateX(${-dir*18}px)`},{transform:'none'}],{duration:240,easing:'ease-out'})}catch(e){}};
  window.sheetStep=dir=>{if(busy)return;const cur=curId();if(!cur)return;const nx=nbr(cur,dir);if(!nx){nudge(dir);return}
    const p=mkPeek(nx);if(!p){listenStop();saveNow();openRecSheet(nx);sb.scrollTop=0;return}
    put(0,p,dir,0);settle(0,p,dir,nx,true)};
  // not from fields, or from anything that scrolls sideways itself
  const skip=t=>t.closest('input,textarea,select,[contenteditable]')||(()=>{for(let e=t;e&&e!==sb;e=e.parentElement)if(e.scrollWidth>e.clientWidth+2&&/(auto|scroll)/.test(getComputedStyle(e).overflowX))return true;return false})();
  sb.addEventListener('touchstart',e=>{const cur=!busy&&e.touches.length==1&&!skip(e.target)&&curId();
    sw=cur?{x:e.touches[0].clientX,y:e.touches[0].clientY,cur,lock:0,dx:0,dir:0,p:null,nx:null,hist:[]}:null},{passive:true});
  sb.addEventListener('touchmove',e=>{if(!sw)return;if(e.touches.length!=1){cancel();return}
    const t=e.touches[0],dx=t.clientX-sw.x,dy=t.clientY-sw.y;
    if(!sw.lock){if(Math.hypot(dx,dy)<9)return;sw.lock=Math.abs(dx)>1.2*Math.abs(dy)?1:-1;if(sw.lock<0){sw=null;return}sw.x=t.clientX;return}
    e.preventDefault();
    const dir=dx<0?1:-1;
    if(dir!=sw.dir){sw.dir=dir;dropPeek();sw.nx=nbr(sw.cur,dir);sw.p=sw.nx?mkPeek(sw.nx):null}
    sw.dx=sw.p?dx:dx*.3;  // rubber band when there's no card that way
    sw.hist.push([performance.now(),dx]);if(sw.hist.length>5)sw.hist.shift();
    put(sw.dx,sw.p,dir,0)},{passive:false});
  const cancel=()=>{if(!sw)return;const s=sw;sw=null;if(s.lock>0)settle(s.dx,s.p,s.dir,null,false)};
  sb.addEventListener('touchend',()=>{if(!sw)return;const s=sw;sw=null;if(s.lock<=0)return;
    const h=s.hist,v=h.length>1?(h[h.length-1][1]-h[0][1])/Math.max(1,h[h.length-1][0]-h[0][0]):0;  // px per ms
    const go=!!s.p&&(Math.abs(s.dx)>W()*.25||(Math.abs(s.dx)>30&&Math.sign(v)==-s.dir&&Math.abs(v)>.35));
    settle(s.dx,s.p,s.dir,s.nx,go)},{passive:true});
  sb.addEventListener('touchcancel',cancel,{passive:true});
  document.addEventListener('keydown',e=>{const t=e.target instanceof Element?e.target:null;if(!sheetOpen||(t&&t.closest('input,textarea,select,[contenteditable]'))||document.getElementById('dlg'))return;
    if(e.key=='ArrowRight')sheetStep(1);else if(e.key=='ArrowLeft')sheetStep(-1)});
}

/* the crate: hold a selected section in the Storage diagram for half a second to look inside. Its records stand front to
   back in shelf order, as covers; swipe down (or tap Flip) to flip the front one away, up to bring it back */
let crL=null,crN=null,crI=0,crTm=null;
const crate=(()=>{const e=document.createElement('div');e.id='crate';e.hidden=true;e.setAttribute('role','dialog');e.setAttribute('aria-modal','true');e.setAttribute('aria-label','Records in this section');
  e.innerHTML=`<div class="crtop"><span id="crh"></span><button class="crx" id="crx" aria-label="Close">✕</button></div><div class="crst" id="crst"></div>
  <div class="crinfo"><span class="crpos" id="crpos"></span><b id="crt"></b><span id="cra"></span><div class="crtk" id="crtk"></div>
  <div class="crnav"><button id="crb">‹ Back</button><button class="p" id="cro">Open card</button><button id="crf">Flip ›</button></div></div>`;
  document.body.appendChild(e);return e})();
const crRecs=()=>crL?inSlot(crL.id,crN):[];
function crCover(r){const c=cov[ridOf(r)],u=c&&c.u?c.u.replace(/\/front-250$/,'/front-500'):'';
  return u?`<img src="${esc(u)}" alt="" draggable="false" data-gone>`:thumbHTML(r)}
function crOpen(l,n){const a=inSlot(l.id,n);if(!a.length){toast('Nothing here yet');return}crL=l;crN=n;crI=0;
  $('#crh').innerHTML=`<b>${esc(single(l)?l.name:slotLabel(l,n))}</b> · ${a.length} record${a.length==1?'':'s'}`;
  $('#crst').innerHTML=a.map((r,i)=>`<div class="crc" data-cri="${i}"><div class="crart">${crCover(r)}</div><span class="crlab">${esc(r.title)}</span></div>`).join('');
  crate.hidden=false;crate.classList.remove('crin');void crate.offsetWidth;if(!still())crate.classList.add('crin');crLay();$('#crf').focus({preventScroll:true})}
function crClose(){crate.hidden=true;crL=null;$('#crst').innerHTML=''}
function crLay(){const a=crRecs(),n=a.length;if(!n)return;
  $('#crst').querySelectorAll('.crc').forEach(e=>{const k=+e.dataset.cri-crI;let t,o=1;
    if(k<0){t='translateY(70px) rotateX(-84deg)';o=0}else if(k==0)t='none';
    else if(k>7){t=`translateY(${-7*15}px) translateZ(${-7*24}px) rotateX(9deg)`;o=0}
    else{t=`translateY(${-k*15}px) translateZ(${-k*24}px) rotateX(9deg)`;o=Math.max(0,1-k*.14)}
    e.style.transform=t;e.style.opacity=o;e.style.zIndex=100-Math.abs(k);e.classList.toggle('on',k==0);e.setAttribute('aria-hidden',k!=0)});
  const r=a[crI];$('#crt').textContent=r.title;$('#cra').textContent=`${artName(r.artist)}${r.pos?' · position '+r.pos:''}`;$('#crpos').textContent=`${crI+1} / ${n}`;
  $('#crtk').innerHTML=n<=60?a.map((_,i)=>`<i${i==crI?' class="on"':''}></i>`).join(''):`<i class="on" style="flex:none;width:${Math.max(3,100/n)}%;margin-left:${crI/(n-1||1)*(100-Math.max(3,100/n))}%"></i>`;
  $('#crb').disabled=crI==0;$('#crf').disabled=crI==n-1}
function crStep(d){const n=crRecs().length,i=Math.max(0,Math.min(n-1,crI+d));if(i!=crI){crI=i;crLay()}}
{$('#crx').onclick=crClose;$('#crb').onclick=()=>crStep(-1);$('#crf').onclick=()=>crStep(1);
  $('#cro').onclick=()=>{const r=crRecs()[crI];if(r)openRecSheet(r.id)};
  const st=$('#crst');let y0=null,x0=0,t0=0;
  st.addEventListener('pointerdown',e=>{y0=e.clientY;x0=e.clientX;t0=Date.now()});
  st.addEventListener('pointerup',e=>{if(y0==null)return;const dy=e.clientY-y0,dx=e.clientX-x0;y0=null;
    if(Math.abs(dy)>28&&Math.abs(dy)>Math.abs(dx))crStep(dy>0?1:-1);
    else if(Math.abs(dy)<8&&Math.abs(dx)<8&&Date.now()-t0<400&&e.target.closest('.crc.on'))$('#cro').click()});
  st.addEventListener('pointercancel',()=>y0=null);
  st.addEventListener('wheel',e=>{e.preventDefault();if(Math.abs(e.deltaY)>20)crStep(e.deltaY<0?1:-1)},{passive:false});
  document.addEventListener('keydown',e=>{if(crate.hidden||sheetOpen)return;
    if(e.key=='Escape')crClose();else if(e.key=='ArrowUp'||e.key=='ArrowRight'){e.preventDefault();crStep(1)}else if(e.key=='ArrowDown'||e.key=='ArrowLeft'){e.preventDefault();crStep(-1)}});
  // holding the selected section: a lime line fills along its bottom, then the crate opens. A scroll or a short tap does nothing
  document.addEventListener('pointerdown',e=>{if(view!='shelf'||e.button>0)return;const b=e.target.closest('#app [data-sec]');if(!b||+b.dataset.sec!==selSec)return;
    const l=L(b.dataset.loc||selLoc);if(!l)return;const x=e.clientX,y=e.clientY;clearTimeout(crTm);b.classList.add('crhold');
    const stop=()=>{clearTimeout(crTm);crTm=null;b.classList.remove('crhold');document.removeEventListener('pointermove',mv,true)};
    const mv=ev=>{if(Math.hypot(ev.clientX-x,ev.clientY-y)>10)stop()};document.addEventListener('pointermove',mv,true);
    ['pointerup','pointercancel'].forEach(t=>document.addEventListener(t,stop,{capture:true,once:true}));addEventListener('scroll',stop,{once:true});
    crTm=setTimeout(()=>{stop();lpDone=true;crOpen(l,selSec)},500)});
  document.addEventListener('contextmenu',e=>{if(view=='shelf'&&e.target.closest('#app [data-sec]'))e.preventDefault()})}
let lp=null,lpDone=false;
document.addEventListener('pointerdown',e=>{
  const c=e.target.closest('.rec[data-id]');if(!c||e.button>0||e.target.closest('[data-fav],.qact'))return;
  // hold to step through the selections: the first step after half a second, then one every 0.8 s until you let go.
  // It stops if the card leaves the list (on the All tab, a record that reaches none drops out)
  const id=c.dataset.id;
  const step=()=>{if(!lp)return;lpDone=true;toggleFav(id);selNote(id);
    if(!document.querySelector(`.rec[data-id="${CSS.escape(id)}"]`))lpCancel()};
  lp={x:e.clientX,y:e.clientY,t:setTimeout(()=>{step();if(lp)lp.i=setInterval(step,800)},500)};
});
const lpCancel=()=>{if(lp){clearTimeout(lp.t);clearInterval(lp.i);lp=null}};
document.addEventListener('pointermove',e=>{if(lp&&Math.hypot(e.clientX-lp.x,e.clientY-lp.y)>10)lpCancel()});
['pointerup','pointercancel','scroll'].forEach(t=>document.addEventListener(t,lpCancel,true));
document.addEventListener('click',e=>{if(lpDone){lpDone=false;e.preventDefault();e.stopPropagation()}},true);
document.addEventListener('contextmenu',e=>{if(e.target.closest('.rec[data-id]'))e.preventDefault()});
document.addEventListener('click',e=>{
  const fv=e.target.closest('[data-fav]');if(fv){toggleFav(fv.dataset.fav,fv.dataset.fs==null?null:+fv.dataset.fs);return}
  // Selected page: tapping a record's art numbers it for placing (or takes the number away)
  const art=view=='fav'&&!sheetOpen&&e.target.closest('.rec[data-id] .thumb');if(art){toggleQ(art.closest('.rec').dataset.id);return}
  const t=e.target.closest('button,.rec[data-id]');if(!t)return;
  const d=t.dataset;
  if(d.st!=null){selTab=+d.st;selKeep.clear();qOrder=[];lim=100;fillList();window.scrollTo(0,0)}
  else if(d.v){const to=d.v,go=()=>{if(to!='fav')qOrder=[];selKeep.clear();view=to;render();window.scrollTo(0,0)};to!=view?chgTo(go):go()}
  else if(d.rq){const r=recs.find(x=>x.id==d.rq);if(!r)return;if(r.rq)delete r.rq;else r.rq=1;save();t.outerHTML=rqChip(r);
    document.querySelectorAll(`#app .rec[data-id="${CSS.escape(r.id)}"]`).forEach(c=>c.outerHTML=recHTML(r))}
  else if(d.qclr){qOrder=[];fillList()}
  else if(d.sempty){emptySel(+d.sempty)}
  else if(d.qplace){placeSheet()}
  else if(d.share){shareSheet(d.share)}
  else if(d.fltopen){filterPage()}
  else if(d.dtab){dTab=d.dtab;try{KV.setItem('vinylDataTab',dTab)}catch(e){}dataView();window.scrollTo(0,0)}
  else if(d.lko){const k=d.lko,r=$('#lk-'+k);
    // one row open at a time, so the tab stays about one screen long
    if(!lkOpen.has(k))[...lkOpen].forEach(o=>{lkOpen.delete(o);const x=$('#lk-'+o);if(x){x.classList.remove('open');x.querySelector('.lkh')?.setAttribute('aria-expanded',false)}});
    lkOpen.has(k)?lkOpen.delete(k):lkOpen.add(k);if(r){r.classList.toggle('open');t.setAttribute('aria-expanded',lkOpen.has(k))}}
  else if(d.gart){const id='a:'+d.gart;if(!grData().n.has(id))return;const b=t.getBoundingClientRect();t.style.visibility='hidden';  // the ball becomes the explosion
    graphBurst(b.left+b.width/2,b.top+b.height/2,()=>{
      if(grTrail[grTrail.length-1]!=id){grTrail=[...grTrail.filter(x=>x!=id),id].slice(-5)}grCenter=id;grPage=0;grSave();
      grMode='graph';try{KV.setItem('vinylGraphMode','graph')}catch(e){}
      view='ex';exTab='graph';qOrder=[];sheetGone();try{history.replaceState(navState(),'')}catch(e){}navKeyLast=navKey();render();window.scrollTo(0,0)})}
  else if(d.mclose){mapSel=null;mapInfo(null);mapDots()}
  else if(d.mshow){const [g,v]=[d.mshow.slice(0,d.mshow.indexOf(':')),d.mshow.slice(d.mshow.indexOf(':')+1)];fClear();q='';
    v.split('|').forEach(x=>ff[g].add(x));view='rec';qOrder=[];lim=100;render();window.scrollTo(0,0)}
  else if(d.mlay){mapLayer=d.mlay;mapSel=null;mapView=null;mapSave();render()}
  else if(d.gwan){wanderToggle()}
  else if(d.gmode){grMode=d.gmode;try{KV.setItem('vinylGraphMode',grMode)}catch(e){}render()}
  else if(d.cbmiss!=null){cbMiss=d.cbmiss=='1';const e=$('#cbinfo');cbInfo();if(e){e.scrollTop=0;e.classList.remove('min')}}
  else if(d.slgo){slStart()}
  else if(d.slrec){openRecSheet(d.slrec)}
  else if(d.qgo){grOpen(d.qgo)}
  else if(d.gn){$('#gq').value='';$('#gres').innerHTML='';gSearch(false);grGo(d.gn)}
  else if(d.gtr!=null){const i=+d.gtr,id=grTrail[i];grTrail=grTrail.slice(0,i);grGo(id)}
  else if(d.gshow){const o=grData().n.get(d.gshow);if(o){fClear();q='';if(o.t=='a')q=o.name;else if(o.t=='k')q=o.name;else if(o.t=='l'){ff.lab.add(d.gshow.slice(2));labName[d.gshow.slice(2)]=o.name}else ff.gen.add(d.gshow.slice(2));
    view='rec';qOrder=[];lim=100;render();window.scrollTo(0,0)}}
  else if(d.fltdel){ff[d.fltdel].delete(d.fltv);fChanged()}
  else if(d.fltclr){fClear();fChanged()}
  else if(d.l){selLoc=d.l;selSec=null;lim=100;render()}
  else if(d.more){lim+=100;view=='rec'||view=='fav'?fillList():render()}
  else if(d.sec&&view=='shelf'){const n=+d.sec;selSec=selSec==n?null:n;lim=100;render()}
  else if(d.ex){exTab=d.ex;lim=100;render()}
  else if(d.hp){hPer=d.hp;lim=100;render()}
  else if(d.pf){pf[d.pf]=!pf[d.pf];pickId=null;render()}
  else if(d.dopick){doPick();render()}
  else if(d.play){const r=recs.find(x=>x.id==d.play);if(r){playedToday(r)?unPlay(r):markPlayed(r);refresh()}}
  else if(d.unplay){const r=recs.find(x=>x.id==d.unplay);if(r){unPlay(r);refresh()}}
  else if(d.qt){const r=recs.find(x=>x.id==d.qt);if(r){r.nx=r.nx?0:Date.now();save();refresh()}}
  else if(d.gq){q=d.gq;view='rec';qOrder=[];rf.cat='all';rf.gen='all';fClear();lim=100;render();window.scrollTo(0,0)}
  else if(d.el){locSheet(d.el)}
  else if(d.id){openRecSheet(d.id)}
});
load();
try{const r=sessionStorage.getItem('crateRestored');if(r){sessionStorage.removeItem('crateRestored');const m=JSON.parse(r);
  setTimeout(()=>toast(`Backup restored: ${recs.length} records, ${Object.values(arts).filter(a=>a.m).length} artists looked up, ${gigs.length} concerts.`),400)}}catch(e){}
// the entry the app opened on stays empty: going back to it is what asks before closing
try{history.replaceState({root:1},'');history.pushState(navState(),'')}catch(e){}navKeyLast=navKey();
render();
// sync and backup (Dropbox, encrypted): its own file, started once the app is running
{const s=document.createElement('script');s.src='sync.js';s.onload=()=>window.CrateSync?.hud();document.body.appendChild(s)}
/* self-update: compare with the version on the server, then clear the app cache (never your data or covers) and reload.
   Lifelog and Drift share this address: only Crate's own service worker and vinyl-... caches are touched */
async function remoteVersion(){
  const r=await fetch('app.js?cb='+Date.now(),{cache:'no-store'});
  if(!r.ok)throw 0;
  const m=(await r.text()).match(/APP_VERSION=(\d+)/);return m?+m[1]:0;
}
async function applyUpdate(v){
  const t=document.createElement('div');t.className='toast';t.textContent='Updating to version '+v+'...';
  document.body.appendChild(t);
  try{await (await navigator.serviceWorker.getRegistration())?.unregister()}catch(e){}
  try{(await caches.keys()).filter(k=>k.startsWith('vinyl-')&&k!==COVER_CACHE).forEach(k=>caches.delete(k))}catch(e){}
  await KV.flush();setTimeout(()=>location.reload(),600);
}
async function checkUpdate(manual){
  if(!/^https?:/.test(location.protocol))return manual?'Updates only apply to the hosted app.':'';
  let v;try{v=await remoteVersion()}catch(e){return manual?'Could not reach the server. Try again when you are online.':''}
  if(v>APP_VERSION){
    let tried='';try{tried=sessionStorage.getItem('vinylUpd')||''}catch(e){}
    if(!manual&&(tried==String(v)||sheetOpen))return '';
    try{sessionStorage.setItem('vinylUpd',String(v))}catch(e){}
    applyUpdate(v);return 'Updating to version '+v+'...';
  }
  return manual?`You have the latest version (${APP_VERSION}).`:'';
}
setTimeout(()=>checkUpdate(false),3000);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState=='visible')checkUpdate(false)});
try{if('serviceWorker' in navigator&&/^https?:/.test(location.protocol)){
  const had=!!navigator.serviceWorker.controller;let reloading=false;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
    if(!had||reloading)return;reloading=true;
    const go=()=>sheetOpen?setTimeout(go,4000):KV.flush().then(()=>location.reload());go()});
  navigator.serviceWorker.register('sw.js').then(reg=>{
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState=='visible')reg.update().catch(()=>{})})}).catch(()=>{});
}}catch(e){}
try{navigator.storage&&navigator.storage.persist&&navigator.storage.persist()}catch(e){}
