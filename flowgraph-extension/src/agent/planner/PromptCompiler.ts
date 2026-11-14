import { requireOk } from './workflowIntentParser';
export function canonical(parts:(string|undefined)[]):string{
 const p=parts.filter(Boolean).join(' ').normalize('NFC').replace(/\s+/g,' ').trim();
 requireOk(p.length>0&&p.length<=1150,'PROMPT_BUDGET_EXCEEDED: shorten action or descriptors without removing identity constraints');
 return p;
}
