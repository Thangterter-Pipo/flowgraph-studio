export const SKILL_IDS = [
  'intent-analysis',
  'screenwriting',
  'storytelling',
  'character-consistency',
  'shot-planning',
  'cinematography',
  'motion-continuity',
  'prompt-engineering',
  'model-selection',
  'transition-planning',
  'audio-design',
  'master-delivery',
  'workflow-planning',
  'graph-compilation',
  'graph-validation',
  'quality-control',
  'error-diagnosis',
  'self-healing',
] as const;

/** Mirrors HANDBOOK_SECTION_IDS in src/agent/knowledge/productionHandbook.ts (parity-tested). */
export const HANDBOOK_SECTION_IDS = [
  'director-directive',
  'sources-trust',
  'capability-snapshot',
  'credits',
  'policy-region',
  'pipeline-gates',
  'brief-genre',
  'action-budget',
  'reference-bible',
  'prompt-templates',
  'workflow-guardrails',
  'failure-taxonomy',
  'visual-qc',
  'selective-repair',
  'assembly-delivery',
  'case-study-cooking',
  'benchmark-tests',
  'output-contract',
] as const;

export interface McpToolAnnotations {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface JsonSchemaNode {
  type?: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean';
  description?: string;
  enum?: readonly (string | number)[];
  anyOf?: readonly JsonSchemaNode[];
  properties?: Record<string, JsonSchemaNode>;
  required?: string[];
  additionalProperties?: boolean;
  items?: JsonSchemaNode;
  minItems?: number;
  maxItems?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  minimum?: number;
  maximum?: number;
}

export interface JsonObjectSchema {
  type: 'object';
  properties: Record<string, JsonSchemaNode>;
  required?: string[];
  additionalProperties?: boolean;
}

export type StudioToolCategory = 'master' | 'qc' | 'bible' | 'graph' | 'render';

export interface StudioCatalogEntry {
  name: string;
  title: string;
  category: StudioToolCategory;
  description: string;
  annotations: McpToolAnnotations;
  parameters: JsonObjectSchema;
}

export function formatMcpDoc(parts: {
  what: string;
  when: string;
  params: string;
  returns: string;
}): string {
  return [
    `What it does: ${parts.what}`,
    `When to call: ${parts.when}`,
    `Parameters: ${parts.params}`,
    `Returns: ${parts.returns}`,
  ].join('\n');
}

const EMPTY_OBJECT_PARAMS: JsonObjectSchema = {
  type: 'object',
  properties: {},
  additionalProperties: false,
};

const STORY_COMPONENT_ENUM_NOTE =
  'Valid Universal Story DNA component keys: theme, genre, characters, roles, traits, world, setting, time, initial_state, motivation, goal, trigger, actions, objects, interactions, obstacles, turning_points, climax, outcome, final_state.';

const OBJECT_LEDGER_ENTRY_SCHEMA: JsonSchemaNode = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'label', 'identity', 'location', 'processingState'],
  properties: {
    id: { type: 'string', minLength: 1, maxLength: 100 },
    label: { type: 'string', minLength: 1, maxLength: 200 },
    identity: { type: 'string', minLength: 1, maxLength: 300 },
    location: { type: 'string', minLength: 1, maxLength: 240 },
    processingState: { type: 'string', minLength: 1, maxLength: 240 },
    container: { type: 'string', maxLength: 200 },
    quantity: { anyOf: [{ type: 'number', minimum: 0, maximum: 100000 }, { type: 'string', enum: ['unverified'] }] },
    unit: { type: 'string', maxLength: 160 },
    shape: { type: 'string', maxLength: 160 },
    material: { type: 'string', maxLength: 160 },
    color: { type: 'string', maxLength: 160 },
    ownership: { type: 'string', maxLength: 160 },
    visibility: { type: 'string', enum: ['visible', 'occluded', 'offscreen'] },
    orientation: { type: 'string', maxLength: 160 },
    relationships: { type: 'array', maxItems: 24, items: { type: 'string', maxLength: 240 } },
    reservedPortion: {
      anyOf: [
        { type: 'string', maxLength: 300 },
        {
          type: 'object',
          additionalProperties: false,
          required: ['quantity', 'location', 'processingState'],
          properties: {
            quantity: { anyOf: [{ type: 'number', minimum: 0, maximum: 100000 }, { type: 'string', enum: ['unverified'] }] },
            unit: { type: 'string', maxLength: 80 },
            location: { type: 'string', minLength: 1, maxLength: 200 },
            container: { type: 'string', maxLength: 200 },
            processingState: { type: 'string', minLength: 1, maxLength: 200 },
            reason: { type: 'string', maxLength: 300 },
          },
        },
      ],
    },
    allowedTransformations: { type: 'array', maxItems: 32, items: { type: 'string', maxLength: 200 } },
    monotonic: { type: 'boolean' },
  },
};

const OBJECT_TRANSITION_SCHEMA: JsonSchemaNode = {
  type: 'object',
  additionalProperties: false,
  required: ['objectId', 'fromState', 'toState'],
  properties: {
    shotId: { type: 'string', maxLength: 80 },
    objectId: { type: 'string', minLength: 1, maxLength: 100 },
    fromState: { type: 'string', minLength: 1, maxLength: 240 },
    toState: { type: 'string', minLength: 1, maxLength: 240 },
    sourceContainer: { type: 'string', maxLength: 200 },
    destinationContainer: { type: 'string', maxLength: 200 },
    toLocation: { type: 'string', maxLength: 240 },
    toVisibility: { type: 'string', enum: ['visible', 'occluded', 'offscreen'] },
    sourceQuantityDelta: { type: 'number' },
    destinationQuantityDelta: { type: 'number' },
    pieceCountDelta: { type: 'number' },
    transformationReason: { type: 'string', maxLength: 300 },
    visuallyVerifiable: { type: 'boolean' },
    observedSourceRemaining: { type: 'number' },
    observedDestinationQuantity: { type: 'number' },
    coexistingWholeObserved: { type: 'boolean' },
    usesReservedPortion: { type: 'boolean' },
  },
};

const SCREENPLAY_OBJECT_LEDGER_SCHEMA: JsonSchemaNode = {
  type: 'object',
  additionalProperties: false,
  required: ['initialObjects'],
  description: 'Optional ObjectStateLedger ({ initialObjects, transitions?, shots? }). Each initialObjects entry requires id, label, identity, location, processingState.',
  properties: {
    initialObjects: { type: 'array', maxItems: 80, items: OBJECT_LEDGER_ENTRY_SCHEMA },
    transitions: { type: 'array', maxItems: 200, items: OBJECT_TRANSITION_SCHEMA },
    shots: {
      type: 'array',
      maxItems: 48,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['shotId', 'transitions'],
        properties: {
          shotId: { type: 'string', minLength: 1, maxLength: 80 },
          transitions: { type: 'array', maxItems: 48, items: OBJECT_TRANSITION_SCHEMA },
          observedAfterShot: {
            type: 'array',
            maxItems: 80,
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['objectId'],
              properties: {
                objectId: { type: 'string', minLength: 1, maxLength: 100 },
                location: { type: 'string', maxLength: 240 },
                container: { type: 'string', maxLength: 200 },
                quantity: { anyOf: [{ type: 'number', minimum: 0, maximum: 100000 }, { type: 'string', enum: ['unverified'] }] },
                processingState: { type: 'string', maxLength: 240 },
                coexistingStatesObserved: { type: 'array', maxItems: 16, items: { type: 'string', maxLength: 200 } },
              },
            },
          },
        },
      },
    },
  },
};

const GENRE_POLICY_JSON_SCHEMA: JsonSchemaNode = {
  type: 'object',
  additionalProperties: false,
  properties: {
    genreAllowsEllipsis: { type: 'boolean' },
    strictPhysicalProcess: { type: 'boolean' },
    modelFamily: { type: 'string', enum: ['veo', 'omni', 'auto'] },
    empiricalPriors: { type: 'object' },
  },
};

const OBJECT_LEDGER_JSON_SCHEMA: JsonSchemaNode = {
  description:
    'Optional ObjectStateLedger ({ initialObjects, transitions?, shots? }) or array of ObjectLedgerEntry objects for state conservation and start-keyframe containment.',
  anyOf: [
    { type: 'object' },
    { type: 'array', maxItems: 64, items: { type: 'object' } },
  ],
};

