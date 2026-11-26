export function canonical(v:unknown):string{
 if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
 if(v&&typeof v==='object')return '{'+Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>JSON.stringify(k)+':'+canonical(x)).join(',')+'}';
 return JSON.stringify(v)??'null';
}
interface JsonSchemaShape {
 type?: string | string[];
 enum?: unknown[];
 maxItems?: number;
 minItems?: number;
 items?: unknown;
 properties?: Record<string, unknown>;
 required?: string[];
 additionalProperties?: boolean;
 maxLength?: number;
 minLength?: number;
 minimum?: number;
 maximum?: number;
}
/** Supported subset of the registry's JSON Schema. Config semantics are checked by scenario assertions. */
export function validateSchema(value:unknown,schema:unknown,path='$'):string[]{
 if(!schema||typeof schema!=='object')return [path+':schema'];
 const s=schema as JsonSchemaShape;
 const errors:string[]=[];
 const matches=(t:string)=>t==='object'?value!==null&&typeof value==='object'&&!Array.isArray(value):t==='array'?Array.isArray(value):t==='integer'?Number.isInteger(value):t==='number'?typeof value==='number'&&Number.isFinite(value):t==='null'?value===null:typeof value===t;
 if(s.type&&!(Array.isArray(s.type)?s.type:[s.type]).some(matches))return [path+':type'];
 if(s.enum&&!s.enum.some((x:unknown)=>canonical(x)===canonical(value)))errors.push(path+':enum');
 if(Array.isArray(value)){if(s.maxItems!==undefined&&value.length>s.maxItems)errors.push(path+':maxItems');if(s.minItems!==undefined&&value.length<s.minItems)errors.push(path+':minItems');if(s.items)value.forEach((v,i)=>errors.push(...validateSchema(v,s.items,path+'['+i+']')));}
 else if(value&&typeof value==='object'){const props=s.properties||{};for(const k of s.required||[])if(!Object.hasOwn(value,k))errors.push(path+'.'+k+':required');for(const [k,v] of Object.entries(value)){if(Object.hasOwn(props,k))errors.push(...validateSchema(v,props[k],path+'.'+k));else if(s.additionalProperties===false)errors.push(path+'.'+k+':unknown');}}
 if(typeof value==='string'&&((s.maxLength!==undefined&&value.length>s.maxLength)||(s.minLength!==undefined&&value.length<s.minLength)))errors.push(path+':length');
 if(typeof value==='number'&&((s.minimum!==undefined&&value<s.minimum)||(s.maximum!==undefined&&value>s.maximum)))errors.push(path+':range');
 return errors;
}
