/* Crate's data lives in the browser's database (IndexedDB), which has room for far more than the 5 MB of localStorage.
   The app reads it through KV, a copy kept in memory and filled before the app starts; changes are written back
   straight away (and at the latest when the app goes to the background). The first time, everything is moved over
   from localStorage and then removed there. Without IndexedDB, KV is simply localStorage. */
(function(){
  const mem=new Map();let db=null,pend=new Map(),tm=0,warned=false;
  function flush(){clearTimeout(tm);tm=0;if(!db||!pend.size)return Promise.resolve(true);const w=pend;pend=new Map();
    return new Promise(res=>{let tx;try{tx=db.transaction('kv','readwrite')}catch(e){w.forEach((v,k)=>{if(!pend.has(k))pend.set(k,v)});return res(false)}
      const st=tx.objectStore('kv');w.forEach((v,k)=>v===null?st.delete(k):st.put(v,k));
      tx.oncomplete=()=>res(true);
      tx.onerror=tx.onabort=e=>{if(e&&e.preventDefault)e.preventDefault();w.forEach((v,k)=>{if(!pend.has(k))pend.set(k,v)});
        if(!warned){warned=true;try{toast("Couldn't save your changes on this phone. See Data → App → Phone storage.",true)}catch(_){}}res(false)}})}
  // when the app is going to the background, write at once: the phone may freeze it before a timer runs
  const sched=()=>{if(document.visibilityState=='hidden'){flush();return}if(!tm)tm=setTimeout(flush,0)};
  const idbKV={backend:'idb',flush,getItem:k=>mem.has(k)?mem.get(k):null,
    setItem:(k,v)=>{v=String(v);mem.set(k,v);pend.set(k,v);sched()},removeItem:k=>{if(!mem.has(k))return;mem.delete(k);pend.set(k,null);sched()},
    key:i=>[...mem.keys()][i]??null,get length(){return mem.size}};
  const lsKV={backend:'ls',flush:()=>Promise.resolve(true),getItem:k=>localStorage.getItem(k),setItem:(k,v)=>localStorage.setItem(k,v),
    removeItem:k=>localStorage.removeItem(k),key:i=>localStorage.key(i),get length(){return localStorage.length}};
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState=='hidden')flush()});
  addEventListener('pagehide',()=>flush());
  let started=false;
  // once the page is read, start the app (app.js); the security policy lets only Crate's own files run
  const start=kv=>{if(started)return;started=true;window.KV=kv;const go=()=>{const sc=document.createElement('script');sc.src='app.js';document.body.appendChild(sc)};
    document.readyState=='loading'?document.addEventListener('DOMContentLoaded',go,{once:true}):go()};
  let rq;try{rq=indexedDB.open('crate',1)}catch(e){return start(lsKV)}
  rq.onupgradeneeded=()=>rq.result.createObjectStore('kv');
  rq.onerror=rq.onblocked=()=>start(lsKV);
  setTimeout(()=>{if(!db)start(lsKV)},4000);  // a database that doesn't answer shouldn't keep the app from starting
  rq.onsuccess=()=>{if(started){rq.result.close();return}db=rq.result;
    let cur;try{cur=db.transaction('kv','readonly').objectStore('kv').openCursor()}catch(e){db=null;return start(lsKV)}
    cur.onerror=()=>{db=null;start(lsKV)};
    cur.onsuccess=()=>{const c=cur.result;if(c){mem.set(c.key,c.value);c.continue();return}
      // the first time: move the data over from localStorage, and free it there once it's safely in the database
      const old=[];try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k&&k.startsWith('vinyl')&&!mem.has(k))old.push(k)}}catch(e){}
      if(old.length){old.forEach(k=>{const v=localStorage.getItem(k);mem.set(k,v);pend.set(k,v)});
        flush().then(ok=>{if(ok)old.forEach(k=>{try{localStorage.removeItem(k)}catch(e){}})})}
      start(idbKV)}};
})();