// Mirror AtomicActionSpec runtime validation: these are not ActionBeat objects.
const ATOMIC_ACTION_JSON_SCHEMA: JsonSchemaNode = {
  type: 'object', additionalProperties: false,
  required: ['actionId', 'verbClass', 'actor', 'targetObject', 'initialState', 'intermediateStates', 'finalState', 'requiredRepetitions', 'requiredVisibleEvidence'],
  properties: {
    actionId: { type: 'string', minLength: 1, maxLength: 100 },
    shotId: { type: 'string', minLength: 1, maxLength: 80, description: 'Required on top-level actions to bind to intent.shots[].id; omit only inside a shot.' },
    verbClass: { type: 'string', enum: ['grasp_align','cut_slice_cycle','pour_stream','transfer_object','fold_crease','stir_mix_cycle','simmer_cook','plate_place','camera_move','emotional_reaction','dialogue_turn','generic'] },
    actor: { type: 'string', minLength: 1, maxLength: 160 },
    targetObject: { type: 'string', minLength: 1, maxLength: 200 },
    tool: { type: 'string', minLength: 1, maxLength: 160 },
    sourceContainer: { type: 'string', minLength: 1, maxLength: 200 },
    destinationContainer: { type: 'string', minLength: 1, maxLength: 200 },
    initialState: { type: 'string', minLength: 1, maxLength: 300 },
    intermediateStates: { type: 'array', maxItems: 24, items: { type: 'string', minLength: 1, maxLength: 300 } },
    finalState: { type: 'string', minLength: 1, maxLength: 300 },
    requiredRepetitions: { type: 'integer', minimum: 1, maximum: 200 },
    requiredVisibleEvidence: { type: 'array', maxItems: 24, items: { type: 'string', minLength: 1, maxLength: 300 } },
    dependencies: { type: 'array', maxItems: 24, items: { type: 'string', minLength: 1, maxLength: 300 } },
    prohibitedTransformations: { type: 'array', maxItems: 24, items: { type: 'string', minLength: 1, maxLength: 300 } },
    setupSeconds: { type: 'number', minimum: 0, maximum: 30 },
    secondsPerRepetition: { type: 'number', minimum: 0.000001, maximum: 30 },
    transitionSeconds: { type: 'number', minimum: 0, maximum: 30 },
    resultHoldSeconds: { type: 'number', minimum: 0, maximum: 30 },
    estimatedMinimumDuration: { type: 'number', minimum: 0, maximum: 120 },
    realWorldDurationSeconds: { type: 'number', minimum: 0, maximum: 86400 },
  },
};

export const VIDEO_INTENT_JSON_SCHEMA: JsonSchemaNode = {
  type: 'object',
  additionalProperties: false,
  required: ['genre', 'durationSeconds', 'aspectRatio', 'entities', 'shots'],
  description: 'Complete structured video intent with entities and shots.',
  properties: {
    genre: { type: 'string', minLength: 1, description: 'Video genre/theme (e.g., "sci-fi short", "cooking asmr").' },
    genreId: {
      type: 'string',
      maxLength: 80,
      description: 'Optional canonical 23-genre ID (e.g., "cooking", "asmr", "process_manufacturing", "cinematic_story").',
    },
    durationSeconds: { type: 'number', minimum: 1, maximum: 180, description: 'Target total runtime (1..180 seconds). MUST equal sum of shot durations minus crossfadeSeconds times crossfade count (default 0.5s per crossfade). Preserve explicitly requested runtime; do not guess arithmetic.' },
    aspectRatio: { type: 'string', enum: ['9:16', '16:9', '1:1'], description: 'Target frame aspect ratio.' },
    fps: { type: 'number', enum: [24, 25, 30, 60] },
    style: { type: 'string', maxLength: 500, description: 'Visual style anchor across all shots. Prefer <=200 concise characters; avoid repeating mediumLock or shot descriptors.' },
    mediumLock: {
      type: 'string',
      maxLength: 200,
      description: 'Optional locked visual medium propagated across anchors, keyframes, and shots (e.g., "3D anime").',
    },
    hardConstraints: {
      type: 'array',
      maxItems: 32,
      items: { type: 'string', minLength: 1, maxLength: 300 },
      description: 'Immutable user brief hard constraints propagated across all compiled prompts.',
    },
    serviceTier: { type: 'string', enum: ['SERVICE_TIER_ENTRY', 'SERVICE_TIER_INTERMEDIATE', 'SERVICE_TIER_ADVANCED'] },
    qualityTarget: { type: 'string', enum: ['draft', 'standard', 'master'] },
    enhancePrompts: {
      type: 'boolean',
      description: 'When true, inserts a Gemini Enhance (kind="gemini") node between each shot Prompt and its video node (Prompt -> Gemini Enhance -> Video). Use when the user asks to enhance prompts with Gemini Enhance.',
    },
    enhanceStyle: {
      type: 'string',
      maxLength: 80,
      description: 'Optional style preset for Gemini Enhance nodes (e.g., "Cinematic", "Anime", "Commercial", "Documentary"; default "Cinematic").',
    },
    atomicActions: {
      type: 'array',
      maxItems: 64,
      items: ATOMIC_ACTION_JSON_SCHEMA,
      description: 'Optional atomic physical action specifications with calibrated timing budgets. Do not use ActionBeat shape here.',
    },
    objectLedger: OBJECT_LEDGER_JSON_SCHEMA,
    entities: {
      type: 'array',
      maxItems: 12,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'description', 'consistency'],
        properties: {
          id: { type: 'string', minLength: 1, maxLength: 40, pattern: '^[A-Za-z][A-Za-z0-9_-]{0,39}$', description: 'Unique stable ASCII entity identifier (e.g., hero_alice).' },
          description: { type: 'string', minLength: 1, maxLength: 650, description: 'Visual identity summary of the character, prop, or subject.' },
          consistency: {
            type: 'string',
            enum: ['strict', 'flexible', 'off'],
            description: 'strict for unchanged recurring characters/hero products; flexible/off for transforming subjects or B-roll.',
          },
          voice: {
            type: 'string',
            maxLength: 300,
            description: 'Optional Voice Bible profile (accent, age, gender, timbre, cadence) for Veo/Omni lip-sync.',
          },
          dna: {
            type: 'object',
            additionalProperties: false,
            description: 'Structured Character/Prop DNA object for Stage-1 Look-Dev: optional string fields only, <=300 characters each (prefer one short phrase per field, around 20-60 characters); omit unused fields. Example: {"face":"orange tabby, green eyes","wardrobe":"red apron"}.',
            properties: {
              ageGender: { type: 'string', maxLength: 300 },
              face: { type: 'string', maxLength: 300 },
              hair: { type: 'string', maxLength: 300 },
              wardrobe: { type: 'string', maxLength: 300 },
              proportions: { type: 'string', maxLength: 300 },
              accessories: { type: 'string', maxLength: 300 },
              personality: { type: 'string', maxLength: 300 },
              forbiddenDrift: { type: 'string', maxLength: 300 },
            },
          },
          anchorMode: {
            type: 'string',
            enum: ['auto', 'single_hero', 'dna_sheet', 'dna_sheet_to_hero'],
            description: 'Look-Dev anchor pipeline strategy for recurring entities.',
          },
          referenceNodeId: {
            type: 'string',
            minLength: 1,
            maxLength: 128,
            description: 'Optional existing IMAGE node ID in current graph to reuse as anchor (never guess).',
          },
        },
      },
    },
    shots: {
      type: 'array',
      minItems: 1,
      maxItems: 24,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'action', 'durationSeconds', 'entityIds', 'boundary'],
        properties: {
          id: { type: 'string', minLength: 1, maxLength: 40, pattern: '^[A-Za-z][A-Za-z0-9_-]{0,39}$', description: 'Unique ASCII shot ID; reuse verbatim in screenplay.shots[].shotId (e.g., shot_01).' },
          action: { type: 'string', minLength: 1, maxLength: 850, description: 'Visual action happening during this shot; use screenplay actionBeats/atomicActions for detailed timing.' },
          camera: { type: 'string', description: 'Shot scale, lens perspective, and single controlled camera movement.' },
          lighting: { type: 'string', description: 'Lighting direction, atmosphere, and natural palette words.' },
          environment: { type: 'string', description: 'Spatial setting and recurring props in this shot.' },
          spatial: { type: 'string', maxLength: 400, description: 'Left/Center/Right blocking and prop cardinality lock.' },
          initialContainment: {
            type: 'string',
            maxLength: 600,
            description: 'Explicit affirmative container/surface placement for Stage-1 start keyframes.',
          },
          dialogue: { type: 'string', maxLength: 500, description: 'Verbatim spoken line(s) for Veo/Omni lip-sync.' },
          speakerIds: { type: 'array', items: { type: 'string' }, description: 'Subset of entityIds speaking in this shot.' },
          audio: { type: 'string', description: 'Diegetic SFX, Foley, or ambience cue.' },
          durationSeconds: { type: 'number', minimum: 1, maximum: 15, description: 'Shot duration in seconds (1..15).' },
          entityIds: { type: 'array', items: { type: 'string' }, description: 'Entity IDs appearing in this shot.' },
          boundary: {
            type: 'string',
            enum: ['initial', 'hard_cut', 'match_cut', 'cut_on_action', 'beat_cut', 'whip_pan', 'continuous', 'extend', 'morph', 'crossfade'],
            description: 'Transition from previous shot ("initial" for first shot). Crossfade is all-or-none across shots[1..]: every later shot must use crossfade or none may use it (MIXED_CROSSFADE_UNSUPPORTED).',
          },
          startFrame: { type: 'string', description: 'Required visual description when boundary="morph".' },
          endFrame: { type: 'string', description: 'Required visual description when boundary="morph".' },
          strategy: { type: 'string', enum: ['auto', 't2v', 'keyframe_i2v', 'reference'], description: 'Generation strategy per shot.' },
          promptRole: {
            type: 'string',
            enum: ['image', 'video', 'reference', 'start_frame', 'end_frame', 'repair'],
            description: 'Optional compiled prompt role override.',
          },
          mediumLock: { type: 'string', maxLength: 200, description: 'Optional shot-level visual medium lock.' },
          enhancePrompt: { type: 'boolean', description: 'Optional per-shot override to insert a Gemini Enhance node between this shot prompt and its video node.' },
          hardConstraints: {
            type: 'array',
            maxItems: 24,
            items: { type: 'string', minLength: 1, maxLength: 300 },
            description: 'Optional shot-level hard constraints.',
          },
          atomicActions: {
            type: 'array',
            maxItems: 24,
            items: ATOMIC_ACTION_JSON_SCHEMA,
            description: 'Optional shot-level AtomicActionSpec entries (not ActionBeat).',
          },
          objectLedger: OBJECT_LEDGER_JSON_SCHEMA,
        },
      },
    },
    crossfadeSeconds: { type: 'number', minimum: 0, maximum: 2 },
  },
};

