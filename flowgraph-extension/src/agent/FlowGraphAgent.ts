import { AgentClient } from './AgentClient';
import { CompletionGate } from './CompletionGate';
import {explicitMasterSignoff} from './MasterSignoff';
import { composeDirectorContext } from './context/ContextComposer';
import { isExplicitNoRenderPrompt } from './router/IntentRouter';
export { isExplicitNoRenderPrompt };
import { selectToolsForRoute } from './router/toolScoping';
import { readFilmBible, directorBibleContext } from './filmBible';
import { getGenreProfile } from './genre/GenreIntelligence';
import {
  extractCreativeBriefLock,
  hasUserBriefConstraints,
  persistCreativeBriefLock,
  readCreativeBriefLock,
  type CreativeBriefLock,
} from './brief/CreativeBriefLock';
import { AGENT_TOOLS, FlowGraphAgentToolRunner, type ToolExecutionContext } from './FlowGraphAgentTools';
import { extractYoutubeUrls, fetchYoutubeStoryboardFrames } from './youtube/YoutubeVideoAnalyzer';
import {
  fetchYoutubeShotBreakdown,
  shotBreakdownToContentParts,
  YOUTUBE_NATIVE_ADVISORY,
} from './youtube/YoutubeRemakeBridge';
import type {
  AgentExecutionOptions,
  AgentChatMessage,
  AgentContentPart,
  AgentStatus,
  AgentStep,
} from './types';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function buildFailureKey(name: string, args: Record<string, unknown>): string | undefined {
  if (name === 'build_planned_video') {
    return typeof args.planId === 'string' ? `plan:${args.planId}` : undefined;
  }
  if (!Array.isArray(args.nodes) || args.nodes.length === 0) return undefined;
  const pairs: Array<[string, string]> = [];
  for (const item of args.nodes) {
    if (!isPlainObject(item) || typeof item.alias !== 'string' || typeof item.kind !== 'string') {
      return undefined;
    }
    pairs.push([item.alias, item.kind]);
  }
  pairs.sort();
  return JSON.stringify([args.mode ?? 'reconcile', pairs]);
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  if (isPlainObject(error) && typeof error.message === 'string' && error.message) return error.message;
  return fallback;
}

