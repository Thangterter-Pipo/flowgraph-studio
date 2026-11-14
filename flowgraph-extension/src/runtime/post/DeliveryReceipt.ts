import type {DeliveryFormat} from './DeliveryFormat';
import type {LoudnessReading} from './MasterLoudness';
export interface DeliveryReceipt {
 deliveryId:string;projectId:string;format:DeliveryFormat;requestedFormat:DeliveryFormat;
 filename:string;duration:number;resolution:{width:number;height:number};fps:number;
 audioProfile:{codec:'aac'|'opus';channels:2;sampleRate:48000;normalization?:LoudnessReading;targetMet?:boolean};
 sha256:string;exportedAt:number;blobStorageKey:string;bytes:number;
}
export function makeDeliveryReceipt(input:Omit<DeliveryReceipt,'deliveryId'|'exportedAt'|'filename'>):DeliveryReceipt{
 const {format,blobStorageKey,projectId,sha256,duration,resolution,fps,bytes}=input;
 if(!projectId||!blobStorageKey.startsWith('stitch-idb:')||!['mp4','webm'].includes(format)||!['mp4','webm'].includes(input.requestedFormat)||!/^([a-f0-9]{64})$/.test(sha256)||!Number.isFinite(duration)||duration<=0||![24,25,30,60].includes(fps)||![resolution.width,resolution.height,bytes].every(n=>Number.isSafeInteger(n)&&n>0)||input.audioProfile.codec!==(format==='mp4'?'aac':'opus'))throw Error('DELIVERY_RECEIPT_INVALID');
 const deliveryId=crypto.randomUUID();
 return {...input,deliveryId,exportedAt:Date.now(),filename:'FlowGraph-master-'+deliveryId.slice(0,8)+'.'+format};
}
