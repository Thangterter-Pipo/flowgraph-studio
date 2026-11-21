export const videoIntentSchema = {
 type:'object',additionalProperties:false,required:['genre','durationSeconds','aspectRatio','entities','shots'],
 properties:{
 genre:{type:'string'},durationSeconds:{type:'number',minimum:1,maximum:180},
 aspectRatio:{type:'string',enum:['9:16','16:9','1:1']},fps:{type:'number',enum:[24,25,30,60]},
 style:{type:'string'},serviceTier:{type:'string',enum:['SERVICE_TIER_ENTRY','SERVICE_TIER_INTERMEDIATE','SERVICE_TIER_ADVANCED']},
 entities:{type:'array',maxItems:12,items:{type:'object',additionalProperties:false,required:['id','description','consistency'],properties:{
 id:{type:'string'},description:{type:'string'},consistency:{type:'string',enum:['strict','flexible','off']},referenceNodeId:{type:'string',minLength:1,maxLength:128,description:'Optional. Use an exact current graph IMAGE node ID only: verified successful image or an explicitly selected idle single-image T2I with valid prompt dependency (append only). Omit when absent. Never guess. A generated identity anchor will be planned when needed.'}}}},
 shots:{type:'array',minItems:1,maxItems:24,items:{type:'object',additionalProperties:false,required:['id','action','durationSeconds','entityIds','boundary'],properties:{
 id:{type:'string'},action:{type:'string'},camera:{type:'string'},audio:{type:'string'},durationSeconds:{type:'number',minimum:1,maximum:15},entityIds:{type:'array',items:{type:'string'}},
 boundary:{type:'string',enum:['initial','hard_cut','match_cut','cut_on_action','beat_cut','whip_pan','continuous','morph','crossfade']},startFrame:{type:'string'},endFrame:{type:'string'},strategy:{type:'string',enum:['auto','reference','keyframe_i2v']}}}},
 crossfadeSeconds:{type:'number',minimum:0,maximum:2}
 }
} as const;
