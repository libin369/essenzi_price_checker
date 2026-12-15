'use strict';
const $=id=>document.getElementById(id), results=$('results'), status=$('status');
let data=null,index=new Map(),stream=null,active=false,busy=false,source='';
const money=n=>n==null?'Price Not Available':new Intl.NumberFormat('en-AE',{style:'currency',currency:'AED'}).format(n);
function node(tag,txt,cls){const e=document.createElement(tag);e.textContent=txt;if(cls)e.className=cls;return e;}
function apply(d){if(!d||!Array.isArray(d.products)||!d.products.length||!d.products.every(p=>typeof p.code==='string'&&Array.isArray(p.barcodes)&&[p.now,p.was].every(v=>v===null||(Number.isFinite(v)&&v>=0))))throw Error('Invalid price list');const next=new Map();for(const p of d.products)for(const k of new Set([p.code,...p.barcodes,...(sapBarcodes[p.code] || [])])){const key=k.toUpperCase();if(!next.has(key))next.set(key,[]);next.get(key).push(p);}data=d;index=next;scheduleExpiry();}
const store = $('store');
store.value = localStorage.getItem('essenzi-store-id') || '';
const scope = store.value === '4' ? 'outlet' : store.value === '11' ? 'ajman' : 'all-stores';
const cacheKey = 'essenzi-store-adjusted-' + store.value;
store.onchange = () => {localStorage.setItem('essenzi-store-id',store.value);location.reload();};
$('navScan').onclick = () => $('scan').click();
function offerExpiry() {
  // Older offline copies of the year-end catalog have a date-only end.
  if (!data.endsAt && data.end === '2027-01-03') return Date.parse('2027-01-04T02:00:00+04:00');
  return data.endsAt ? Date.parse(data.endsAt) : Date.parse(data.end + 'T00:00:00+04:00') + 86400000;
}
function offerActive() {
  return Date.now() < offerExpiry();
}
let expiryTimer;
function scheduleExpiry() {
  clearTimeout(expiryTimer);
  const remaining = offerExpiry() - Date.now();
  if (remaining > 0 && remaining <= 2147483647) expiryTimer = setTimeout(() => {
    if ($('resultDialog').open) lookup(false);
  }, remaining);
}
function state(){status.textContent=data?`${source} · ${data.products.length} items · Published ${new Date(data.updated).toLocaleString()}`:'No price list available. Connect to internet and sync.';}
async function sync(){if(!store.value){status.textContent='Select your store to load prices.';return;}if(busy)return;busy=true;$('sync').disabled=true;try{const r=await fetch('prices/'+scope+'.json',{cache:'no-store',signal:typeof AbortSignal.timeout==='function'?AbortSignal.timeout(15000):undefined});if(!r.ok)throw Error('Download failed');const d=await r.json();
const overrides=await fetch('prices/store-edits.json',{cache:'no-store'});if(!overrides.ok)throw Error('Store edits unavailable');
const edits=(await overrides.json())[store.value] || {};
const baseCodes=new Set(d.products.map(p=>p.code.toUpperCase()));
for(const [code,edit] of Object.entries(edits)){
  if(!baseCodes.has(code) && edit.name && Array.isArray(edit.barcodes))
    d.products.push({code,name:edit.name,brand:edit.brand || '',barcodes:edit.barcodes,was:edit.was,now:edit.now});
}
for(const product of d.products){
  const edit=edits[product.code.toUpperCase()];
  if(edit?.barcodes)product.barcodes=[...new Set([...product.barcodes,...edit.barcodes])];
  if(edit && (!product.priceEditedAt || edit.updated>=product.priceEditedAt)){
    product.was=edit.was;product.now=edit.now;
  }
}
apply(d);source='Online prices';try{localStorage.setItem(cacheKey,JSON.stringify(d));}catch(e){source='Online prices (offline storage unavailable)';}}catch(e){if(data)source='Offline / sync failed – saved prices';}finally{busy=false;$('sync').disabled=false;state();if($('resultDialog').open)lookup(false);}}
function addPhoto(box, product) {
  const entry = catalogPhotos[product.code];
  if (!entry) {
    box.append(node('small', 'Product photo unavailable', 'photo-status'));
    return;
  }
  const [url] = entry;
  const image = document.createElement('img');
  image.className = 'product-photo';
  image.alt = product.name;
  image.referrerPolicy = 'no-referrer';
  image.onerror = () => image.replaceWith(node('small', 'Product photo unavailable.'));
  image.src = url;
  box.append(image);
}
function show(p){results.replaceChildren();const box=node('div','','panel');addPhoto(box,p);box.append(node('div',p.brand,'label'),node('h2',p.name||p.code),node('small',p.code));box.append(node('p',offerActive()?'WAS PRICE (RSP)':'RSP','label'),node('div',money(p.was),offerActive()?'was':'now'));if(offerActive())box.append(node('p','NOW PRICE','label'),node('div',money(p.now),p.now===null?'warn':'now'));if(offerActive()&&p.now!==null&&p.was>0&&p.was>p.now)box.append(node('div',`${((p.was-p.now)/p.was*100).toFixed(1)}% OFF · Save ${money(p.was-p.now)}`,'save'));const b=node('button','Scan next product','secondary');b.onclick=()=>{$('query').value='';results.replaceChildren();start();};box.append(b);results.append(box);}
const resultDialog=$('resultDialog');
$('closeResult').onclick=()=>resultDialog.close();
let audioContext;
function enableAudio(){
  try{const Audio=window.AudioContext||window.webkitAudioContext;
    if(Audio){audioContext ||= new Audio();audioContext.resume().catch(()=>{});}
  }catch{}
}
function tone(found){
  if(audioContext?.state!=='running')return;
  const t=audioContext.currentTime;
  const oscillator=audioContext.createOscillator(),gain=audioContext.createGain();
  oscillator.frequency.setValueAtTime(found?740:290,t);
  oscillator.frequency.setValueAtTime(found?990:170,t+.085);
  gain.gain.setValueAtTime(.09,t);gain.gain.exponentialRampToValueAtTime(.001,t+.24);
  oscillator.connect(gain);gain.connect(audioContext.destination);oscillator.start(t);oscillator.stop(t+.25);
}
function lookup(feedback=true){const q=$('query').value.trim().toUpperCase();results.replaceChildren();if(!q)return;if(!resultDialog.open)resultDialog.showModal();if(feedback)tone(Boolean(data && index.has(q)));if(!data){results.append(node('p','Sync prices first.','warn'));return;}const hits=index.get(q)||[];if(hits.length===1)show(hits[0]);else if(hits.length>1){results.append(node('p','Multiple products match. Select the correct product.','warn'));for(const p of hits){const b=node('button',`${p.code} · ${p.name} · ${money(offerActive()?p.now:p.was)}`);b.onclick=()=>show(p);results.append(b);}}else results.append(node('div','Product not found in this store’s Excel price list.','panel'));}
function stop(){active=false;if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;$('video').srcObject=null;$('camera').hidden=true;$('scan').disabled=false;}
let generation=0, decoder=null;
const originalStop=stop;
stop=function(){generation++;decoder=null;originalStop();};
async function library(){if(window.ZXing)return window.ZXing;await new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js';s.onload=resolve;s.onerror=()=>reject(Error('Scanner library unavailable'));document.head.append(s);});if(!window.ZXing)throw Error('Scanner unavailable');return window.ZXing;}
async function start(){enableAudio();if(resultDialog.open)resultDialog.close();if(active)return;active=true;const run=++generation;$('scan').disabled=true;results.replaceChildren();try{let detector=null;if('BarcodeDetector' in window){try{detector=new BarcodeDetector({formats:await BarcodeDetector.getSupportedFormats()});}catch(e){}}if(!detector){const z=await library();decoder=new z.MultiFormatReader();}if(run!==generation)return;const s=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});if(run!==generation){s.getTracks().forEach(t=>t.stop());return;}stream=s;$('camera').hidden=false;const v=$('video');v.srcObject=s;await v.play();const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});while(active&&run===generation){let code='';try{if(detector){const f=await detector.detect(v);code=f[0]?.rawValue||'';}else if(v.videoWidth){const scale=Math.min(1,1280/v.videoWidth);canvas.width=Math.round(v.videoWidth*scale);canvas.height=Math.round(v.videoHeight*scale);ctx.drawImage(v,0,0,canvas.width,canvas.height);const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;const gray=new Uint8ClampedArray(canvas.width*canvas.height);for(let i=0;i<gray.length;i++)gray[i]=(pixels[i*4]+2*pixels[i*4+1]+pixels[i*4+2])/4;const z=window.ZXing;code=decoder.decode(new z.BinaryBitmap(new z.HybridBinarizer(new z.RGBLuminanceSource(gray,canvas.width,canvas.height)))).getText();}}catch(e){}if(code&&run===generation){$('query').value=code;stop();lookup();return;}await new Promise(r=>setTimeout(r,180));}}catch(e){if(run===generation){stop();if(!resultDialog.open)resultDialog.showModal();results.replaceChildren(node('p','Camera or scanner unavailable. Allow camera access, connect to internet, or enter barcode manually.','warn'));}}}
$('search').onsubmit=e=>{e.preventDefault();enableAudio();stop();lookup();};$('sync').onclick=sync;$('scan').onclick=start;$('stop').onclick=stop;window.addEventListener('pagehide',stop);window.addEventListener('online',sync);document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync();else stop();});try{if(store.value)apply(JSON.parse(localStorage.getItem(cacheKey)));source='Saved prices';}catch(e){}state();sync();setInterval(()=>{if(!document.hidden)sync();},60000);if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
