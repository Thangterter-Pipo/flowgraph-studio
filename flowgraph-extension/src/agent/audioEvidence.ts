/**
 * Conservative, local-only audio signal evidence for an uncompressed PCM WAV.
 * A speech recognizer is NOT implemented here. A stable high-purity tone can be
 * reported using actual sample measurements even if the gateway lacks audio input.
 */
export function inspectWavTone(arrayBuffer:ArrayBuffer):string|undefined {
  const view=new DataView(arrayBuffer);
  if(view.byteLength<44) return;
  const tag=(p:number)=>String.fromCharCode(
    view.getUint8(p),view.getUint8(p+1),view.getUint8(p+2),view.getUint8(p+3));
  if(tag(0)!=='RIFF'||tag(8)!=='WAVE')return;
  let fmt:{channels:number;rate:number;blockAlign:number;bits:number}|undefined;
  let dataOffset=0,dataLength=0;
  for(let p=12;p+8<=view.byteLength;) {
    const len=view.getUint32(p+4,true),start=p+8;
    if(start+len>view.byteLength)return;
    if(tag(p)==='fmt '&&len>=16&&view.getUint16(start,true)===1){
      fmt={channels:view.getUint16(start+2,true),rate:view.getUint32(start+4,true),
        blockAlign:view.getUint16(start+12,true),bits:view.getUint16(start+14,true)};
    }else if(tag(p)==='data'){dataOffset=start;dataLength=len;}
    p=start+len+(len%2);
  }
  if(!fmt||!dataLength||fmt.bits!==16||!([1,2].includes(fmt.channels))
    ||fmt.blockAlign!==fmt.channels*2||fmt.rate<8000||fmt.rate>96000)return;
  const duration=dataLength/fmt.blockAlign/fmt.rate;
  const frames=Math.floor(dataLength/fmt.blockAlign);
  return detectStableTone(duration,fmt.rate,frames,index=>{
    let value=0;
    for(let c=0;c<fmt.channels;c++)
      value+=view.getInt16(dataOffset+index*fmt.blockAlign+c*2,true)/32768;
    return value/fmt.channels;
  },'WAV');
}

export function inspectDecodedTone(samples:Float32Array,rate:number,duration:number,
  label:'MP3'|'WAV'='MP3'):string|undefined {
  return detectStableTone(duration,rate,samples.length,index=>samples[index],label);
}

function detectStableTone(duration:number,rate:number,frames:number,
  sample:(index:number)=>number,label:'MP3'|'WAV'):string|undefined {
  if(!Number.isFinite(duration)||duration<0.4||duration>90||rate<8000||rate>96000)return;
  const window=Math.min(Math.round(rate*0.2),Math.floor(frames/4));
  if(window<800)return;
  const readings:{frequency:number;purity:number;rms:number}[]=[];
  for(const fraction of [0.15,0.5,0.85]){
    const start=Math.max(0,Math.min(frames-window,Math.floor(frames*fraction-window/2)));
    let energy=0,prev=sample(start);
    const crossings:number[]=[];
    const data=new Float32Array(window);
    for(let i=0;i<window;i++){
      const value=sample(start+i);data[i]=value;energy+=value*value;
      if(i>0&&prev<=0&&value>0){
        const interpolated=(i-1)+(-prev)/(value-prev);
        crossings.push(interpolated);
      }
      prev=value;
    }
    const rms=Math.sqrt(energy/window);
    if(crossings.length<15)return;
    // Fractional rising-crossing interpolation avoids a 5 Hz DFT bin error
    // for 0.2s windows at 44.1kHz when the window starts mid-wave.
    const frequency=(crossings.length-1)*rate/(crossings[crossings.length-1]-crossings[0]);
    if(rms<0.018||frequency<80||frequency>2000)return;
    const step=2*Math.PI*frequency/rate;
    let cos=0,sin=0;
    for(let i=0;i<window;i++){cos+=data[i]*Math.cos(step*i);sin+=data[i]*Math.sin(step*i);}
    const purity=2*(cos*cos+sin*sin)/(window*energy);
    if(purity<0.70)return;
    readings.push({frequency,purity,rms});
  }
  const min=Math.min(...readings.map(x=>x.frequency));
  const max=Math.max(...readings.map(x=>x.frequency));
  const avg=readings.reduce((sum,x)=>sum+x.frequency,0)/readings.length;
  if(max-min>Math.max(10,avg*0.045))return;
  return 'DỮ LIỆU ĐO TỪ PCM (trình duyệt, không phải mô hình nghe audio): '
    +label+' '+duration.toFixed(2)+' giây; 3 cửa sổ sóng đều cho thấy '
    +'tín hiệu đơn âm tuần hoàn ổn định khoảng '+Math.round(avg)
    +' Hz (độ tập trung phổ cao). Có thể mô tả đây là tiếng bíp/tone đều, '
    +'KHÔNG có bằng chứng về lời nói. Không suy ra phiên âm, nhạc hay '
    +'chi tiết âm thanh khác từ phép đo này.';
}
