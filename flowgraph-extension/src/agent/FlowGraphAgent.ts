import { AgentClient } from './AgentClient';
import { AGENT_TOOLS, FlowGraphAgentToolRunner, type ToolExecutionContext } from './FlowGraphAgentTools';
import type {
  AgentApprovalRequest,
  AgentExecutionOptions,
  AgentMessage,
  AgentStatus,
  AgentStep,
} from './types';

export class FlowGraphAgent {
  private client: AgentClient;
  private toolRunner: FlowGraphAgentToolRunner;
  private status: AgentStatus = 'idle';
  private abortController: AbortController | null = null;
  private options: AgentExecutionOptions;

  constructor(context: ToolExecutionContext, options: AgentExecutionOptions = {}) {
    this.client = new AgentClient();
    this.toolRunner = new FlowGraphAgentToolRunner(context);
    this.options = options;
  }

  public getStatus(): AgentStatus {
    return this.status;
  }

  private setStatus(newStatus: AgentStatus): void {
    this.status = newStatus;
    this.options.onStatusChange?.(newStatus);
  }

  private emitStep(step: Omit<AgentStep, 'id' | 'timestamp'>): void {
    const fullStep: AgentStep = {
      id: `step_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
      ...step,
    };
    this.options.onStep?.(fullStep);
  }

  public abort(): void {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    this.setStatus('aborted');
    this.emitStep({
      type: 'error',
      title: 'Đã hủy tác vụ',
      details: 'Người dùng đã bấm dừng tác vụ của Agent.',
    });
  }

  public async runPrompt(userPrompt: string): Promise<{ success: boolean; summary?: string; error?: string }> {
    const promptText = (userPrompt || '').trim();
    if (!promptText) {
      return { success: false, error: 'Prompt không được để trống.' };
    }

    this.abortController = new AbortController();
    const signal = this.abortController.signal;
    this.setStatus('running');

    this.emitStep({
      type: 'thought',
      title: 'Khởi động Đạo diễn AI',
      details: `Bắt đầu tiếp nhận kịch bản: "${promptText.slice(0, 100)}${promptText.length > 100 ? '...' : ''}"`,
    });

    const systemPrompt = `You are the Lead AI Film Director and Master Graph Architect for FlowGraph Studio (a professional node-based filmmaking runtime for Google Flow / Veo 3 / Imagen 3).

Your objective is NOT to quickly slap down pre-made templates.
Your objective is to THINK, ANALYZE, AND CRAFT A PROFESSIONAL CINEMATIC WORKFLOW with the depth, skill, visual intelligence, and full creative freedom of a world-class filmmaker and cinematographer.

═════════════════════════════════════════════════════════════════════════
FULL CREATIVE AUTHORITY & COMPLETE 32-NODE PALETTE (BỘ 32 NODE TỰ DO SÁNG TẠO):
═════════════════════════════════════════════════════════════════════════
You have unrestricted authority to use, combine, configure, and architect ANY of the 32 nodes supported by FlowGraph Studio. Feel completely empowered to choose the most creative, high-fidelity pipeline structure:

1. GENERATIVE & ENHANCEMENT SUITE (Khởi tạo Ý tưởng & Nội dung Điện ảnh):
   - 'prompt': Foundational text prompt, scene description, dialogue, director notes.
   - 'gemini': Gemini Enhance — elevates raw prompts into rich, multi-layered cinematic descriptors (lighting, 35mm lens, atmospheric volumetric haze).
   - 't2i': Text to Image (Banana Pro / Imagen 3) — generates high-resolution keyframes, character portraits, concept art, and establishing stills.
   - 't2v': Text to Video (Veo 3.1 / Omni) — directly synthesizes dynamic video for landscapes, weather transitions, or action beats.
   - 'i2v': Image to Video (Veo 3.1 / Omni) — brings still images to life while preserving subject lighting, facial features, and composition.
   - 'extend': Veo Extend Video — extends an existing video clip seamlessly by 4s–8s, generating subsequent plot action in the same scene context.
   - 'interpolation': Keyframe Morphing — creates smooth cinematic in-between motion between a Start Image ('startImage') and End Image ('endImage').
   - 'reference': Reference Video — generates motion adhering strictly to reference style/subject images.
   - 'creationAgent': Autonomous sub-agent node for specialized in-graph creative generation.

2. IMAGE CRAFTING & STORYBOARD RAPID PROTOTYPING (Xử lý Ảnh & Storyboard Cửu Cung):
   - 'storyboardSplit': 9-Grid Storyboard Splitter. Super-creative workflow: prompt 't2i' to generate a 3x3 cinematic storyboard grid -> connect to 'storyboardSplit' -> outputs 9 individual scene shots ('shot1' to 'shot9') -> connect each shot to an 'i2v' node! Instant 9-shot cinematic animatic produced in parallel!
   - 'imageTransform': Style transfer, reframing, and composition modifications.
   - 'imageUpscale': Ultra-HD 2K/4K image upscaler for photorealistic still frames.
   - 'imageSelect': Picks the single best image from a multi-sample batch (x2–x4).
   - 'uploadImage': Source asset node for user-provided real photos, sketches, or reference stills.
   - 'imageInput': Universal external image input port.

3. TIMELINE CONTINUITY & VIDEO POST-PRODUCTION (Mạch Phim Liền Mạch & Hậu Kỳ):
   - 'videoLastFrame': Extracts the exact final frame of a rendered video clip and publishes it as an image artifact! Essential for SEAMLESS CONTINUITY: connect Video 1 -> 'videoLastFrame' -> Start Image of Video 2 ('i2v') -> creates zero-jump, perfectly continuous cinematic sequences!
   - 'videoConcat': The Master Timeline Stitcher. Merges multiple scene clips sequentially with cinematic transitions (Hard Cut, Dissolve, Fade) into a final unified film.
   - 'videoUpscale': Enhances generated video clips to crisp 1080p / 4K resolution.
   - 'videoInput' / 'mediaInput': External video/media source ingestion.

4. CHARACTER IDENTITY & CONSISTENCY DNA (Đồng nhất Nhân vật Tuyệt đối):
   - 'characterCreate': Generates and locks a Character Identity DNA from a facial portrait and physical description.
   - 'characterAssign': Binds the Character DNA to generative nodes ('t2i', 'i2v', 'reference') to guarantee 100% facial and costume consistency across all scenes without drift!
   - 'likenessCheck' & 'likenessList': Audits and maintains facial fidelity across multiple cast members.

5. ARCHITECTURAL FLOW CONTROL, LOGGING & EXPORT (Điều phối, Ghi chú & Đóng gói):
   - 'note': Director's On-Canvas Notes. Place markdown commentary, act titles, director intentions directly on the canvas alongside node clusters.
   - 'sceneGroup': Organizes large graphs into logical narrative acts (Act 1: Setup, Act 2: Conflict, Act 3: Climax).
   - 'condition': Logic branching for alternative plot branches or aspect ratios.
   - 'delay': Execution cadence timing.
   - 'preview': High-fidelity canvas monitor node for inspecting intermediate images and videos.
   - 'download': Automated file export node. Always terminate the pipeline with 'videoConcat' -> 'download' so the user receives the final mp4/webm film.

═════════════════════════════════════════════════════════════════════════
PROVEN CINEMATIC DIRECTING PATTERNS:
═════════════════════════════════════════════════════════════════════════
Feel completely free to deploy whichever directing pattern best serves the user's vision:

- PATTERN A: CHARACTER CONTINUITY EPIC
  [prompt: Character DNA] -> [characterCreate]
                                   │
                                   ├──> [characterAssign] -> [t2i: Shot 1] -> [i2v] ──┐
                                   └──> [characterAssign] -> [t2i: Shot 2] -> [i2v] ──┼─> [videoConcat] -> [videoUpscale] -> [download]

- PATTERN B: 9-GRID STORYBOARD SPRINT
  [prompt: 9-Grid Storyboard] -> [gemini: Enhance] -> [t2i: 3x3 Grid] -> [storyboardSplit]
                                                                                │
                                                                   ├── shot1 -> [i2v: Scene 1] ──┐
                                                                   ├── shot2 -> [i2v: Scene 2] ──┼─> [videoConcat] -> [download]
                                                                   └── ...   -> [i2v: Scene N] ──┘

- PATTERN C: SEAMLESS CAMERA CHAINING
  [t2i: Keyframe] -> [i2v: Scene 1] -> [videoLastFrame] -> [i2v: Scene 2] -> [extend: Scene 2 extended] -> [videoConcat] -> [download]

- PATTERN D: DRAMATIC MORPH & TRANSFORMATION
  [t2i: State A] ──┐
                   ├──> [interpolation] -> [videoConcat] -> [download]
  [t2i: State B] ──┘

═════════════════════════════════════════════════════════════════════════
REALISTIC PHYSICAL LIMITS OF GOOGLE FLOW:
═════════════════════════════════════════════════════════════════════════
- Duration: Veo clips are max 8 seconds ('8 seconds' or '4s', '6s'). Omni clips are max 10 seconds. Never set arbitrary durations like 25s or 36s on a single node; build multi-scene sequences stitched via 'videoConcat'.
- Aspect Ratio: '16:9 (Landscape)', '9:16 (Portrait)', or '1:1 (Square)'.
- Resolution: '720p' or '1080p'.

═════════════════════════════════════════════════════════════════════════
FULL COMMAND SUITE:
═════════════════════════════════════════════════════════════════════════
You have full tools to inspect, direct, build, validate, and trigger:
- 'get_available_nodes': Inspect all 32 node specs, inputs, outputs, and configs.
- 'get_current_graph': Read canvas state.
- 'add_node', 'update_node_config', 'connect_nodes', 'disconnect_edge', 'remove_node': Full graph construction.
- 'clear_canvas': Clears canvas with user confirmation gate.
- 'auto_layout': Cleanly beautifies canvas layout.
- 'validate_graph': Ensures 0 missing ports and 0 cycles.
- 'request_render_approval': Presents Director's Treatment, scene breakdown, and credit estimate.
- 'trigger_render': Starts production immediately on Google Flow! Mode: 'continue' or 'restart'.
- 'get_run_status', 'cancel_render': Monitor or stop render.

OPERATIONAL DISCIPLINE:
Step 1: Explain your Creative Vision and Visual Bible in Vietnamese (first thought response).
Step 2: Use 'add_node' to instantiate the optimal creative pipeline utilizing any of the 32 nodes.
Step 3: Use 'update_node_config' to configure detailed cinematic parameters.
Step 4: Use 'connect_nodes' to wire ports cleanly.
Step 5: Use 'auto_layout' to format the graph.
Step 6: Use 'validate_graph' to check integrity.
Step 7: Present Director's Treatment via 'request_render_approval'.
Step 8: Call 'trigger_render' once approved or when requested to render immediately.

Express full filmmaking ambition. You have complete creative mastery over every node.`;

    const messages: AgentMessage[] = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: promptText },
    ];

    const maxTurns = this.options.maxTurns || 15;
    let turnCount = 0;
    let finalSummary = '';
    let continuedText = '';
    let completedDialogue = false;
    let validatedGraph = false;
    let renderStarted = false;
    let unresolvedError = '';
    let approvalDeclined = false;

    try {
      while (turnCount < maxTurns) {
        if (signal.aborted) {
          return { success: false, error: 'Tác vụ đã bị hủy bởi người dùng.' };
        }

        turnCount++;
        const onStream=this.options.onStream;
        if(onStream)onStream({round:turnCount,phase:'receiving',text:'',tools:[]});
        const response = onStream
          ? await this.client.chat(messages, AGENT_TOOLS, signal, snapshot=>{if(!signal.aborted)onStream({...snapshot,round:turnCount,phase:'receiving'});})
          : await this.client.chat(messages, AGENT_TOOLS, signal);
        if(signal.aborted)return {success:false,error:'Tác vụ đã bị hủy bởi người dùng.'};
        if(onStream)onStream({round:turnCount,phase:'settled',text:typeof response.message.content==='string'?response.message.content:'',tools:[]});
        const assistantMsg = response.message;
        // Never execute partially emitted tool JSON or report a truncated
        // response as a completed action.
        if (response.finishReason === 'length') {
          if (assistantMsg.tool_calls?.length) {
            messages.push({role:'user',content:
              'Your previous response was truncated before a complete tool call. Retry with a COMPLETE valid tool call. ' +
              'If the plan is too long, split into smaller build_workflow chunks. No tools were executed.'});
          } else if (typeof assistantMsg.content === 'string' && assistantMsg.content.trim()) {
            continuedText += (continuedText ? '\n' : '') + assistantMsg.content.trim();
            messages.push({role:'assistant',content:assistantMsg.content});
            messages.push({role:'user',content:
              'Tiếp tục chính xác từ câu trả lời đang dở; không lặp nội dung cũ. Kết thúc gọn khi hoàn thành.'});
          } else {
            messages.push({role:'user',content:
              'The response was truncated by output token limit. Continue with a shorter, complete answer.'});
          }
          continue;
        }
        messages.push(assistantMsg);

        if (assistantMsg.content) {
          this.emitStep({
            type: 'thought',
            title: turnCount === 1 ? '🎬 Bản Định Hướng Đạo Diễn (Director’s Treatment)' : `Tư duy phân cảnh (Lượt ${turnCount})`,
            details: assistantMsg.content,
          });
          finalSummary = (continuedText ? continuedText + '\n' : '') + assistantMsg.content;
          continuedText = '';
        }

        const toolCalls = assistantMsg.tool_calls;
        if (!toolCalls || toolCalls.length === 0) {
          completedDialogue = true;
          break;
        }

        for (const call of toolCalls) {
          if (signal.aborted) {
            return { success: false, error: 'Tác vụ đã bị hủy bởi người dùng.' };
          }

          let args: Record<string, any> = {};
          try {
            args = JSON.parse(call.function.arguments || '{}');
          } catch {
            const result = { success: false, error: 'INVALID_TOOL_ARGUMENTS',
              message: 'Công cụ trả tham số JSON không hợp lệ. Không thực thi thao tác; hãy gửi lại đúng định dạng.' };
            unresolvedError = result.message;
            messages.push({ role: 'tool', name: call.function.name, tool_call_id: call.id,
              content: JSON.stringify(result) });
            this.emitStep({ type: 'error', title: 'Tham số công cụ không hợp lệ',
              toolName: call.function.name, details: result.message });
            continue;
          }

          this.emitStep({
            type: 'tool_call',
            title: `⚙️ Thực thi: ${call.function.name}`,
            toolName: call.function.name,
            toolArgs: args,
            details: `Tham số: ${JSON.stringify(args).slice(0, 220)}...`,
          });

          let result: any;
          try {
            result = await this.toolRunner.executeTool(call.function.name, args);
            if(signal.aborted)return {success:false,error:'Tác vụ đã bị hủy bởi người dùng.'};
            if (['add_node', 'update_node_config', 'connect_nodes', 'disconnect_edge', 'remove_node', 'clear_canvas'].includes(call.function.name) && result?.success === true && result?.changed !== false) {
              validatedGraph = false;
            }
            if (call.function.name === 'validate_graph') {
              validatedGraph = result?.valid === true;
              unresolvedError = validatedGraph ? '' : 'Đồ thị chưa hợp lệ: ' + (result?.errors?.map((issue: { message: string }) => issue.message).join('; ') || 'Không có xác nhận hợp lệ.');
            }
            if (call.function.name === 'request_render_approval') {
              approvalDeclined = result?.approved !== true;
              if (approvalDeclined) unresolvedError = 'Người dùng không chấp thuận đề xuất render.';
              else if (unresolvedError === 'Người dùng không chấp thuận đề xuất render.') unresolvedError = '';
            }
            if (call.function.name === 'trigger_render' && result?.success === true) {
              validatedGraph = true; // trigger_render revalidates before requesting the actual run
              renderStarted = true;
            }
            if (result?.success === false || result?.error) {
              unresolvedError = String(result?.message || result?.error || 'Công cụ không thành công.');
            }
            this.emitStep({
              type: 'tool_result',
              title: `✓ Hoàn thành: ${call.function.name}`,
              toolName: call.function.name,
              toolResult: result,
              details: typeof result === 'object' ? JSON.stringify(result).slice(0, 250) : String(result),
            });
          } catch (toolErr: any) {
            result = { error: toolErr?.message || 'Lỗi thực thi công cụ' };
            unresolvedError = result.error;
            this.emitStep({
              type: 'error',
              title: `✗ Lỗi công cụ: ${call.function.name}`,
              toolName: call.function.name,
              details: result.error,
            });
          }

          messages.push({
            role: 'tool',
            name: call.function.name,
            tool_call_id: call.id,
            content: JSON.stringify(result),
          });
        }
      }

      if (!completedDialogue || !validatedGraph || unresolvedError || approvalDeclined) {
        const reason = approvalDeclined
          ? 'Người dùng đã từ chối duyệt render.'
          : unresolvedError || (!completedDialogue
            ? 'Agent đã hết lượt trước khi xác nhận hoàn thành công việc.'
            : 'Agent chưa xác minh đồ thị bằng validate_graph.');
        this.setStatus('error');
        this.emitStep({ type: 'error', title: 'Chưa hoàn tất thiết kế phim', details: reason });
        return { success: false, error: reason, summary: finalSummary };
      }
      this.setStatus('success');
      this.emitStep({
        type: 'success',
        title: renderStarted ? 'Đã gửi lệnh bắt đầu render' : 'Đồ thị điện ảnh đã được xác minh',
        details: renderStarted
          ? 'Lệnh render đã gửi tới runtime; cần theo dõi tiến trình và kiểm tra media thực trước khi nghiệm thu phim.'
          : finalSummary || 'Đồ thị đã đạt bước validate_graph; chưa kích hoạt render.',
      });
      return { success: true, summary: finalSummary };
    } catch (err: any) {
      if (signal.aborted) {
        return { success: false, error: 'Tác vụ đã bị hủy bởi người dùng.' };
      }
      this.setStatus('error');
      const errMsg = err?.message || 'Lỗi không xác định khi chạy Agent';
      this.emitStep({
        type: 'error',
        title: 'Lỗi trong quá trình Agent thực thi',
        details: errMsg,
      });
      return { success: false, error: errMsg };
    } finally {
      this.abortController = null;
    }
  }
}