const SCRIPT_FACTS_SCHEMA: JsonSchemaNode = {
  type: 'array',
  maxItems: 80,
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['key', 'value'],
    properties: {
      key: { type: 'string', minLength: 1, maxLength: 80, pattern: '^[A-Za-z][A-Za-z0-9_.-]{0,79}$' },
      value: { type: 'string', minLength: 1, maxLength: 600 },
      objectId: { type: 'string', minLength: 1, maxLength: 100 },
      container: { type: 'string', minLength: 1, maxLength: 200 },
      quantity: { anyOf: [{ type: 'number', minimum: 0, maximum: 100000 }, { type: 'string', enum: ['unverified'] }] },
    },
  },
};
export const STUDIO_TOOL_CATALOG: readonly StudioCatalogEntry[] = [
  // === Graph & Workflow Planning Tools (15) ===
  {
    name: 'plan_video_workflow',
    title: 'Plan Video Workflow',
    category: 'graph',
    description: formatMcpDoc({
      what: 'Compiles a structured multi-shot video intent into a validated FlowGraph DAG plan (and optionally commits + validates it in one atomic step when autoBuild=true, 0 credits).',
      when: 'Call directly when designing or building a video workflow. Pass autoBuild=true and buildMode="replace" (or "reconcile") for fast one-shot plan+build+validate when no formal screenplay audit is requested. Keep compiled prompts <=1150 chars (shot action <=400, entity description <=220, style <=200); include concise Character DNA strings (<=300 each) on strict recurring characters. Screenplay (version 1) is optional unless Story DNA or formal screenplay verification is requested.',
      params: 'intent (object): genre, optional genreId, durationSeconds, aspectRatio ("9:16"|"16:9"|"1:1"), optional mediumLock, hardConstraints[], entities[] (Character DNA/voice/consistency), shots[] (action, durationSeconds, entityIds, boundary, strategy, camera, audio, dialogue, speakerIds); optional autoBuild (boolean), buildMode ("reconcile"|"append"|"replace"), storyDnaId, screenplay, overrideIntentLock.',
      returns: 'JSON plan summary (planId, nodeCount, edgeCount, warnings, optimizerSummary; plus buildResult & validationResult when autoBuild=true succeeds).',
    }),
    annotations: { readOnlyHint: false, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: {
        intent: VIDEO_INTENT_JSON_SCHEMA,
        autoBuild: {
          type: 'boolean',
          description: 'When true and plan passes all checks (buildable=true, selfReviewRequired=false), immediately commits the compiled DAG to canvas and runs validate_graph in the same call (0 credits).',
        },
        buildMode: {
          type: 'string',
          enum: ['reconcile', 'append', 'replace'],
          description: 'Optional canvas commit mode used when autoBuild=true (default: replace on empty canvas, reconcile otherwise).',
        },
        storyDnaId: {type:'string',minLength:1,maxLength:128,description:'Saved Story DNA ID scoped to active project. Omit intent to compile a draft directly, or supply refined intent.'},
        overrideIntentLock: {
          type: 'boolean',
          description: 'Set true ONLY when the user explicitly overrides a previously locked CreativeBriefLock constraint.',
        },
        ignoreChatImages: {
          type: 'boolean',
          description: 'Set true ONLY when the user explicitly asked to ignore their attached chat/DOCX reference images and generate brand-new characters instead.',
        },
        screenplay: {type:'object',additionalProperties:false,required:['version','brief','audience','message','initialState','finalState','shots'],properties:{
          version:{type:'integer',enum:[1]},brief:{type:'string',minLength:1,maxLength:2000},audience:{type:'string',minLength:1,maxLength:600},message:{type:'string',minLength:1,maxLength:600},
          initialState:SCRIPT_FACTS_SCHEMA,finalState:SCRIPT_FACTS_SCHEMA,
          atomicActions:{type:'array',maxItems:64,items:ATOMIC_ACTION_JSON_SCHEMA},
          objectLedger:SCREENPLAY_OBJECT_LEDGER_SCHEMA,
          genrePolicy:GENRE_POLICY_JSON_SCHEMA,
          stitchTrimSeconds:{type:'number',minimum:0,maximum:5},
          shots:{type:'array',minItems:1,maxItems:24,items:{type:'object',additionalProperties:false,required:['shotId','sceneId','beatIds','purpose','preconditions','changes','acceptanceCriteria'],properties:{
            shotId:{type:'string'},sceneId:{type:'string'},beatIds:{type:'array',maxItems:24,items:{type:'string'}},purpose:{type:'string',maxLength:600},
            emotionalPurpose:{type:'string',maxLength:600},timeJump:{type:'string',maxLength:600,description:'Actual elapsed story-time jump only. Omit or use none for continuous action; never invent a jump on continuous/extend boundaries.'},
            initialContainment:{type:'string',maxLength:600},
            atomicActions:{type:'array',maxItems:24,items:ATOMIC_ACTION_JSON_SCHEMA},
            objectTransitions:{type:'array',maxItems:48,items:OBJECT_TRANSITION_SCHEMA},
            actionBeats:{type:'array',minItems:1,maxItems:12,description:'Sequential visible actions with separate setup, execution and end hold. For repeated cutting/handling, specify both repetitions and secondsPerRepetition; budget uses the greater of minimumSeconds and their product. Split overloaded shots; real waiting uses explicit timeline cuts.',items:{type:'object',additionalProperties:false,required:['action','minimumSeconds'],properties:{action:{type:'string',maxLength:240},minimumSeconds:{type:'number',minimum:0.25,maximum:15},repetitions:{type:'integer',minimum:1,maximum:100},secondsPerRepetition:{type:'number',minimum:0.25,maximum:15},verbClass:{type:'string',maxLength:80},setupSeconds:{type:'number',minimum:0,maximum:15},transitionSeconds:{type:'number',minimum:0,maximum:15},resultHoldSeconds:{type:'number',minimum:0,maximum:15}}}},
            visualStart:{type:'string',maxLength:240,description:'Visible starting state for still keyframe and motion prompt.'},
            visualEnd:{type:'string',maxLength:240,description:'Visible ending state for motion prompt.'},
            cinematography:{type:'object',additionalProperties:false,required:['scale','movement'],properties:{
              scale:{type:'string',enum:['extreme wide','wide','medium full','medium','medium close-up','close-up','extreme close-up','insert']},
              movement:{type:'string',enum:['static','pan','tilt','dolly in','dolly out','tracking','orbit','crane','handheld','zoom']},
              angle:{type:'string',maxLength:200},framing:{type:'string',maxLength:200},focus:{type:'string',maxLength:200},lighting:{type:'string',maxLength:200}
            }},
            preconditions:SCRIPT_FACTS_SCHEMA,
            changes:{type:'array',maxItems:40,items:{type:'object',additionalProperties:false,required:['key','before','after'],properties:{key:{type:'string',maxLength:80},before:{type:'string',maxLength:600},after:{type:'string',maxLength:600},objectId:{type:'string',maxLength:100},sourceContainer:{type:'string',maxLength:200},destinationContainer:{type:'string',maxLength:200},quantityDelta:{type:'number'}}}},
            acceptanceCriteria:{type:'array',minItems:1,maxItems:12,items:{type:'string',maxLength:600}}
          }}}
        }}
      },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'build_planned_video',
    title: 'Build Planned Video',
    category: 'graph',
    description: formatMcpDoc({
      what: 'Materializes a previously compiled planId from plan_video_workflow onto the live FlowGraph Studio canvas.',
      when: 'Call after screenplay quality is PASS (or legacy manual plan is UNVERIFIED). Resolve BLOCKED or REVIEW_REQUIRED first; run validate_graph afterwards. Never renders automatically.',
      params: 'planId (string, required) from plan_video_workflow; mode ("reconcile"|"append"|"replace", optional, default reconcile).',
      returns: 'JSON summary with applied nodes, edges, and validation result.',
    }),
    annotations: { destructiveHint: true, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: {
        planId: { type: 'string', minLength: 1, description: 'Plan ID returned by plan_video_workflow.' },
        mode: {
          type: 'string',
          enum: ['reconcile', 'append', 'replace'],
          description: 'replace replaces existing canvas; reconcile updates/cleans branch; append adds parallel branch.',
        },
      },
      required: ['planId'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_available_nodes',
    title: 'Get Available Nodes',
    category: 'graph',
    description: formatMcpDoc({
      what: 'Lists all FlowGraph Studio node types along with exact input/output handle names, runnable status, and default config keys.',
      when: 'Call before calling add_node or build_workflow manually so handle names and runnable node kinds are exact.',
      params: 'Takes no parameters.',
      returns: 'JSON array of supported node schemas with kind, handles, and config defaults.',
    }),
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    parameters: EMPTY_OBJECT_PARAMS,
  },
  {
    name: 'get_current_graph',
    title: 'Get Current Graph',
    category: 'graph',
    description: formatMcpDoc({
      what: 'Reads the current FlowGraph canvas snapshot including every node ID, kind, title, config, runtime status, and edge wiring.',
      when: 'Call to inspect existing workflow topology before updating nodes, diagnosing errors, or checking render readiness.',
      params: 'Takes no parameters.',
      returns: 'JSON object with nodes[] and edges[] currently present on the active project canvas.',
    }),
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    parameters: EMPTY_OBJECT_PARAMS,
  },
  {
    name: 'build_workflow',
    title: 'Build Workflow',
    category: 'graph',
    description: formatMcpDoc({
      what: 'Builds or reconciles multiple canvas nodes and connections atomically in one transaction without rendering.',
      when: 'Use when building custom node topologies manually (for standard multi-shot videos, prefer plan_video_workflow + build_planned_video).',
      params: 'nodes[] ({alias, kind, title?, config?, x?, y?}), edges[] ({source, sourceHandle, target, targetHandle}), optional mode ("reconcile"|"append"|"replace").',
      returns: 'JSON mapping aliases to created node IDs, edge count, and graph validation status.',
    }),
    annotations: { destructiveHint: true, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['reconcile', 'append', 'replace'] },
        nodes: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: true,
            properties: {
              alias: { type: 'string', minLength: 1 },
              kind: { type: 'string', minLength: 1 },
              title: { type: 'string' },
              config: { type: 'object' },
              x: { type: 'number' },
              y: { type: 'number' },
            },
            required: ['alias', 'kind'],
          },
        },
        edges: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: true,
            properties: {
              source: { type: 'string', minLength: 1 },
              sourceHandle: { type: 'string', minLength: 1 },
              target: { type: 'string', minLength: 1 },
              targetHandle: { type: 'string', minLength: 1 },
            },
            required: ['source', 'sourceHandle', 'target', 'targetHandle'],
          },
        },
      },
      required: ['nodes', 'edges'],
      additionalProperties: false,
    },
  },
  {
    name: 'add_node',
    title: 'Add Node',
    category: 'graph',
    description: formatMcpDoc({
      what: 'Adds a single runnable FlowGraph node onto the active canvas.',
      when: 'Use for small incremental additions to an existing graph.',
      params: 'kind (string, required — runnable FlowGraph node kind from get_available_nodes), optional title, x, y, and config object.',
      returns: 'JSON object containing success and newly created node metadata.',
    }),
    annotations: { destructiveHint: false, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: {
        kind: { type: 'string', minLength: 1, description: 'Supported runnable FlowGraph node kind from get_available_nodes.' },
        title: { type: 'string', description: 'Optional display title on canvas.' },
        x: { type: 'number' },
        y: { type: 'number' },
        config: { type: 'object' },
      },
      required: ['kind'],
    },
  },
  {
    name: 'import_chat_image',
    title: 'Import Chat Image',
    category: 'graph',
    description: formatMcpDoc({
      what: 'Imports a user-attached image from the Studio chat tray into IndexedDB and creates/populates an uploadImage node.',
      when: 'Call when the user attached reference image(s) inside Studio chat and asked to wire them into the workflow.',
      params: 'Optional attachmentId, 1-based index, title, targetNodeId, targetHandle, x, y.',
      returns: 'JSON object with local media reference and created/connected node IDs.',
    }),
    annotations: { destructiveHint: false, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: {
        attachmentId: { type: 'string' },
        index: { type: 'integer', minimum: 1 },
        title: { type: 'string' },
        targetNodeId: { type: 'string' },
        targetHandle: { type: 'string' },
        x: { type: 'number' },
        y: { type: 'number' },
      },
    },
  },
  {
    name: 'generate_reference_image',
    title: 'Generate Reference Image',
    category: 'graph',
    description: formatMcpDoc({
      what: 'Uses the configured reference image source: Google Flow builds prompt -> t2i (render pending); AI Gateway generates and optionally imports an uploadImage node.',
      when: 'Call for requested Stage-1 reference image generation, regardless of configured source. For build-only requests use the workflow planner instead.',
      params: 'prompt (string, required), optional title, aspectRatio ("16:9"|"9:16"|"1:1"), targetNodeId, targetHandle, x, y.',
      returns: 'JSON object with provider-specific node IDs and connection outcome; Google Flow returns requiresRender=true, not generated media.',
    }),
    annotations: { destructiveHint: false, openWorldHint: true },
    parameters: {
      type: 'object',
      properties: {
        prompt: { type: 'string', minLength: 1, description: 'Detailed full-bleed English image prompt (no frames/borders/watermarks).' },
        title: { type: 'string' },
        aspectRatio: { type: 'string', enum: ['16:9', '9:16', '1:1'] },
        targetNodeId: { type: 'string' },
        targetHandle: { type: 'string' },
        x: { type: 'number' },
        y: { type: 'number' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'update_node_config',
    title: 'Update Node Config',
    category: 'graph',
    description: formatMcpDoc({
      what: 'Updates the title or config key-value fields of an existing node on the canvas and invalidates downstream runtime receipts.',
      when: 'Call to edit prompts, model variants, aspect ratios, durations, or transition settings on an existing node.',
      params: 'nodeId (string, required), config (object, required), optional title and expectedPrompt guard.',
      returns: 'JSON confirmation with updated node ID, merged config fields, and invalidatedNodeIds.',
    }),
    annotations: { destructiveHint: false, idempotentHint: true, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: {
        nodeId: { type: 'string', minLength: 1 },
        title: { type: 'string' },
        expectedPrompt: { type: 'string' },
        config: { type: 'object' },
      },
      required: ['nodeId', 'config'],
    },
  },
  {
    name: 'connect_nodes',
    title: 'Connect Nodes',
    category: 'graph',
    description: formatMcpDoc({
      what: 'Creates a validated typed edge between an output handle of sourceNodeId and an input handle of targetNodeId.',
      when: 'Call after adding nodes manually to wire prompt/image/video data flow.',
      params: 'sourceNodeId, sourceHandle, targetNodeId, targetHandle (all required strings).',
      returns: 'JSON confirmation with created edge or port mismatch explanation.',
    }),
    annotations: { destructiveHint: false, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: {
        sourceNodeId: { type: 'string', minLength: 1 },
        sourceHandle: { type: 'string', minLength: 1 },
        targetNodeId: { type: 'string', minLength: 1 },
        targetHandle: { type: 'string', minLength: 1 },
      },
      required: ['sourceNodeId', 'sourceHandle', 'targetNodeId', 'targetHandle'],
    },
  },
  {
    name: 'disconnect_edge',
    title: 'Disconnect Edge',
    category: 'graph',
    description: formatMcpDoc({
      what: 'Removes an existing connection edge from the canvas by edgeId and invalidates downstream runtime state.',
      when: 'Call when rewiring connections between nodes.',
      params: 'edgeId (string, required) obtained from get_current_graph.',
      returns: 'JSON confirmation of removal.',
    }),
    annotations: { destructiveHint: true, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: { edgeId: { type: 'string', minLength: 1 } },
      required: ['edgeId'],
    },
  },
  {
    name: 'remove_node',
    title: 'Remove Node',
    category: 'graph',
    description: formatMcpDoc({
      what: 'Removes a node and all attached edges from the active canvas and invalidates downstream runtime state.',
      when: 'Call to delete redundant or broken nodes.',
      params: 'nodeId (string, required) obtained from get_current_graph.',
      returns: 'JSON confirmation of removed node.',
    }),
    annotations: { destructiveHint: true, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: { nodeId: { type: 'string', minLength: 1 } },
      required: ['nodeId'],
    },
  },
  {
    name: 'clear_canvas',
    title: 'Clear Canvas',
    category: 'graph',
    description: formatMcpDoc({
      what: 'Requests explicit interactive confirmation in FlowGraph Studio UI before wiping all nodes and edges from the canvas.',
      when: 'Call ONLY when starting an entirely fresh workflow and user confirmation in Studio UI is acceptable.',
      params: 'Takes no parameters.',
      returns: 'JSON outcome showing whether the user approved or cancelled clearing and counts removed.',
    }),
    annotations: { destructiveHint: true, openWorldHint: false },
    parameters: EMPTY_OBJECT_PARAMS,
  },
  {
    name: 'auto_layout',
    title: 'Auto Layout',
    category: 'graph',
    description: formatMcpDoc({
      what: 'Recomputes clean visual x/y coordinates for all nodes on the canvas.',
      when: 'Call after manual node additions/removals so the graph looks tidy and readable.',
      params: 'Optional strategy ("pipeline" | "diamond" | "grid"), defaults to "pipeline".',
      returns: 'JSON summary of repositioned node coordinates.',
    }),
    annotations: { destructiveHint: false, idempotentHint: true, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: { strategy: { type: 'string', enum: ['pipeline', 'diamond', 'grid'] } },
    },
  },
  {
    name: 'validate_graph',
    title: 'Validate Graph',
    category: 'graph',
    description: formatMcpDoc({
      what: 'Runs GraphValidator across the active canvas to detect cycles, unsupported nodes, missing project, or disconnected required ports.',
      when: 'ALWAYS call after building/modifying a workflow and before request_render_approval or trigger_render.',
      params: 'Takes no parameters.',
      returns: 'JSON report with valid (boolean), errors[], and warnings[].',
    }),
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    parameters: EMPTY_OBJECT_PARAMS,
  },

  // === Render & Execution Control Tools (4) ===
  {
    name: 'request_render_approval',
    title: 'Request Render Approval',
    category: 'render',
    description: formatMcpDoc({
      what: 'Displays an interactive confirmation card inside FlowGraph Studio AI Director summarizing scenes and estimated cost.',
      when: 'Call after validate_graph succeeds and BEFORE calling trigger_render when credits/video generation are about to run.',
      params: 'title (string), summary (string), scenes[] ({index, title, prompt, model?, duration?}), optional estimatedCredits and mode ("continue"|"restart").',
      returns: 'JSON indicating whether the user approved or rejected the render plan.',
    }),
    annotations: { destructiveHint: false, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', minLength: 1 },
        summary: { type: 'string', minLength: 1 },
        scenes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              index: { type: 'number' },
              title: { type: 'string' },
              prompt: { type: 'string' },
              model: { type: 'string' },
              duration: { type: 'string' },
            },
            required: ['index', 'title', 'prompt'],
          },
        },
        estimatedCredits: { type: 'string' },
        mode: { type: 'string', enum: ['continue', 'restart'] },
      },
      required: ['title', 'summary', 'scenes'],
    },
  },
  {
    name: 'trigger_render',
    title: 'Trigger Render',
    category: 'render',
    description: formatMcpDoc({
      what: 'Starts live workflow execution on Google Flow runtime (consumes generation credits for uncached nodes).',
      when: 'Call ONLY after validate_graph passes with 0 errors AND render approval is obtained (or user explicitly commanded render).',
      params: 'Optional mode ("continue" to reuse valid cached results, default; "restart" to re-render everything).',
      returns: 'JSON confirmation of workflow execution launch or blocking validation reason.',
    }),
    annotations: { destructiveHint: true, openWorldHint: true },
    parameters: {
      type: 'object',
      properties: { mode: { type: 'string', enum: ['continue', 'restart'] } },
      additionalProperties: false,
    },
  },
  {
    name: 'get_run_status',
    title: 'Get Run Status',
    category: 'render',
    description: formatMcpDoc({
      what: 'Reads current Google Flow execution progress, per-node status, completed outputs, and runtime feedback.',
      when: 'Call to monitor active renders or verify completion before running QC or master export.',
      params: 'Takes no parameters.',
      returns: 'JSON snapshot with status, feedback, and node-level stats.',
    }),
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    parameters: EMPTY_OBJECT_PARAMS,
  },
  {
    name: 'cancel_render',
    title: 'Cancel Render',
    category: 'render',
    description: formatMcpDoc({
      what: 'Signals FlowGraph Studio to cancel the currently running Google Flow render job.',
      when: 'Call when the user asks to abort an active render run.',
      params: 'Takes no parameters.',
      returns: 'JSON confirmation that cancellation was dispatched.',
    }),
    annotations: { destructiveHint: true, openWorldHint: false },
    parameters: EMPTY_OBJECT_PARAMS,
  },

  // === Master Delivery & Audio Mix Tools (4) ===
  {
    name: 'get_master_sources',
    title: 'Get Master Sources',
    category: 'master',
    description: formatMcpDoc({
      what: 'Lists verified stitched video sources and user audio stem attachments available for mastering without spending credits.',
      when: 'Call before prepare_master when checking which rendered final video and audio stems are ready.',
      params: 'Takes no parameters.',
      returns: 'JSON list of available stitch video nodes and attached audio files.',
    }),
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    parameters: EMPTY_OBJECT_PARAMS,
  },
  {
    name: 'prepare_master',
    title: 'Prepare Master',
    category: 'master',
    description: formatMcpDoc({
      what: 'Muxes and loudness-normalizes a verified stitched video with optional audio stems into a local WebM master (0 credits).',
      when: 'Call after final render quality is authorized and the user requests mastered output.',
      params: 'Optional nodeId and stems[] (up to 4 items: {attachmentId, role: voice|music|ambience|foley, gainDb, loop}).',
      returns: 'JSON containing masterId, duration, loudness telemetry, and byte size.',
    }),
    annotations: { destructiveHint: false, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: {
        nodeId: { type: 'string' },
        stems: {
          type: 'array',
          maxItems: 4,
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              attachmentId: { type: 'string' },
              role: { type: 'string', enum: ['voice', 'music', 'ambience', 'foley'] },
              gainDb: { type: 'number' },
              loop: { type: 'boolean' },
            },
            required: ['attachmentId', 'role', 'gainDb', 'loop'],
          },
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'verify_master',
    title: 'Verify Master',
    category: 'master',
    description: formatMcpDoc({
      what: 'Verifies exact bytes, cryptographic hash, and recorded loudness of a prepared masterId.',
      when: 'Call after prepare_master and before download_master.',
      params: 'masterId (string, required) returned by prepare_master.',
      returns: 'JSON verification receipt including byte size, hash, and loudness stats.',
    }),
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: { masterId: { type: 'string', minLength: 1 } },
      required: ['masterId'],
      additionalProperties: false,
    },
  },
  {
    name: 'download_master',
    title: 'Download Master',
    category: 'master',
    description: formatMcpDoc({
      what: 'Triggers browser download of a verified master WebM artifact into the user Downloads directory.',
      when: 'Call ONLY when export was explicitly requested and verify_master succeeded in the same turn.',
      params: 'masterId (string, required), optional filename.',
      returns: 'JSON download receipt with Chrome download ID or failure reason.',
    }),
    annotations: { destructiveHint: false, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: {
        masterId: { type: 'string', minLength: 1 },
        filename: { type: 'string' },
      },
      required: ['masterId'],
      additionalProperties: false,
    },
  },

  // === Visual QC & Selective Repair Tools (6) ===
  {
    name: 'get_quality_action_plan',
    title: 'Get Quality Action Plan',
    category: 'qc',
    description: formatMcpDoc({
      what: 'Produces a read-only production quality gate report ranking stale/missing QC evidence and repair candidates.',
      when: 'Call after video generation finishes or when deciding what shots need QC or repair.',
      params: 'Takes no parameters.',
      returns: 'JSON quality gate report with next recommended QC/repair steps.',
    }),
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    parameters: EMPTY_OBJECT_PARAMS,
  },
  {
    name: 'run_autonomous_qc',
    title: 'Run Autonomous QC',
    category: 'qc',
    description: formatMcpDoc({
      what: 'Inspects sampled or dense temporal video/image frames of rendered nodes using the configured Vision model (up to 4 nodes per call).',
      when: 'Call when visual quality inspection is requested on rendered clips or Stage-1 keyframes.',
      params: 'Optional nodeIds[] filter, limit (integer 1..4), fresh (boolean to force rescan), qcLevel (integer 1..5 temporal QC depth), includeImages (boolean to inspect t2i/imageUpscale/videoLastFrame nodes).',
      returns: 'JSON vision review findings, temporal QC summary, and remaining QC turn budget.',
    }),
    annotations: { readOnlyHint: false, openWorldHint: true },
    parameters: {
      type: 'object',
      properties: {
        nodeIds: { type: 'array', items: { type: 'string' } },
        limit: { type: 'integer', minimum: 1, maximum: 4 },
        fresh: { type: 'boolean', description: 'Rescan existing evidence when it is stale or lacks full brief.' },
        qcLevel: {
          type: 'integer',
          minimum: 1,
          maximum: 5,
          description: 'Optional 5-level Temporal Visual QC depth (1=sampled stills, 2=0.25s dense canvas anomaly scan, 3=dense+Vision bursts, 4=cross-shot continuity, 5=final film review).',
        },
        includeImages: {
          type: 'boolean',
          description: 'Include rendered Stage-1/intermediate image nodes (t2i, imageUpscale, videoLastFrame) in QC.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'plan_selective_repair',
    title: 'Plan Selective Repair',
    category: 'qc',
    description: formatMcpDoc({
      what: 'Builds a read-only prompt repair proposal for one shot from fresh QC evidence without editing or rendering.',
      when: 'Call when QC identifies a specific shot prompt defect and you want to compute exact downstream invalidation.',
      params: 'nodeId (string, required), optional revisedPrompt (max 1150 chars), optional maxRepairCredits.',
      returns: 'JSON repair plan with planId, originalPrompt, proposedPrompt, preserveNodeIds, and regenerateNodeIds.',
    }),
    annotations: { readOnlyHint: true, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: {
        nodeId: { type: 'string', minLength: 1 },
        revisedPrompt: { type: 'string', maxLength: 1150 },
        maxRepairCredits: { type: 'number', minimum: 0, description: 'Optional maximum credit budget for selective repair.' },
      },
      required: ['nodeId'],
      additionalProperties: false,
    },
  },
  {
    name: 'apply_selective_repair',
    title: 'Apply Selective Repair',
    category: 'qc',
    description: formatMcpDoc({
      what: 'Applies a planId from plan_selective_repair after obtaining separate user confirmation inside Studio UI (never starts render).',
      when: 'Call after plan_selective_repair when applying an approved selective prompt fix.',
      params: 'planId (string, required) created by plan_selective_repair.',
      returns: 'JSON update result with ledgerConfirmed, preserveNodeIds, and regenerateNodeIds.',
    }),
    annotations: { destructiveHint: false, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: { planId: { type: 'string', minLength: 1 } },
      required: ['planId'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_qc_repair_plan',
    title: 'Get QC Repair Plan',
    category: 'qc',
    description: formatMcpDoc({
      what: 'Builds a prompt repair plan for a specific media node based on current Vision QC review evidence.',
      when: 'Call when inspecting legacy/direct QC repair guidance for a single rendered node.',
      params: 'nodeId (string, required) of the rendered image/video node.',
      returns: 'JSON repair suggestion or rejection code if evidence is stale.',
    }),
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: { nodeId: { type: 'string', minLength: 1 } },
      required: ['nodeId'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_visual_qc_report',
    title: 'Get Visual QC Report',
    category: 'qc',
    description: formatMcpDoc({
      what: 'Checks technical metadata (node statuses, media IDs, project ownership, Film Bible revision) without invoking vision AI.',
      when: 'Call for fast technical readiness audit of rendered nodes before deep vision QC.',
      params: 'Takes no parameters.',
      returns: 'JSON report summarizing node technical evidence and items needing visual review.',
    }),
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    parameters: EMPTY_OBJECT_PARAMS,
  },

  // === Film Bible, Skills, Handbook, Templates, Research & Story DNA Tools (16) ===
  {
    name: 'get_production_state',
    title: 'Get Production State',
    category: 'bible',
    description: formatMcpDoc({
      what: 'Reads active project checkpoint state, modified nodes, cached run receipts, and downstream impact.',
      when: 'Call to inspect project resume state or check what would rerun under Continue mode.',
      params: 'Takes no parameters.',
      returns: 'JSON production memory snapshot for the currently open project.',
    }),
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    parameters: EMPTY_OBJECT_PARAMS,
  },
  {
    name: 'load_director_skills',
    title: 'Load Director Skills',
    category: 'bible',
    description: formatMcpDoc({
      what: 'Loads one or more built-in AI Director filmmaking skills from the FlowGraph skill registry.',
      when: 'Call when domain guidance is needed on cinematography, shot-planning, character-consistency, prompt-engineering, etc.',
      params: 'skillIds (array of valid SkillId names, required).',
      returns: 'JSON map of skillId -> detailed filmmaking instruction markdown.',
    }),
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: {
        skillIds: { type: 'array', items: { type: 'string', enum: SKILL_IDS } },
      },
      required: ['skillIds'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_production_handbook',
    title: 'Get Production Handbook',
    category: 'bible',
    description: formatMcpDoc({
      what: 'Reads sections of the FlowGraph AI Video Production Handbook: director priorities, action budget and state ledger, ShotSpec and prompt templates, preflight and failure codes, Visual QC rubric and hard fails, selective repair, delivery, and the documented Google Flow capability/credit snapshot compared with the live registry.',
      when: 'Call when planning shots, budgeting action timing, choosing a generation mode, estimating documented credits, scoring QC evidence, planning repairs or checking retired models. Call with no arguments to get the section index.',
      params: 'sections (optional array of section ids), query (optional free-text keyword search). Returns at most about 12k characters; extra sections are listed as deferred.',
      returns: 'JSON with handbook version, verifiedOn, requested sections (id, title, handbookRef, body), deferred ids, unknown ids and an index when no section was requested.',
    }),
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: {
        sections: { type: 'array', items: { type: 'string', enum: HANDBOOK_SECTION_IDS }, maxItems: 8 },
        query: { type: 'string', maxLength: 200 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_film_bible',
    title: 'Get Film Bible',
    category: 'bible',
    description: formatMcpDoc({
      what: 'Reads the creative memory (Film Bible) of the open project including characters, DNA, locations, style, shots, and decisions.',
      when: 'Always call before update_film_bible (to obtain expectedRevision) or when checking recurring character definitions.',
      params: 'Takes no parameters.',
      returns: 'JSON Film Bible object with revision number and sections.',
    }),
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    parameters: EMPTY_OBJECT_PARAMS,
  },
  {
    name: 'update_film_bible',
    title: 'Update Film Bible',
    category: 'bible',
    description: formatMcpDoc({
      what: 'Updates one section or an atomic batch of sections/entries in the project Film Bible using optimistic concurrency control (expectedRevision).',
      when: 'Call to save confirmed character DNA, style, locations, shots, or project metadata. Prefer passing patches:[...] to commit multiple sections/characters in ONE call instead of sequential calls.',
      params: 'expectedRevision (integer from get_film_bible or system context), EITHER single-patch (section, optional id, fields) OR atomic batch patches:[{section, id?, fields}] (1..16 items; allowed section keys: project=[title,logline,genre,targetDuration,aspectRatio]; style=[visual,camera,lighting,pacing,audio]; characters=[name,description,voice,dna,referenceMediaId]; locations/shots/decisions=[name,description,referenceMediaId]), optional genreId, overrideIntentLock.',
      returns: 'JSON updated Film Bible revision receipt or conflict error.',
    }),
    annotations: { destructiveHint: false, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: {
        section: { type: 'string', enum: ['project', 'style', 'characters', 'locations', 'shots', 'decisions'] },
        expectedRevision: { type: 'integer', minimum: 0, description: 'Latest revision from get_film_bible (or 0 on a fresh empty bible). Use the revision in the preceding successful update receipt; never guess.' },
        id: { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_-]{0,63}$', maxLength: 64, description: 'Stable ASCII entry ID (e.g. cat_chef, shot_01); required for characters/locations/shots/decisions. Prefer <=40 chars for planner interoperability; legacy Film Bible IDs up to 64 remain valid. Put localized display text in fields.name.' },
        fields: { type: 'object', description: 'Allowed section fields only. Plain strings, no control characters: name <=120, description/project/style <=1600, voice and each DNA field <=300, referenceMediaId <=150. DNA is an object with optional ageGender, face, hair, wardrobe, proportions, accessories, personality, forbiddenDrift strings; omit unused fields.' },
        patches: {
          type: 'array',
          minItems: 1,
          maxItems: 16,
          description: 'Atomic batch of 1..16 Film Bible section/entry updates committed under one expectedRevision. Preferred when saving project + style + characters + locations together in a single turn.',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['section', 'fields'],
            properties: {
              section: { type: 'string', enum: ['project', 'style', 'characters', 'locations', 'shots', 'decisions'] },
              id: { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_-]{0,63}$', maxLength: 64 },
              fields: { type: 'object' },
            },
          },
        },
        genreId: { type: 'string', maxLength: 80, description: 'Optional canonical 23-genre ID.' },
        overrideIntentLock: {
          type: 'boolean',
          description: 'Set true ONLY when the user explicitly overrides a previously locked CreativeBriefLock canon attribute.',
        },
      },
      required: ['expectedRevision'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_custom_skills',
    title: 'List Custom Skills',
    category: 'bible',
    description: formatMcpDoc({
      what: 'Lists all user-saved/imported reusable skills in the custom:* AI Skills store.',
      when: 'Call when checking user-defined custom skills or channel instructions.',
      params: 'Takes no parameters.',
      returns: 'JSON array of custom skill records.',
    }),
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    parameters: EMPTY_OBJECT_PARAMS,
  },
  {
    name: 'list_workflow_templates',
    title: 'List Workflow Templates',
    category: 'bible',
    description: formatMcpDoc({
      what: 'Lists built-in and custom FlowGraph workflow templates with summaries of scenes, models, and editable variable slots.',
      when: 'Call when searching for ready-made templates before inspecting or remixing one.',
      params: 'Optional category (all|character|video|workflow|custom) and query keyword.',
      returns: 'JSON count and array of matching workflow templates.',
    }),
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: {
        category: { type: 'string', enum: ['all', 'character', 'video', 'workflow', 'custom'] },
        query: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'inspect_workflow_template',
    title: 'Inspect Workflow Template',
    category: 'bible',
    description: formatMcpDoc({
      what: 'Inspects full node topology, untruncated prompts, runtime configs, edges, defaults, and editable variables of a single templateId.',
      when: 'Call after list_workflow_templates before applying or remixing a template with apply_workflow_template.',
      params: 'templateId (string, required).',
      returns: 'JSON template detail structure with full prompts and editable slots.',
    }),
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: { templateId: { type: 'string', minLength: 1 } },
      required: ['templateId'],
      additionalProperties: false,
    },
  },
  {
    name: 'apply_workflow_template',
    title: 'Apply Workflow Template',
    category: 'bible',
    description: formatMcpDoc({
      what: 'Instantiates a built-in or custom workflow template onto the live Canvas while preserving its exact verified Google Flow topology (including Storyboard Split, Image/Video Upscale, and Watermark Remove nodes).',
      when: 'Call when the user chooses or mentions (@templateId) a template to load or remix on Canvas instead of rebuilding a different graph from scratch.',
      params: 'templateId (string, required), optional mode (replace|append, default replace), optional variables (object of string values for {tokens}/tỷ_lệ/thời_lượng), optional promptOverrides (object mapping template prompt nodeId -> new prompt text).',
      returns: 'JSON apply receipt with applied nodeIds, mode, and validation report.',
    }),
    annotations: { destructiveHint: true, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: {
        templateId: { type: 'string', minLength: 1 },
        mode: { type: 'string', enum: ['replace', 'append'] },
        variables: { type: 'object' },
        promptOverrides: { type: 'object' },
      },
      required: ['templateId'],
      additionalProperties: false,
    },
  },
  {
    name: 'save_workflow_template',
    title: 'Save Workflow Template',
    category: 'bible',
    description: formatMcpDoc({
      what: 'Creates a new custom template (category=custom) from the current canvas (sanitized of runtime URLs/IDs) or clones sourceTemplateId.',
      when: 'Call when saving a reusable workflow pattern into My Templates.',
      params: 'title (string, required), optional description, templateKind (workflow|character|video), tags[], sourceTemplateId, defaultValues, promptTemplate.',
      returns: 'JSON created template metadata including assigned templateId.',
    }),
    annotations: { destructiveHint: false, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', minLength: 1 },
        description: { type: 'string' },
        templateKind: { type: 'string', enum: ['workflow', 'character', 'video'] },
        tags: { type: 'array', items: { type: 'string' } },
        sourceTemplateId: { type: 'string' },
        defaultValues: { type: 'object' },
        promptTemplate: { type: 'string' },
      },
      required: ['title'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_workflow_template',
    title: 'Update Workflow Template',
    category: 'bible',
    description: formatMcpDoc({
      what: 'Updates metadata, prompt template, default values, or canvas topology of an existing custom template (built-in templates remain protected).',
      when: 'Call when refining an existing user custom template.',
      params: 'templateId (string, required), optional title, description, templateKind, tags[], defaultValues, promptTemplate, syncFromCanvas (boolean).',
      returns: 'JSON updated template metadata.',
    }),
    annotations: { destructiveHint: false, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: {
        templateId: { type: 'string', minLength: 1 },
        title: { type: 'string' },
        description: { type: 'string' },
        templateKind: { type: 'string', enum: ['workflow', 'character', 'video'] },
        tags: { type: 'array', items: { type: 'string' } },
        defaultValues: { type: 'object' },
        promptTemplate: { type: 'string' },
        syncFromCanvas: { type: 'boolean' },
      },
      required: ['templateId'],
      additionalProperties: false,
    },
  },
  {
    name: 'delete_workflow_template',
    title: 'Delete Workflow Template',
    category: 'bible',
    description: formatMcpDoc({
      what: 'Deletes a user custom template by templateId (built-in system templates cannot be deleted).',
      when: 'Call only when explicitly requested to remove a custom template.',
      params: 'templateId (string, required).',
      returns: 'JSON deletion confirmation.',
    }),
    annotations: { destructiveHint: true, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: { templateId: { type: 'string', minLength: 1 } },
      required: ['templateId'],
      additionalProperties: false,
    },
  },
  {
    name: 'save_custom_skill',
    title: 'Save Custom Skill',
    category: 'bible',
    description: formatMcpDoc({
      what: 'Saves or updates a reusable filmmaking instruction into the custom:* skill store (max 1200 chars).',
      when: 'Call when persisting a user-requested style rule or reusable AI Director skill.',
      params: 'title (string, required), instruction (string <= 1200 chars, required), optional slug, extends (core SkillId), triggers[].',
      returns: 'JSON confirmation with stored skill slug.',
    }),
    annotations: { destructiveHint: false, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: {
        slug: { type: 'string' },
        title: { type: 'string', minLength: 1 },
        extends: { type: 'string', enum: SKILL_IDS },
        triggers: { type: 'array', items: { type: 'string' } },
        instruction: { type: 'string', minLength: 1, maxLength: 1200 },
      },
      required: ['title', 'instruction'],
      additionalProperties: false,
    },
  },
  {
    name: 'analyze_youtube_video',
    title: 'Analyze YouTube Video',
    category: 'bible',
    description: formatMcpDoc({
      what: 'Analyzes a YouTube Video/Shorts URL (title, duration, aspect ratio, transcript, buildability verdict CANNOT_BUILD/PARTIAL_BUILD/CAN_BUILD).',
      when: 'ALWAYS call first before remaking or adapting a YouTube video link into FlowGraph workflows.',
      params: 'url (string, required) pointing to youtube.com or youtu.be.',
      returns: 'JSON structured analysis including buildability verdict and scene/transcript breakdown.',
    }),
    annotations: { readOnlyHint: true, openWorldHint: true },
    parameters: {
      type: 'object',
      properties: { url: { type: 'string', minLength: 1 } },
      required: ['url'],
      additionalProperties: false,
    },
  },
  {
    name: 'save_story_dna',
    title: 'Save Story DNA',
    category: 'bible',
    description: formatMcpDoc({
      what: 'Saves a Universal Story DNA blueprint (universal_story_v1) with narrative components, structure beats, and causal variation rules.',
      when: 'Call when structuring an extensible story or cooking/process series before generating variations.',
      params: 'story (object with theme, genre, setting, characters[], initial_state, outcome), structure ({type, beats[] min 2}), optional id, genreId, hardConstraints[], overrideIntentLock, enabled_components, disabled_components, presentation, variation.',
      returns: 'JSON confirmation with saved Story DNA ID.',
    }),
    annotations: { destructiveHint: false, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        genreId: { type: 'string', maxLength: 80, description: 'Optional canonical 23-genre ID.' },
        hardConstraints: {
          type: 'array',
          maxItems: 32,
          items: { type: 'string', minLength: 1, maxLength: 300 },
          description: 'Optional immutable user brief hard constraints.',
        },
        overrideIntentLock: {
          type: 'boolean',
          description: 'Set true ONLY when the user explicitly overrides a previously locked CreativeBriefLock canon attribute.',
        },
        enabled_components: { type: 'array', items: { type: 'string' }, description: STORY_COMPONENT_ENUM_NOTE },
        disabled_components: { type: 'array', items: { type: 'string' }, description: STORY_COMPONENT_ENUM_NOTE },
        story: {
          type: 'object',
          additionalProperties: true,
          properties: {
            theme: { type: 'string' },
            genre: { type: 'string' },
            setting: { type: 'string' },
            world: { type: 'string' },
            time: { type: 'string' },
            initial_state: { type: 'string' },
            motivation: { type: 'string' },
            goal: { type: 'string' },
            trigger: { type: 'string' },
            climax: { type: 'string' },
            outcome: { type: 'string' },
            final_state: { type: 'string' },
            characters: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  name: { type: 'string' },
                  role: { type: 'string' },
                  traits: { type: 'string' },
                },
                required: ['id', 'name', 'role', 'traits'],
              },
            },
            actions: { type: 'array', items: { type: 'string' } },
            objects: { type: 'array', items: { type: 'string' } },
            interactions: { type: 'array', items: { type: 'string' } },
            obstacles: { type: 'array', items: { type: 'string' } },
            turning_points: { type: 'array', items: { type: 'string' } },
          },
          required: ['theme', 'genre', 'setting', 'characters', 'initial_state', 'outcome'],
        },
        structure: {
          type: 'object',
          properties: {
            type: {
              type: 'string',
              enum: ['linear', 'three_act', 'loop', 'hero_journey', 'slice_of_life', 'twist', 'process_asmr'],
              description: 'process_asmr for cooking/process/tutorials; three_act for narrative.',
            },
            beats: {
              type: 'array',
              minItems: 2,
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  phase: {
                    type: 'string',
                    enum: ['initial', 'trigger', 'progression', 'obstacle', 'turning_point', 'climax', 'outcome', 'final_state'],
                  },
                  summary: { type: 'string' },
                  characterIds: { type: 'array', items: { type: 'string' } },
                  transitionHint: { type: 'string', enum: ['cut', 'continuous', 'morph', 'crossfade'] },
                },
                required: ['id', 'phase', 'summary'],
              },
            },
          },
          required: ['type', 'beats'],
        },
        presentation: { type: 'object' },
        variation: { type: 'object' },
      },
      required: ['story', 'structure'],
      additionalProperties: false,
    },
  },
  {
    name: 'clone_story_variation',
    title: 'Clone Story Variation',
    category: 'bible',
    description: formatMcpDoc({
      what: 'Generates 1 or a batch (up to 10) of causally consistent, deduplicated Story DNA variations from a saved baseId.',
      when: 'Call after save_story_dna to produce episode variations while respecting locked_fields and causal rules.',
      params: 'baseId (string, required), optional id, story, beats, presentation, enabled/disabled components, batchAxes, count (1..10), similarityThreshold, strictCausalCheck.',
      returns: 'JSON single variation or batch of validated Story DNA variations.',
    }),
    annotations: { destructiveHint: false, openWorldHint: false },
    parameters: {
      type: 'object',
      properties: {
        baseId: { type: 'string', minLength: 1 },
        id: { type: 'string' },
        story: { type: 'object' },
        beats: { type: 'array', items: { type: 'object' } },
        presentation: { type: 'object' },
        enabled_components: { type: 'array', items: { type: 'string' } },
        disabled_components: { type: 'array', items: { type: 'string' } },
        batchAxes: { type: 'object' },
        count: { type: 'integer', minimum: 1, maximum: 10 },
        similarityThreshold: { type: 'number' },
        strictCausalCheck: { type: 'boolean' },
      },
      required: ['baseId'],
      additionalProperties: false,
    },
  },
];

export function studioAgentToolsByCategory(category: StudioToolCategory): Array<{
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: {
      type: 'object';
      properties: Record<string, JsonSchemaNode>;
      required?: string[];
      additionalProperties?: boolean;
    };
  };
}> {
  return STUDIO_TOOL_CATALOG.filter((entry) => entry.category === category).map((entry) => ({
    type: 'function' as const,
    function: {
      name: entry.name,
      description: entry.description,
      parameters: entry.parameters,
    },
  }));
}