const GRAPH_EDIT_TOOLS = new Set([
  'add_node',
  'import_chat_image',
  'generate_reference_image',
  'upload_media_to_canvas',
  'update_node_config',
  'connect_nodes',
  'disconnect_edge',
  'remove_node',
  'clear_canvas',
  'auto_layout',
  'build_workflow',
  'build_planned_video',
  'apply_selective_repair',
]);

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

  public async runPrompt(userPrompt: string, mediaParts: AgentContentPart[] = [], currentUserRequest: string = userPrompt): Promise<{ success: boolean; summary?: string; error?: string }> {
    const promptText = (userPrompt || '').trim();
    if (!promptText && !mediaParts.length) {
      return { success: false, error: 'Prompt hoặc media không được để trống.' };
    }
    if (mediaParts.some(part => part.type === 'image_url'
      ? !/^data:image\/jpeg;base64,/.test(part.image_url.url) || part.image_url.url.length > 400000
      : part.type === 'input_audio' ? !/^[a-zA-Z0-9+/=]+$/.test(part.input_audio.data)
        : part.text.length > 1600)) {
      return { success: false, error: 'Nội dung media không hợp lệ hoặc quá lớn.' };
    }

    this.abortController = new AbortController();
    const signal = this.abortController.signal;
    this.setStatus('running');

    this.emitStep({
      type: 'thought',
      title: 'Khởi động Đạo diễn AI',
      details: `Bắt đầu tiếp nhận kịch bản: "${promptText.slice(0, 100)}${promptText.length > 100 ? '...' : ''}"`,
    });

    const projectId = this.toolRunner.getActiveProjectId();
    const bibleContext = projectId ? directorBibleContext(readFilmBible(projectId)) : '';
    const rawUserTurn = (currentUserRequest || promptText).trim();
    let activeBriefLock: CreativeBriefLock | undefined;
    if (projectId && rawUserTurn) {
      const existingLock = readCreativeBriefLock(projectId);
      const extractedLock = extractCreativeBriefLock(rawUserTurn, {
        existingLock: existingLock ?? undefined,
        allowExplicitOverride: true,
        projectId,
      });
      if (hasUserBriefConstraints(extractedLock) || existingLock) {
        activeBriefLock = persistCreativeBriefLock(projectId, extractedLock);
      }
    }
    const directorContext = composeDirectorContext(
      rawUserTurn,
      mediaParts.length > 0,
      projectId,
      activeBriefLock
        ? {
            creativeBriefLock: activeBriefLock,
            genreProfile: getGenreProfile(activeBriefLock.genreId),
          }
        : undefined,
    );
    const effectiveUserRequest = directorContext.cleanPrompt || rawUserTurn;
    const systemPrompt = directorContext.systemPrompt;
    const savedProduction = directorContext.route==='chat'&&!/tiếp tục|tiep tuc|continue|resume|tiến độ|progress/i.test(effectiveUserRequest) ? '' : this.toolRunner.getProductionContext();
    this.toolRunner.beginDirectorContext(directorContext.loaded, directorContext.chars);
    const pinnedTag = directorContext.invokedSkills.length ? ' · Đã ghim: ' + directorContext.invokedSkills.join(' ') : '';
    const activeNames = [...directorContext.loaded, ...directorContext.customLoaded];
    this.emitStep({
      type: 'thought',
      title: 'Director OS · ' + directorContext.route + pinnedTag,
      details: activeNames.length ? 'Skills: ' + activeNames.join(', ') : 'Core only · không nạp skill không liên quan.',
    });

    const ytUrls = extractYoutubeUrls(currentUserRequest || promptText);
    let effectiveMediaParts = mediaParts;
    let nativeBreakdown = false;
    if (ytUrls.length > 0 && mediaParts.length === 0) {
      this.emitStep({
        type: 'thought',
        title: '🎬 Đang tách shot video YouTube (helper cục bộ)',
        details: ytUrls[0],
      });
      try {
        const breakdown = await fetchYoutubeShotBreakdown(ytUrls[0], signal);
        effectiveMediaParts = shotBreakdownToContentParts(breakdown);
        nativeBreakdown = true;
      } catch {
        if (signal.aborted) {
          return { success: false, error: 'Tác vụ đã bị hủy bởi người dùng.' };
        }
        this.emitStep({
          type: 'thought',
          title: 'Helper chưa sẵn sàng, dùng storyboard YouTube',
          details: 'Chuyển về lấy storyboard trực tiếp từ YouTube.',
        });
        try {
          const sampledFrames = await fetchYoutubeStoryboardFrames(ytUrls[0], signal);
          if (sampledFrames.length > 0) {
            effectiveMediaParts = sampledFrames;
          }
        } catch {
          if (signal.aborted) {
            return { success: false, error: 'Tác vụ đã bị hủy bởi người dùng.' };
          }
        }
      }
    }
    const baseYoutubeAdvisory = ytUrls.length > 0
      ? `YOUTUBE LINK DETECTED (${ytUrls[0]}): Call analyze_youtube_video first to read exact duration, aspect ratio, transcript, and feasibility verdict (CAN_BUILD / PARTIAL_BUILD / CANNOT_BUILD). Never build a workflow if verdict is CANNOT_BUILD.`
      : '';
    const youtubeAdvisory = nativeBreakdown
      ? `${baseYoutubeAdvisory}\n${YOUTUBE_NATIVE_ADVISORY}`
      : baseYoutubeAdvisory;

    const fullAutopilot = this.options.fullAutopilot === true;
    const noRenderRequested = isExplicitNoRenderPrompt(effectiveUserRequest);
    const autopilotDirective = fullAutopilot
      ? (noRenderRequested
        ? 'FULL AUTOPILOT TOOL ACCESS ENABLED, but the user explicitly requested NOT to render in this message: you may plan, build, and validate the workflow, and MUST NOT call trigger_render.'
        : 'FULL AUTOPILOT MODE ENABLED: You have full access to all tools and all approvals (including workflow replacement, destructive canvas clears, selective QC repairs, and render approvals) are auto-confirmed. For video creation requests, after plan_video_workflow -> build_planned_video -> auto_layout -> validate_graph succeed, immediately call request_render_approval and trigger_render to start video generation in the same turn. For pure Q&A questions, just answer without editing or rendering.')
      : '';
    if (fullAutopilot) {
      this.emitStep({
        type: 'thought',
        title: '⚡ Full Autopilot đang bật',
        details: noRenderRequested
          ? 'Mở toàn bộ công cụ (giữ nguyên yêu cầu không render từ prompt).'
          : `Mở toàn bộ ${AGENT_TOOLS.length} công cụ, tự duyệt canvas và tự kích hoạt render khi dựng xong workflow.`,
      });
    }

    const messages: AgentChatMessage[] = [
      { role: 'system', content: systemPrompt },
      ...(autopilotDirective ? [{ role: 'system' as const, content: autopilotDirective }] : []),
      ...(youtubeAdvisory ? [{ role: 'system' as const, content: youtubeAdvisory }] : []),
      ...(bibleContext ? [{ role: 'system' as const, content: bibleContext }] : []),
      ...(savedProduction ? [{role:'system' as const,content:savedProduction}] : []),
      ...(effectiveMediaParts.length
        ? [{role:'user' as const,content:[
            {type:'text' as const,text:promptText || 'Phân tích media đính kèm theo yêu cầu người dùng.'},
            ...effectiveMediaParts]}]
        : [{role:'user' as const,content:promptText}]),
    ];

    // Complex filmmaking plans may require many inspection/build/validation turns.
    const maxTurns = Math.min(80, Math.max(1, this.options.maxTurns ?? 48));
    const completion=new CompletionGate(effectiveUserRequest);
    const activeTools = fullAutopilot
      ? [...AGENT_TOOLS]
      : selectToolsForRoute(directorContext.route, AGENT_TOOLS, {
        hasMedia: effectiveMediaParts.length > 0,
        hasQcIntent: completion.intent.qc,
        hasMasterIntent: completion.intent.master,
        genreId: directorContext.genreId,
      });
    let completionRetries=0;
    let turnCount = 0;
    let finalSummary = '';
    let continuedText = '';
    const priorTextSegments: string[] = [];
    const mergeInterleavedText = (segments: readonly string[], current: string): string => {
      const cleanedCurrent = current.trim();
      const kept: string[] = [];
      for (const raw of segments) {
        const seg = raw.trim();
        if (!seg) continue;
        if (cleanedCurrent && cleanedCurrent.includes(seg)) continue;
        if (kept.includes(seg)) continue;
        kept.push(seg);
      }
      if (cleanedCurrent) kept.push(cleanedCurrent);
      return kept.join('\n\n');
    };
    let completedDialogue = false;
    let validatedGraph = false;
    let graphEditAttempted = false;
    let builtGraphIdentity: string | undefined;
    let renderStarted = false;
    let unresolvedError = '';
    let unresolvedErrorTool = '';
    let plannerError = '';
    let buildError = '';
    let failedBuildKey: string | undefined;
    const isBuildTool = (name: string) => name === 'build_workflow' || name === 'build_planned_video';
    const recordToolFailure = (name: string, message: string, args: Record<string, unknown> = {}) => {
      if (name === 'plan_video_workflow') plannerError = message;
      else if (isBuildTool(name)) {
        buildError = message;
        failedBuildKey = buildFailureKey(name, args);
      } else {
        unresolvedError = message;
        unresolvedErrorTool = name;
      }
    };
    let approvalDeclined = false;

    try {
      // Explicit sign-off is a bounded deterministic engine path. No LLM-generated
      // approval, extra Generate, or indefinite planning round trip.
      if (explicitMasterSignoff(currentUserRequest)) {
        const execute = async (name: string, args: Record<string, unknown> = {}) => {
          if (signal.aborted) throw Error('AGENT_ABORTED');
          this.emitStep({ type: 'tool_call', title: 'Thực thi: ' + name, toolName: name, toolArgs: args });
          const rawResult: unknown =
            name === 'authorize_master_signoff'
              ? this.toolRunner.authorizeMasterSignoff(currentUserRequest)
              : await this.toolRunner.executeTool(name, args, signal);
          const result = isPlainObject(rawResult) ? rawResult : {};
          this.emitStep({
            type: 'tool_result',
            title: (result.success === true ? 'Hoàn thành: ' : 'Lỗi: ') + name,
            toolName: name,
            toolResult: result,
          });
          if (result.success !== true) {
            throw Error(typeof result.error === 'string' ? result.error : 'MASTER_TOOL_FAILED');
          }
          return result;
        };
        await execute('get_quality_action_plan');
        const signoff = await execute('authorize_master_signoff');
        const sources = await execute('get_master_sources');
        const sourceList = Array.isArray(sources.sources) ? sources.sources : [];
        const firstSource = isPlainObject(sourceList[0]) ? sourceList[0] : undefined;
        if (sourceList.length !== 1 || !firstSource) throw Error('MASTER_SELECT_VERIFIED_STITCH');
        const prepared = await execute('prepare_master', { nodeId: firstSource.nodeId });
        if (!prepared.downloadReady || typeof prepared.masterId !== 'string') {
          throw Error('MASTER_LOUDNESS_NOT_ACCEPTABLE');
        }
        const preparedReceipt = isPlainObject(prepared.receipt) ? prepared.receipt : undefined;
        const verified = await execute('verify_master', { masterId: prepared.masterId });
        const verifiedReceipt = isPlainObject(verified.receipt) ? verified.receipt : undefined;
        if (!verified.downloadReady || !verifiedReceipt || verifiedReceipt.sha256 !== preparedReceipt?.sha256) {
          throw Error('MASTER_VERIFY_RECEIPT_MISMATCH');
        }
        const downloaded = await execute('download_master', {
          masterId: prepared.masterId,
          filename: 'FlowGraph-master-signoff-review',
        });
        if (
          !Number.isSafeInteger(downloaded.downloadId) ||
          downloaded.sha256 !== verifiedReceipt.sha256 ||
          downloaded.bytes !== verifiedReceipt.bytes
        ) {
          throw Error('MASTER_DOWNLOAD_RECEIPT_MISMATCH');
        }
        this.setStatus('success');
        const summary =
          'SIGN_OFF_OVERRIDE: Đã tải master kỹ thuật theo nghiệm thu bản dựng hiện tại; QC hình ảnh vẫn là ' +
          String(signoff.sampleGate ?? 'UNVERIFIED') +
          '. File: ' +
          String(downloaded.filename ?? '') +
          ' | SHA-256: ' +
          String(downloaded.sha256 ?? '');
        this.emitStep({ type: 'success', title: 'Master kỹ thuật đã tải xuống', details: summary });
        return { success: true, summary };
      }
      while (turnCount < maxTurns) {
        if (signal.aborted) {
          return { success: false, error: 'Tác vụ đã bị hủy bởi người dùng.' };
        }

        turnCount++;
        const onStream=this.options.onStream;
        const composeRoundText = (roundText: string) =>
          mergeInterleavedText(priorTextSegments, (continuedText ? `${continuedText}\n` : '') + roundText);
        if(onStream)onStream({round:turnCount,phase:'receiving',text:composeRoundText(''),tools:[]});
        const response = onStream
          ? await this.client.chat(messages, activeTools, signal, snapshot=>{if(!signal.aborted)onStream({...snapshot,text:composeRoundText(snapshot.text),round:turnCount,phase:'receiving'});})
          : await this.client.chat(messages, activeTools, signal);
        if(signal.aborted)return {success:false,error:'Tác vụ đã bị hủy bởi người dùng.'};
        const rawRoundContent = typeof response.message.content === 'string' ? response.message.content : '';
        if(onStream)onStream({round:turnCount,phase:'settled',text:composeRoundText(rawRoundContent),tools:[]});
        const assistantMsg = response.message;
        // Never execute partially emitted tool JSON or report a truncated
        // response as a completed action.
        if (response.finishReason === 'length') {
          if (assistantMsg.tool_calls?.length) {
            messages.push({role:'user',content:
              'Your previous response was truncated before a complete tool call. Retry with a COMPLETE valid tool call. ' +
              'For video, use plan_video_workflow then build_planned_video with planId. Never split dependent reference nodes and shots into unlinked chunks. No tools were executed.'});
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

        if (typeof assistantMsg.content === 'string' && assistantMsg.content) {
          this.emitStep({
            type: 'thought',
            title: turnCount === 1 ? '🎬 Bản Định Hướng Đạo Diễn (Director’s Treatment)' : `Tư duy phân cảnh (Lượt ${turnCount})`,
            details: assistantMsg.content,
          });
          const roundSegment = ((continuedText ? continuedText + '\n' : '') + assistantMsg.content).trim();
          finalSummary = mergeInterleavedText(priorTextSegments, roundSegment);
          if (assistantMsg.tool_calls && assistantMsg.tool_calls.length > 0 && roundSegment && !priorTextSegments.includes(roundSegment)) {
            priorTextSegments.push(roundSegment);
          }
          continuedText = '';
        }

        const toolCalls = assistantMsg.tool_calls;
        if (!toolCalls || toolCalls.length === 0) {
          const missing=completion.next();
          if(missing){
            if(approvalDeclined||++completionRetries>3){unresolvedError='COMPLETION_GATE_BLOCKED: '+missing;break;}
            messages.push({role:'user',content:'Engine completion gate: task incomplete. Required next step: '+missing+'. Use actual tools, preserve approvals; never claim final export without download receipt.'});
            continue;
          }
          completedDialogue = true;
          break;
        }

        for (const call of toolCalls) {
          if (signal.aborted) {
            return { success: false, error: 'Tác vụ đã bị hủy bởi người dùng.' };
          }

          let args: Record<string, unknown> = {};
          try {
            const parsedArgs: unknown = JSON.parse(call.function.arguments || '{}');
            if (!isPlainObject(parsedArgs)) {
              throw new Error('NON_OBJECT_TOOL_ARGUMENTS');
            }
            args = parsedArgs;
          } catch {
            const result = { success: false, error: 'INVALID_TOOL_ARGUMENTS',
              message: 'Công cụ trả tham số JSON không hợp lệ. Không thực thi thao tác; hãy gửi lại đúng định dạng.' };
            recordToolFailure(call.function.name,result.message);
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

          let result: unknown;
          try {
            if(call.function.name==='trigger_render'&&(buildError||plannerError||(graphEditAttempted&&!validatedGraph)))result={success:false,error:'WORKFLOW_BUILD_NOT_VERIFIED'};
            else if(!completion.permits(call.function.name,args))result={success:false,error:'COMPLETION_GATE_ORDER_BLOCKED'};
            else result = await this.toolRunner.executeTool(call.function.name, args, signal);
            if(signal.aborted)return {success:false,error:'Tác vụ đã bị hủy bởi người dùng.'};
            completion.observe(call.function.name,result);
            const resultObj = isPlainObject(result) ? result : undefined;
            if(resultObj?.success===true&&!resultObj.error){
              if(call.function.name==='plan_video_workflow')plannerError=resultObj.buildable===false?'SCRIPT_QUALITY_GATE_BLOCKED: revise screenplay before building':'';
              if(unresolvedError&&unresolvedErrorTool===call.function.name){unresolvedError='';unresolvedErrorTool='';}
              if(isBuildTool(call.function.name)&&resultObj.changed===true&&resultObj.validated===true){
                const compiled=call.function.name==='build_planned_video'||resultObj.recovery==='COMPILED_PLAN_APPLIED';
                if(compiled){plannerError='';buildError='';failedBuildKey=undefined;}
                else if(failedBuildKey!==undefined&&(!plannerError||failedBuildKey===buildFailureKey(call.function.name,args))){buildError='';failedBuildKey=undefined;}
              }
            }
            if (GRAPH_EDIT_TOOLS.has(call.function.name)) {
              if (resultObj?.success === true && resultObj.changed !== false) {
                graphEditAttempted = true;
                builtGraphIdentity=this.toolRunner.getGraphIdentity();
                // auto_layout only updates visual x/y positions, not graph structure or node config.
                if (call.function.name !== 'auto_layout') {
                  // A candidate pass is not a receipt for the committed graph.
                  validatedGraph = call.function.name==='apply_selective_repair' && resultObj.validated === true;
                }
              }
            }
            if (call.function.name === 'validate_graph') {
              validatedGraph = resultObj?.valid === true;
              if (validatedGraph) {
                // Re-anchor builtGraphIdentity to the committed graph just validated so benign
                // pre-validation UI normalizations (e.g. account serviceTier sync) do not trigger
                // false WORKFLOW_GRAPH_CHANGED_AFTER_BUILD failures while post-validation edits still do.
                builtGraphIdentity = this.toolRunner.getGraphIdentity();
                if (unresolvedError.startsWith('Đồ thị chưa hợp lệ: ')) { unresolvedError = ''; unresolvedErrorTool = ''; }
              } else {
                const rawErrors = Array.isArray(resultObj?.errors) ? resultObj.errors : [];
                const errorText = rawErrors
                  .map((issue) => (isPlainObject(issue) && typeof issue.message === 'string' ? issue.message : ''))
                  .filter(Boolean)
                  .join('; ');
                unresolvedError = 'Đồ thị chưa hợp lệ: ' + (errorText || 'Không có xác nhận hợp lệ.');
                unresolvedErrorTool = 'validate_graph';
              }
            }
            if (call.function.name === 'request_render_approval') {
              approvalDeclined = resultObj?.approved !== true;
              if (approvalDeclined) unresolvedError = 'Người dùng không chấp thuận đề xuất render.';
              else if (unresolvedError === 'Người dùng không chấp thuận đề xuất render.') unresolvedError = '';
            }
            if (call.function.name === 'trigger_render' && resultObj?.success === true) {
              validatedGraph = true; // trigger_render revalidates before requesting the actual run
              renderStarted = true;
              builtGraphIdentity = this.toolRunner.getGraphIdentity();
            }
            const hasToolFailure = resultObj?.success === false || Boolean(resultObj?.error);
            if (hasToolFailure) {
              recordToolFailure(call.function.name,String(resultObj?.message || resultObj?.error || 'Công cụ không thành công.'),args);
            }
            this.emitStep({
              type: 'tool_result',
              title: hasToolFailure
                ? `Không thể hoàn thành: ${call.function.name}`
                : `✓ Hoàn thành: ${call.function.name}`,
              toolName: call.function.name,
              toolResult: result,
              details: typeof result === 'object' ? JSON.stringify(result).slice(0, 250) : String(result),
            });
          } catch (toolErr: unknown) {
            const message = errorMessage(toolErr, 'Lỗi thực thi công cụ');
            result = { error: message };
            recordToolFailure(call.function.name, message, args);
            this.emitStep({
              type: 'error',
              title: `✗ Lỗi công cụ: ${call.function.name}`,
              toolName: call.function.name,
              details: message,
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

      // A chat answer (or a read-only inspection) is not a graph-edit operation.
      // Only mutations and graph-bound operations require a validation receipt.
      if(graphEditAttempted&&!renderStarted&&builtGraphIdentity!==this.toolRunner.getGraphIdentity()){validatedGraph=false;buildError=buildError||'WORKFLOW_GRAPH_CHANGED_AFTER_BUILD';}
      if (!completedDialogue || (graphEditAttempted && !validatedGraph) || unresolvedError || plannerError || buildError || approvalDeclined) {
        const reason = approvalDeclined
          ? 'Người dùng đã từ chối duyệt render.'
          : buildError || plannerError || unresolvedError || (!completedDialogue
            ? 'Agent đã hết lượt trước khi xác nhận hoàn thành công việc.'
            : 'Agent đã thao tác trên đồ thị nhưng chưa xác minh bằng validate_graph.');
        this.setStatus('error');
        this.emitStep({ type: 'error', title: 'Chưa hoàn tất thiết kế phim', details: reason });
        return { success: false, error: reason, summary: finalSummary };
      }
      this.setStatus('success');
      this.emitStep({
        type: 'success',
        title: renderStarted ? 'Đã gửi lệnh bắt đầu render'
          : graphEditAttempted ? 'Đã xác minh đồ thị' : 'Đã trả lời',
        details: renderStarted
          ? 'Lệnh render đã gửi tới runtime; cần theo dõi tiến trình và kiểm tra media thực trước khi nghiệm thu phim.'
          : finalSummary || (graphEditAttempted
            ? 'Đồ thị đã được validate_graph xác minh.'
            : 'Đã trả lời yêu cầu trò chuyện.'),
      });
      return { success: true, summary: finalSummary };
    } catch (err: unknown) {
      if (signal.aborted) {
        return { success: false, error: 'Tác vụ đã bị hủy bởi người dùng.' };
      }
      this.setStatus('error');
      const errMsg = errorMessage(err, 'Lỗi không xác định khi chạy Agent');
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
