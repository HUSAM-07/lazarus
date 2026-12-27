// Reversible column coding before gzip. Keep the six integer fields, order,
// name table and half-metre units of the downloadable ODbL source unchanged.
export function transformAtlas(buffer:ArrayBuffer, decode:boolean){
  const [magic,links,plots,names]=new Uint32Array(buffer,0,4);
  if(magic!==0x31425844||16+12*(links+plots)+names!==buffer.byteLength)throw Error("Dubai survey header");
  const copy=buffer.slice(0);
  const words=new Uint16Array(decode?copy:buffer,16,(links+plots)*6);
  const bytes=new Uint8Array(decode?buffer:copy,16);
  let start=0;
  for(const count of [links,plots]){
    for(let field=0;field<6;field++){
      let prev=0;
      const plane=12*start+field*count*2;
      for(let j=0;j<count;j++){
        const k=(start+j)*6+field;
        const base=field<2?prev:start===0&&field<4?words[k-2]:0;
        if(decode)words[k]=base+(bytes[plane+j]|bytes[plane+j+count]<<8);
        else {
          const delta=words[k]-base;
          bytes[plane+j]=delta;
          bytes[plane+j+count]=delta>>8;
        }
        prev=words[k];
      }
    }
    start+=count;
  }
  return copy;
}
