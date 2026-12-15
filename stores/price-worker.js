importScripts('xlsx.full.min.js');
self.onmessage = ({data}) => {
  try {
    const book = XLSX.read(data, {type:'array'});
    if (book.SheetNames.length !== 1) throw Error('Choose a workbook with one worksheet.');
    const sheet = book.Sheets[book.SheetNames[0]];
    self.postMessage({rows:XLSX.utils.sheet_to_json(sheet,{header:1,raw:true,defval:''})});
  } catch (error) { self.postMessage({error:error.message}); }
};
