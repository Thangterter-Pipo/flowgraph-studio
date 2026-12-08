import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

export function registerStudioPrompts(server: McpServer): void {
  server.registerPrompt(
    'plan_and_build_video',
    {
      title: 'Plan and Build FlowGraph Video Workflow',
      description:
        'Guides the LLM through FlowGraph Studio production steps: check MCP connection -> load Film Bible/skills -> plan_video_workflow -> build_planned_video -> validate_graph -> request_render_approval.',
      argsSchema: {
        topic: z.string().min(1).describe('Creative premise or story brief for the video.'),
        durationSeconds: z.string().optional().describe('Target runtime in seconds (e.g. "24").'),
        aspectRatio: z.enum(['16:9', '9:16', '1:1']).optional().describe('Target frame ratio.'),
        style: z.string().optional().describe('Visual style or cinematic direction.'),
      },
    },
    async (args) => {
      const ratio = args.aspectRatio || '16:9';
      const duration = args.durationSeconds || '24';
      const styleNote = args.style ? ` Style target: ${args.style}.` : '';
      return {
        description: 'Structured director workflow prompt for FlowGraph Studio via MCP.',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: [
                `Create a FlowGraph Studio video workflow for: "${args.topic}".`,
                `Target duration: ~${duration}s, aspect ratio: ${ratio}.${styleNote}`,
                '',
                'Follow this exact MCP tool order:',
                '1. Call get_studio_connection_status to verify FlowGraph Studio is connected and in MCP mode.',
                '2. Call get_film_bible and get_current_graph to inspect existing characters and canvas state.',
                '3. Call load_director_skills with ["shot-planning", "character-consistency", "workflow-planning"].',
                '4. Build structured entities (with dna & voice for recurring subjects) and shots, then call plan_video_workflow.',
                '5. Apply the returned planId using build_planned_video, run validate_graph, and call auto_layout if needed.',
                '6. Present the summary via request_render_approval and wait for explicit confirmation before calling trigger_render.',
              ].join('\n'),
            },
          },
        ],
      };
    },
  );

  server.registerPrompt(
    'audit_and_repair_workflow',
    {
      title: 'Audit and Repair FlowGraph Workflow & Visual QC',
      description:
        'Diagnoses graph wiring issues and post-render visual defects using production state, QC plans, and selective repair.',
      argsSchema: {
        focusNodeId: z.string().optional().describe('Optional node ID to prioritize during inspection or repair.'),
      },
    },
    async (args) => ({
      description: 'Post-production QC and selective repair diagnostic prompt.',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              args.focusNodeId
                ? `Audit FlowGraph Studio workflow health focusing on node "${args.focusNodeId}".`
                : 'Audit FlowGraph Studio workflow health and rendered take quality.',
              '',
              'Follow this exact diagnostic sequence:',
              '1. Call get_studio_connection_status and get_current_graph.',
              '2. Call validate_graph, get_production_state, and get_visual_qc_report.',
              '3. Call get_quality_action_plan to identify stale or failing shots.',
              '4. If visual review is needed, call run_autonomous_qc (max 4 nodes per call).',
              '5. For any faulty shot, propose a fix via plan_selective_repair (do NOT run apply_selective_repair without user review).',
            ].join('\n'),
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    'youtube_remake_director',
    {
      title: 'Analyze and Remake YouTube Reference Video',
      description:
        'Analyzes a YouTube/Shorts reference link first with analyze_youtube_video and builds a legal FlowGraph DAG only if buildable.',
      argsSchema: {
        youtubeUrl: z.string().min(1).describe('YouTube watch or Shorts URL to analyze.'),
        adaptationNotes: z.string().optional().describe('How to adapt characters, language, or setting.'),
      },
    },
    async (args) => ({
      description: 'Safe YouTube analysis and FlowGraph workflow adaptation prompt.',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: [
              `Analyze YouTube video ${args.youtubeUrl} and adapt it into FlowGraph Studio.`,
              args.adaptationNotes ? `Adaptation notes: ${args.adaptationNotes}` : '',
              '',
              'Required order:',
              '1. Call get_studio_connection_status.',
              '2. ALWAYS call analyze_youtube_video first. If buildability is CANNOT_BUILD, stop and explain the blocking reason.',
              '3. For CAN_BUILD or PARTIAL_BUILD, save recurring characters/style into Film Bible via update_film_bible (after get_film_bible), then compile with plan_video_workflow -> build_planned_video -> validate_graph.',
            ]
              .filter(Boolean)
              .join('\n'),
          },
        },
      ],
    }),
  );
}
