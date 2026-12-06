import {Unzip,UnzipInflate} from 'fflate';
export function* csv(text){
 let values=[],value='',quoted=false,header;
 for(let i=0;i<=text.length;i++){
  const c=text[i]??'\n';
  if(c==='"'){if(quoted&&text[i+1]==='"'){value+='"';i++;}else quoted=!quoted;}
  else if(!quoted&&(c===','||c==='\n')){values.push(value.replace(/\r$/,''));value='';if(c==='\n'){if(!header)header=values.map(x=>x.replace(/^\uFEFF/,''));else if(values.length===header.length)yield Object.fromEntries(header.map((h,j)=>[h,values[j]]));values=[];}}
  else value+=c;
 }
}
// Large calendars and stop times are consumed incrementally, never retained in full.
export function visitZipCsv(bytes,name,consume,{limit=512*1024*1024,chunkSize=65536}={}){
 let found=false,finished=false,size=0,record='',quoted=false,pendingQuote=false;
 let header;const decoder=new TextDecoder();
 const emit=()=>{if(record.length){const rows=[...csv((header?header+'\n':'')+record+'\n')];if(!header)header=record.replace(/^\uFEFF/,'');else if(rows.length===1)consume(rows[0]);else throw Error('Ongeldige CSV-regel');}record='';};
 const push=text=>{for(const ch of text){
  if(pendingQuote){pendingQuote=false;if(ch==='"'){record+=ch;continue;}quoted=false;}
  if(ch==='"'){record+=ch;if(quoted)pendingQuote=true;else quoted=true;}
  else if(ch==='\n'&&!quoted)emit();else record+=ch;
  if(record.length>65536)throw Error('CSV-regel te groot');
 }};
 const zip=new Unzip(file=>{if(file.name!==name)return;if(found)throw Error('Dubbel GTFS-bestand');found=true;
  if(file.originalSize>limit)throw Error('GTFS-bestand te groot');
  file.ondata=(error,data,final)=>{if(error)throw error;size+=data.length;if(size>limit)throw Error('GTFS-bestand te groot');push(decoder.decode(data,{stream:!final}));if(final){if(quoted&&!pendingQuote)throw Error('Onvolledige CSV');emit();finished=true;}};file.start();
 });zip.register(UnzipInflate);
 for(let i=0;i<bytes.length;i+=chunkSize)zip.push(bytes.subarray(i,i+chunkSize),i+chunkSize>=bytes.length);
 if(!found||!finished)throw Error('GTFS-bestand ontbreekt');
}
