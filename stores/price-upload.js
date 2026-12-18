(() => {
  const by = id => document.getElementById(id);
  const dialog = by('priceDialog');
  let pending;
  const names = {'all-stores':'Shared list (7 stores)',ajman:'Ajman only',outlet:'Outlet only'};
  const normalize = value => String(value ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g,'');
  function barcodeList(value) {
    return [...new Set(String(value ?? '').split(/[,;\n]/).map(b=>b.trim().toUpperCase()).filter(Boolean))];
  }
  function mergePrices(rows, catalog, target) {
    const header = rows.findIndex(row => row.some(cell => ['ITEMNO','ITEMCODE'].includes(normalize(cell))));
    if (header < 0) throw Error('Missing Item No. or ItemCode header.');
    const columns = rows[header].map(normalize);
    const column = (...keys) => columns.findIndex(name => keys.includes(name));
    const code = column('ITEMNO','ITEMCODE'), was = column('OLDPRICE','WASPRICE','RSP'), now = column('NEWPRICE','NOWPRICE','OFFERPRICE');
    if (was < 0 && now < 0) throw Error('Include OLD PRICE or NEW PRICE.');
    const scopeRow = rows.slice(0,header).find(row => row.some(cell => normalize(cell)==='STORES'));
    if (scopeRow) {
      const scopeText = normalize(scopeRow.filter(cell=>cell && normalize(cell)!=='STORES').join(' '));
      const expected = {ALLSTORESEXCEPTOUTLETAJMAN:'all-stores',AJMANONLY:'ajman',OUTLETONLY:'outlet'}[scopeText];
      if (expected !== target) throw Error('Workbook store heading does not match the selected price list.');
    }
    const products = new Map();
    for (const item of catalog.products) {
      const key = item.code.toUpperCase();
      if (!products.has(key)) products.set(key,[]);
      products.get(key).push(item);
    }
    const additions = new Map();
    const nameColumn = column('ITEMNAME','ITEMDESCRIPTION','DESCRIPTION');
    const barcodeColumn = column('BARCODE','BARCODES');
    const updates = new Map();
    rows.slice(header+1).forEach((row,index) => {
      if (row.every(cell => String(cell).trim()==='')) return;
      const key = String(row[code] ?? '').trim().toUpperCase();
      if (!key) throw Error('Missing item code at row '+(header+index+2));
      if (!products.has(key)) {
        const name = String(row[nameColumn] ?? '').trim();
        const barcodes = barcodeList(row[barcodeColumn]);
        if (!name || !barcodes.length) throw Error('Enter Item Name and Barcode for new item '+key);
        const item = additions.get(key) || {code:key,name,brand:String(row[column('BRAND')] ?? '').trim(),barcodes:[]};
        if (item.name !== name) throw Error('Conflicting names for '+key);
        item.barcodes = [...new Set([...item.barcodes,...barcodes])];
        additions.set(key,item);
      }
      const update = updates.get(key) || {};
      for (const [field,col] of [['was',was],['now',now]]) {
        const raw=row[col];
        if (raw==null || String(raw).trim()==='') continue;
        const price=Number(raw);
        if (!['number','string'].includes(typeof raw) || !Number.isFinite(price) || price<0) throw Error('Invalid price for '+key);
        if (field in update && update[field]!==price) throw Error('Conflicting prices for '+key);
        update[field]=price;
      }
      updates.set(key,update);
    });
    let count=0;
    for (const [key,update] of updates) {
      if (additions.has(key)) {
        if (update.was == null || update.now == null) throw Error('Enter both prices for new item '+key);
        catalog.products.push({...additions.get(key),...update,priceEditedAt:new Date().toISOString()});
        count++;
        continue;
      }
      const items=products.get(key);
      if (items.some(item=>Object.entries(update).some(([field,value])=>item[field]!==value))) {
        items.forEach(item=>Object.assign(item,update,{priceEditedAt:new Date().toISOString()}));
        count++;
      }
    }
    return count;
  }
  function readExcel(buffer) {
    return new Promise((resolve,reject)=>{
      const worker=new Worker('price-worker.js');
      worker.onmessage=({data})=>{worker.terminate();data.error?reject(Error(data.error)):resolve(data.rows);};
      worker.onerror=()=>{worker.terminate();reject(Error('Excel reader failed to load.'));};
      worker.postMessage(buffer,[buffer]);
    });
  }
  function base64(bytes) {
    let binary='';
    for(let i=0;i<bytes.length;i+=16384) binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
    return btoa(binary);
  }
  async function api(path,options={}) {
    const response=await fetch('https://api.github.com/repos/libin369/essenzi_price_checker/'+path,{
      ...options,cache:'no-store',headers:{Authorization:'Bearer '+by('priceToken').value.trim(),Accept:'application/vnd.github+json','Content-Type':'application/json'}
    });
    const body=await response.json();
    if (!response.ok) throw Error(response.status===409?'Prices changed since preview. Preview again.':body.message || 'GitHub request failed.');
    return body;
  }
  function reset(){pending=null;by('publishPrices').disabled=true;by('uploadInfo').textContent='';}
  function busy(value){for(const id of ['priceTarget','priceToken','priceFile','previewPrices','closePrices']) by(id).disabled=value;by('editMode').disabled=value;by('singleFields').querySelectorAll('input').forEach(el=>el.disabled=value);}
  const choices=Array.from(by('store').options).filter(o=>o.value);
  for(const option of choices){
    const label=document.createElement('label'),check=document.createElement('input');
    check.type='checkbox';check.value=option.value;
    label.append(check,document.createTextNode(option.text));by('selectedStores').append(label);
  }
  by('unlockForm').onsubmit=event=>{
    event.preventDefault();
    if(by('uploadPin').value!=='9369'){by('pinStatus').textContent='Incorrect PIN';return;}
    by('uploadPin').value='';by('unlockForm').hidden=true;by('editPanel').hidden=false;
  };
  function mode(){
    const single=by('editMode').value==='single';
    by('singleFields').hidden=!single;by('bulkFields').hidden=single;reset();
  }
  by('editMode').onchange=mode;
  by('editPanel').addEventListener('input',reset);
  async function readCatalog(path){
    const meta=await api(path+'?ref=main');
    const blob=meta.content?meta:await api('git/blobs/'+meta.sha);
    return {sha:meta.sha,catalog:JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(blob.content),c=>c.charCodeAt(0))))};
  }
  async function singlePreview(){
    const code=by('singleCode').value.trim().toUpperCase(),barcode=by('singleBarcode').value.trim();
    const selected=Array.from(by('selectedStores').querySelectorAll(':checked'),el=>el.value);
    const values=['singleWas','singleNow'].map(id=>by(id).value.trim());
    if(!code||!barcode||!selected.length||values.some(v=>v===''||!Number.isFinite(Number(v))||Number(v)<0))
      throw Error('Enter item code, barcode, both prices, and select at least one store.');
    const path='contents/stores/prices/store-edits.json';
    const {catalog,sha}=await readCatalog(path);
    const name=by('singleName').value.trim(), brand=by('singleBrand').value.trim();
    const barcodes=barcodeList(barcode);
    if (!barcodes.length) throw Error('Enter at least one barcode.');
    const updated=new Date().toISOString();
    const bases=new Map();
    for(const id of selected){
      const group=id==='4'?'outlet':id==='11'?'ajman':'all-stores';
      if(!bases.has(group)) bases.set(group,(await readCatalog('contents/stores/prices/'+group+'.json')).catalog.products);
      const base=bases.get(group).find(p=>p.code.toUpperCase()===code);
      catalog[id] ||= {};
      const previous=Object.hasOwn(catalog[id],code)?catalog[id][code]:{};
      const itemName=name || previous.name || base?.name;
      if(!itemName) throw Error('Enter Item Name for new item '+code);
      if(['__PROTO__','CONSTRUCTOR','PROTOTYPE'].includes(code)) throw Error('Invalid item code.');
      catalog[id][code]={...previous,name:itemName,brand:brand || previous.brand || base?.brand || '',
        barcodes:[...new Set([...(previous.barcodes || []),...barcodes])],was:Number(values[0]),now:Number(values[1]),updated};
    }
    const target=choices.filter(o=>selected.includes(o.value)).map(o=>o.text).join(', ');
    by('uploadInfo').textContent=code+' · Was AED '+values[0]+' · Now AED '+values[1]+' · '+target;
    pending={path,sha,catalog,target,single:true};by('publishPrices').disabled=false;
  }
  by('openPrices').onclick=()=>{stop();by('priceTarget').value=scope;by('unlockForm').hidden=false;by('editPanel').hidden=true;by('uploadPin').value='';by('pinStatus').textContent='';by('editMode').value='bulk';mode();dialog.showModal();by('uploadPin').focus();};
  dialog.oncancel=e=>{if(by('closePrices').disabled)e.preventDefault();};
  by('closePrices').onclick=()=>dialog.close();
  dialog.onclose=()=>{reset();by('priceToken').value='';by('priceFile').value='';by('singleFields').querySelectorAll('input').forEach(el=>{if(el.type==='checkbox')el.checked=false;else el.value='';});};
  for(const id of ['priceTarget','priceFile','priceToken']) by(id).addEventListener('input',reset);
  by('previewPrices').onclick=async()=>{
    reset();busy(true);
    try {
      if(by('editPanel').hidden)throw Error('Unlock first.');
      if(by('editMode').value==='single'){await singlePreview();return;}
      const file=by('priceFile').files[0],target=by('priceTarget').value;
      if(!file || !by('priceToken').value.trim()) throw Error('Choose an Excel file and enter your GitHub token.');
      const rows=await readExcel(await file.arrayBuffer());
      const path='contents/stores/prices/'+target+'.json';
      const meta=await api(path+'?ref=main');
      const blob=meta.content?meta:await api('git/blobs/'+meta.sha);
      const bytes=Uint8Array.from(atob(blob.content),c=>c.charCodeAt(0));
      const catalog=JSON.parse(new TextDecoder().decode(bytes));
      const count=mergePrices(rows,catalog,target);
      by('uploadInfo').textContent=names[target]+' · '+count+' item codes with price changes.';
      if(count){pending={path,sha:meta.sha,catalog,target};by('publishPrices').disabled=false;}
    } catch(error){by('uploadInfo').textContent=error.message;} finally{busy(false);}
  };
  by('publishPrices').onclick=async()=>{
    if(!pending)return;
    const {path,sha,catalog,target,single}=pending;
    reset();busy(true);
    try {
      if(!single)catalog.updated=new Date().toISOString();
      await api(path,{method:'PUT',body:JSON.stringify({message:'Update '+(single?target:names[target])+' prices',branch:'main',sha,content:base64(new TextEncoder().encode(JSON.stringify(catalog)))})});
      by('uploadInfo').textContent='Published to GitHub. Tap Sync prices after Pages deployment finishes.';
      by('priceToken').value='';
    }catch(error){by('uploadInfo').textContent=error.message+' Preview again before retrying.';}finally{busy(false);}
  };
})();
