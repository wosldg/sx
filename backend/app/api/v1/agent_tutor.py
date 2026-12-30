"""
智能辅导多智能体 API 路由
主路由 Agent → 4 个专业 Agent 协同架构
"""
import uuid
import json
from pathlib import PurePath
from typing import Optional, List, Dict, Any

from fastapi import APIRouter, Depends, Path, HTTPException
from fastapi.responses import StreamingResponse, FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.assessment import ApiResponse
from app.api.dependencies import get_current_user
from app.core.database import get_db
from app.models import User
from app.models.behavior import ErrorBook
from app.services.agent_router import agent_router, RouteDecision
from app.services.knowledge_agent import knowledge_agent
from app.services.code_agent import code_agent
from app.services.multimodal_agent import multimodal_agent
from app.services.analysis_agent import analysis_agent
from app.services.model_fallback import model_fallback, degrade_recognition_to_friendly


router = APIRouter(prefix="/tutor/agent", tags=["智能辅导-多智能体"])


# ─── 请求模型 ──────────────────────────────────────

class AgentQueryRequest(BaseModel):
    question: str = Field(..., description="用户问题")
    mode: Optional[str] = Field(None, description="显式模式：code/multimodal")
    has_image: bool = Field(False, description="是否包含图片")
    knowledge_point_id: Optional[str] = Field(None, description="关联知识点ID")
    answer_mode: Optional[str] = Field(None, description="解答模式：guide/direct/video")
    student_id: Optional[str] = Field(None, description="学生ID（用于学情分析）")
    conversation_context: Optional[str] = Field(None, description="对话上下文")
    skill_type: Optional[str] = Field(None, description="技能标签类型：image/diagram/mindmap/knowledge_graph/whiteboard，命中即强制走对应能力链路")
    audience: Optional[str] = Field(None, description="使用角色：student/teacher（教师端按教研视角生成讲解与任务）")
    teacher_task: Optional[str] = Field(None, description="教师端任务：variant（变式命题）")


class CodeExerciseRequest(BaseModel):
    question: str = Field(..., description="用户问题")
    sub_intent: str = Field("generate", description="子意图：generate/debug/explain")
    knowledge_point: str = Field("", description="关联知识点")
    code_snippet: str = Field("", description="代码片段（调试用）")
    difficulty: str = Field("medium", description="难度：easy/medium/hard")


class MultimodalGenerateRequest(BaseModel):
    topic: str = Field(..., description="主题")
    diagram_type: str = Field("flow_chart", description="图表类型：flow_chart/architecture/mindmap")
    content: str = Field("", description="补充内容")
    question: str = Field("", description="关联问题（用于视频脚本）")


class VideoGenerateRequest(BaseModel):
    topic: str = Field(..., description="视频主题")
    question: str = Field("", description="关联问题")


class WhiteboardValidateRequest(BaseModel):
    session_id: str = Field(..., description="白板会话ID")
    step_index: int = Field(..., description="步骤序号")
    step_content: str = Field(..., description="步骤内容（OCR识别文本）")
    expected_answer: str = Field("", description="期望答案（可选）")


# ─── 端点 ──────────────────────────────────────────

@router.post("/query", response_model=ApiResponse)
async def agent_query(body: AgentQueryRequest, current_user: User = Depends(get_current_user)):
    """主路由入口 - 三步意图识别后分发到专业 Agent"""
    # 引导模式（苏格拉底式）：无需意图路由，直接走引导会话（分步提问 + 作答评估）
    if body.answer_mode == "guide":
        result = await _dispatch_guide(body, current_user)
        return ApiResponse(
            success=True,
            message="引导请求已处理",
            data={
                "query_id": str(uuid.uuid4()),
                "routed_agent": "guide",
                "intent": "guide",
                "confidence": 1.0,
                "from_keyword": False,
                "result": result,
            },
        )

    # Step0-3: 意图识别（skill_type 技能标签强制路由 > 规则覆盖 > 关键词 > LLM 兜底）
    decision = await agent_router.route(
        question=body.question,
        mode=body.mode,
        has_image=body.has_image,
        knowledge_point_id=body.knowledge_point_id,
        answer_mode=body.answer_mode,
        skill_type=body.skill_type,
    )

    # 分发到对应 Agent
    if decision.agent == "knowledge":
        result = await _dispatch_knowledge(body, current_user, decision)
    elif decision.agent == "code":
        result = await _dispatch_code(body, decision)
    elif decision.agent == "multimodal":
        result = await _dispatch_multimodal(body, decision)
    elif decision.agent == "whiteboard":
        result = await _dispatch_whiteboard(body)
    elif decision.agent == "analysis":
        result = await _dispatch_analysis(body, current_user, decision)
    else:
        result = {"error": "未知路由"}

    return ApiResponse(
        success=True,
        message="辅导请求已处理",
        data={
            "query_id": str(uuid.uuid4()),
            "routed_agent": decision.agent,
            "intent": decision.intent,
            "confidence": decision.confidence,
            "from_keyword": decision.from_keyword,
            "result": result,
        },
    )


def _detect_tutor_state(question: str) -> str:
    """意图检测：根据用户问题关键词确定状态机阶段（与 knowledge_agent.process 保持一致）"""
    q = question or ""
    if any(kw in q for kw in ['举例', '例子', '举个', '具体', '生活中的', '实际应用']):
        return "example"
    if any(kw in q for kw in ['出一题', '练习题', '做一道', '考一考', '题目', '刷题']):
        return "practice"
    if any(kw in q for kw in ['总结', '复习', '回顾', '要点']):
        return "summary"
    if any(kw in q for kw in ['解释', '讲解', '什么是', '定义', '原理', '怎么', '为什么']):
        return "explain"
    return "identify"


@router.post("/stream")
async def agent_stream(body: AgentQueryRequest, current_user: User = Depends(get_current_user)):
    """SSE 流式辅导 - 增量 token 输出（meta 元数据 + token 增量 + done 结束）"""
    async def event_generator():
        is_teacher = body.audience == "teacher"
        if is_teacher and body.teacher_task == "variant":
            # 教师端「变式命题」：不经过意图路由，固定走知识点链路 + 变式题提示词
            decision = RouteDecision(
                agent="knowledge", intent="teacher_variant",
                metadata={"teacher_task": "variant"}, confidence=1.0, from_keyword=True,
            )
        else:
            decision = await agent_router.route(
                question=body.question,
                mode=body.mode,
                has_image=body.has_image,
                knowledge_point_id=body.knowledge_point_id,
                answer_mode=body.answer_mode,
                skill_type=body.skill_type,
            )

        # 发送路由决策事件
        yield f"data: {json.dumps({'type': 'route', 'agent': decision.agent, 'intent': decision.intent})}\n\n"

        # 根据 Agent 类型生成流式输出
        if decision.agent == "knowledge" and decision.intent in ("knowledge_graph", "image_query"):
            # 知识图谱/图片答疑链路：结构化整体返回（result 事件），供前端渲染图谱卡片
            result = await _dispatch_skill_knowledge(body, decision)
            yield f"data: {json.dumps({'type': 'result', 'content': result}, ensure_ascii=False)}\n\n"
        elif decision.agent == "whiteboard":
            # 解题白板链路：分步解题结构（steps + answer），result 事件返回
            result = await _dispatch_whiteboard(body)
            yield f"data: {json.dumps({'type': 'result', 'content': result}, ensure_ascii=False)}\n\n"
        elif decision.agent == "knowledge" and not body.skill_type:
            # 复用与非流式一致的主题提取 + 状态机阶段检测，先发送 meta 元数据事件
            from app.services.question_analyzer import question_analyzer
            from app.services.rag_service import rag_service
            from app.services.knowledge_agent import STATE_PROMPTS
            try:
                analysis = question_analyzer.analyze_question(body.question)
                kp = (analysis.get("knowledge_points") or [""])[0]
            except Exception:
                kp = ""
            is_variant = is_teacher and body.teacher_task == "variant"
            state = "explain" if is_teacher else _detect_tutor_state(body.question)
            # identify 是元状态（只输出 JSON 分析），流式讲解时映射为 explain，避免把分析 JSON 泄漏给用户
            if state == "identify":
                state = "explain"
            # 教师端不展示学生学习阶段（识别/讲解/举例/练习/总结），meta.state 置空
            meta_state = "" if is_teacher else state
            yield f"data: {json.dumps({'type': 'meta', 'knowledge_point': kp, 'state': meta_state})}\n\n"
            sp = STATE_PROMPTS.get(state, STATE_PROMPTS["explain"])
            if is_teacher and is_variant:
                prompt_text = (
                    f"请围绕以下主题或原题设计一组分层变式题，用于课堂练习或作业分层。\n\n"
                    f"主题/原题：{body.question}\n\n"
                    f"相关知识点：{kp or '（未识别）'}\n\n"
                    f"要求：\n"
                    f"1. 共 3-4 道，由浅入深：基础巩固 → 方法迁移 → 综合拓展，并标注每道题的建议难度；\n"
                    f"2. 若输入为具体题目，第 1 道保留原题作为母题，再逐步改变条件/设问/背景进行变式；\n"
                    f"3. 每道题给出：题目、答案、详细解析、变式意图（改动点与考查目标）；\n"
                    f"4. 题目表述规范、数学正确，可直接用于教案或试卷；\n"
                    f"5. 用清晰的小标题与列表分点排版，不要输出与题目无关的寒暄。"
                )
            elif is_teacher:
                prompt_text = (
                    f"请以教师备课的视角，针对以下内容进行教学级讲解。\n\n"
                    f"教师问题/主题：{body.question}\n\n"
                    f"相关知识点：{kp or '（未识别）'}\n\n"
                    f"要求：\n"
                    f"1. 若教师提出具体题目，先给出完整解答步骤与最终答案，再作教学延伸；\n"
                    f"2. 核心概念与知识结构（定义、定理/公式、关键结论及其联系）；\n"
                    f"3. 教学重点与难点，以及突破策略；\n"
                    f"4. 学生常见误区与易错点（说明原因与纠正方法）；\n"
                    f"5. 课堂引入与生活实例建议（说明适用教学环节与设计意图）；\n"
                    f"6. 教学建议（课时安排、活动设计、与课标/高考的衔接）。"
                )
            # explain 以学生原始问题为主输入，确保针对性解答/讲解，而非仅解释概念
            elif state == "explain":
                prompt_text = (
                    f"请针对学生的问题进行详细讲解与解答。\n\n"
                    f"学生问题：{body.question}\n\n"
                    f"相关知识点：{kp or '（未识别）'}\n\n"
                    f"要求：先直接回答/解答问题（若是计算题给出完整步骤与最终结果），再展开相关知识点（定义、原理、联系）；有多个子问题时逐一作答。"
                )
            else:
                try:
                    prompt_text = sp["prompt"].format(question=body.question, knowledge_point=kp or body.question)
                except Exception:
                    prompt_text = sp["prompt"]
            try:
                grounding = rag_service.build_grounding_context(kp) if kp else None
                grounding_text = (grounding or {}).get("flat_knowledge_text", "")
            except Exception:
                grounding_text = ""
            latex_rule = (
                "所有数学公式必须使用 LaTeX 格式书写：行内公式用 $...$ 包裹，独立公式用 $$...$$ 包裹（每个公式保持在同一行）；"
                "不要用 Unicode 特殊符号（如 ′ ² ³ √ ≤ ≥ ± → 等）代替公式，变量、函数与运算符号一律用标准 LaTeX 记法（如 $f'(x)$、$x^2$、$\\sqrt{2}$、$\\frac{1}{2}$）。"
            )
            if is_teacher:
                system_content = (
                    "你是一位资深高中数学教研员，服务的对象是一线数学教师。回答要立足备课与教研：概念准确、结构清晰、结论可直接用于课堂；"
                    "主动指出重点难点、学生易错点与教学处理建议，语言精炼专业。" + latex_rule
                )
            else:
                system_content = "你是一个专业的高中数学辅导老师。请用清晰易懂的语言回答学生的问题，结合实例进行讲解。" + latex_rule
            if grounding_text:
                label = "以下是相关教材内容，可作为备课参考：" if is_teacher else "以下是相关教材内容，请结合讲解："
                system_content += f"\n\n{label}\n{grounding_text}"
            messages = [
                {"role": "system", "content": system_content},
                {"role": "user", "content": prompt_text},
            ]
            if is_teacher:
                stream_max_tokens = 4096 if is_variant else 3000
                stream_temperature = 0.4
            else:
                stream_max_tokens = 3000 if state == "explain" else sp.get("max_tokens", 4096)
                stream_temperature = sp.get("temperature", 0.5)
            async for token in model_fallback.generate_stream(messages, temperature=stream_temperature, max_tokens=stream_max_tokens):
                yield f"data: {json.dumps({'type': 'token', 'content': token})}\n\n"
        elif decision.agent == "knowledge" or decision.agent == "code":
            messages = _build_knowledge_messages(body) if decision.agent == "knowledge" else _build_code_messages(body)
            async for token in model_fallback.generate_stream(messages, temperature=0.5, max_tokens=2000):
                yield f"data: {json.dumps({'type': 'token', 'content': token})}\n\n"
        else:
            # 其他类型（含技能链路）先走非流式，再以 result 事件整体返回
            result = await _dispatch_simple(body, decision)
            yield f"data: {json.dumps({'type': 'result', 'content': result})}\n\n"

        yield f"data: {json.dumps({'type': 'done'})}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/analysis/{student_id}", response_model=ApiResponse)
async def get_analysis(
    student_id: str = Path(..., description="学生ID"),
    current_user: User = Depends(get_current_user),
):
    """学情分析 - 四维诊断"""
    result = await analysis_agent.analyze(student_id)
    return ApiResponse(
        success=True,
        message="学情分析完成",
        data=result,
    )


@router.post("/code-exercise", response_model=ApiResponse)
async def code_exercise(body: CodeExerciseRequest, current_user: User = Depends(get_current_user)):
    """代码练习 - 出题/调试/生成"""
    result = await code_agent.process(
        question=body.question,
        sub_intent=body.sub_intent,
        knowledge_point=body.knowledge_point,
        code_snippet=body.code_snippet,
        difficulty=body.difficulty,
    )
    return ApiResponse(
        success=True,
        message="代码练习已处理",
        data=result,
    )


@router.post("/multimodal-generate", response_model=ApiResponse)
async def multimodal_generate(body: MultimodalGenerateRequest, current_user: User = Depends(get_current_user)):
    """多模态生成 - 示意图/视频脚本"""
    try:
        if body.question:
            result = await multimodal_agent.generate_video_script(body.topic, body.question)
        else:
            result = await multimodal_agent.generate_diagram(body.topic, body.diagram_type, body.content)

        # 移除可能导致序列化问题的 SVG 字段
        result.pop("fallback_svg", None)

        return ApiResponse(
            success=result.get("success", True),
            message="多模态生成完成",
            data=result,
        )
    except Exception as e:
        return ApiResponse(
            success=False,
            message=f"多模态生成失败：{str(e)}",
            data={"error": str(e)},
        )


@router.post("/video-generate", response_model=ApiResponse)
async def video_generate(body: VideoGenerateRequest, current_user: User = Depends(get_current_user)):
    """视频教学：先生成微讲解脚本，再按场景逐个提交可灵文生视频任务（异步生成，前端轮询）"""
    from app.services.video_generation_service import video_generation_service

    try:
        script_result = await multimodal_agent.generate_video_script(body.topic, body.question or body.topic)
        script = script_result.get("video_script")
        kling_configured = video_generation_service.is_configured()
        tasks: List[Dict[str, Any]] = []
        if kling_configured and script and script.get("scenes"):
            for scene in script["scenes"]:
                visual = str(scene.get("visual") or "").strip()
                narration = str(scene.get("narration") or "").strip()
                prompt = f"高中数学微讲解视频画面，板书风格教学演示：{visual or body.topic}。画面简洁清晰，数学公式与文字可读，教育风格，节奏平缓。"
                try:
                    t = await video_generation_service.submit_text2video(prompt, negative_prompt="模糊，扭曲，低质量，水印，乱码文字")
                    if t.get("task_id"):
                        tasks.append({
                            "scene_index": scene.get("index", len(tasks) + 1),
                            "task_id": t["task_id"],
                            "prompt": prompt,
                            "narration": narration,
                            "duration": scene.get("duration"),
                        })
                    else:
                        tasks.append({"scene_index": scene.get("index", len(tasks) + 1), "task_id": "", "prompt": prompt, "narration": narration, "error": "可灵未返回任务ID"})
                except Exception as e:
                    tasks.append({"scene_index": scene.get("index", len(tasks) + 1), "task_id": "", "prompt": prompt, "narration": narration, "error": str(e)})
        return ApiResponse(
            success=True,
            message="视频生成任务已提交" if tasks else "已生成视频脚本（可灵未配置或提交失败）",
            data={"video_script": script, "tasks": tasks, "kling_configured": kling_configured},
        )
    except Exception as e:
        return ApiResponse(success=False, message=f"视频生成失败：{str(e)}", data={"error": str(e)})


@router.get("/video-status/{task_id}", response_model=ApiResponse)
async def video_status(task_id: str, current_user: User = Depends(get_current_user)):
    """查询可灵视频任务状态（前端轮询）"""
    from app.services.video_generation_service import video_generation_service

    try:
        data = await video_generation_service.get_task(task_id)
        status = data.get("task_status")
        video_url = None
        if status == "succeeded":
            videos = ((data.get("task_result") or {}).get("videos")) or []
            if videos:
                video_url = videos[0].get("url")
        return ApiResponse(
            success=True,
            message="查询完成",
            data={"task_status": status, "video_url": video_url, "task_status_msg": data.get("task_status_msg") or ""},
        )
    except Exception as e:
        return ApiResponse(success=False, message=f"任务查询失败：{str(e)}", data={"error": str(e)})


class VideoRenderRequest(BaseModel):
    topic: str = Field(..., description="视频主题")
    question: str = Field("", description="关联问题")


@router.post("/video-render", response_model=ApiResponse)
async def video_render(body: VideoRenderRequest, current_user: User = Depends(get_current_user)):
    """视频教学（本地渲染）：脚本 → 场景 HTML → HyperFrames 渲染 MP4，异步任务，前端轮询"""
    from app.services.video_render_service import video_render_service

    try:
        task_id = video_render_service.create_task(body.topic, body.question or body.topic)
        return ApiResponse(success=True, message="视频渲染任务已创建", data={"task_id": task_id, "status": "scripting"})
    except Exception as e:
        return ApiResponse(success=False, message=f"视频渲染任务创建失败：{str(e)}", data={"error": str(e)})


@router.get("/video-render/{task_id}", response_model=ApiResponse)
async def video_render_status(task_id: str, current_user: User = Depends(get_current_user)):
    """查询视频渲染任务状态（前端轮询）"""
    from app.services.video_render_service import video_render_service

    t = video_render_service.get_task(task_id)
    if not t:
        return ApiResponse(success=False, message="任务不存在（后端可能已重启）", data={"error": "not found"})
    return ApiResponse(
        success=True,
        message="查询完成",
        data={"status": t["status"], "video_url": t.get("video_url", ""), "error": t.get("error", ""), "topic": t.get("topic", "")},
    )


@router.get("/video-file/{file_name}")
async def video_file(file_name: str, current_user: User = Depends(get_current_user)):
    """下载/播放已渲染的 MP4 视频"""
    from app.services.video_render_service import VIDEO_DIR

    safe = PurePath(file_name).name  # 防路径穿越
    p = VIDEO_DIR / safe
    if not p.exists():
        raise HTTPException(status_code=404, detail="视频不存在")
    return FileResponse(str(p), media_type="video/mp4", filename=safe)


@router.post("/whiteboard-validate", response_model=ApiResponse)
async def whiteboard_validate(body: WhiteboardValidateRequest, current_user: User = Depends(get_current_user)):
    """手写白板步骤校验"""
    prompt = f"""你是一名数学老师，请批改学生某一步骤的作答：

步骤序号：{body.step_index}
学生作答：{body.step_content}
该步参考答案：{body.expected_answer or "无（请依据数学正确性判断）"}

请判断：
1. 学生作答是否正确（提供了参考答案时以其为主要判分依据；数学上等价的写法也算正确）
2. 如有错误，指出具体问题
3. 给出改进建议（提示思路即可，不要直接给出完整参考答案）

输出 JSON 格式：
{{"is_correct": true/false, "feedback": "反馈内容", "suggestion": "改进建议"}}"""

    e = None
    try:
        from app.services.llm_service import llm_service
        import json as json_mod

        result = await llm_service.generate(prompt, temperature=0.2, max_tokens=500)
        if result:
            result = result.strip()
            if result.startswith("```"):
                result = result.split("\n", 1)[1] if "\n" in result else result
                if result.endswith("```"):
                    result = result[:-3]
            validation = json_mod.loads(result)
            return ApiResponse(
                success=True,
                message="步骤校验完成",
                data={
                    "is_correct": validation.get("is_correct", True),
                    "feedback": validation.get("feedback", ""),
                    "suggestion": validation.get("suggestion", ""),
                },
            )
    except Exception as exc:
        e = exc

    # 降级兜底
    degraded = degrade_recognition_to_friendly(str(e) if e is not None else "校验失败")
    return ApiResponse(
        success=False,
        message=degraded["message"],
        data=degraded,
    )


# ─── 内部调度函数 ──────────────────────────────────

async def _dispatch_knowledge(body: AgentQueryRequest, user: User, decision) -> Dict[str, Any]:
    """分发到知识点辅导 Agent"""
    # 技能链路特殊处理：知识图谱/图片答疑 直接生成友好讲解文本，禁止返回原始 JSON
    if decision.intent in ("knowledge_graph", "image_query"):
        return await _dispatch_skill_knowledge(body, decision)

    state = knowledge_agent.create_session(
        user_id=str(user.id),
        question=body.question,
    )

    # 先用 question_analyzer 分析题目
    analysis = None
    try:
        from app.services.question_analyzer import question_analyzer
        analysis = question_analyzer.analyze_question(body.question)
        state.knowledge_points = analysis.get("knowledge_points", [])
    except Exception:
        pass

    # 处理辅导请求（传入 question 作为 user_input 以触发意图检测）
    result = await knowledge_agent.process(state.session_id, user_input=body.question)
    return result


async def _dispatch_guide(body: AgentQueryRequest, user: User) -> Dict[str, Any]:
    """苏格拉底引导模式：创建引导会话（返回首个引导问题）或提交当前步骤作答（评估 + 下一步）"""
    from app.services.socratic_guide_service import socratic_guide_service
    from app.services.question_analyzer import question_analyzer

    # 解析对话上下文，判断是否为已有会话的后续作答
    session_id = None
    if body.conversation_context:
        try:
            ctx = json.loads(body.conversation_context)
            session_id = ctx.get("session_id")
        except Exception:
            session_id = None

    # 已有会话 → 提交当前步骤的作答（LLM 评估对错 + 生成下一步引导问题）
    if session_id and session_id in socratic_guide_service.sessions:
        session = socratic_guide_service.sessions[session_id]
        result = await socratic_guide_service.submit_step(
            session_id, session.current_step, user_answer=body.question,
        )
        if "is_last_step" in result:
            result["finished"] = result.get("is_last_step", False)
        return result

    # 新会话 → 提取知识点与问题类型，创建引导会话并生成首个引导问题
    kps: List[str] = []
    try:
        analysis = question_analyzer.analyze_question(body.question)
        kps = analysis.get("knowledge_points", []) or []
    except Exception:
        kps = []
    if not kps:
        kps = [(body.question or "知识点").strip()[:20]]

    q = body.question or ""
    if any(kw in q for kw in ("证明", "求证")):
        qtype = "proof"
    elif any(kw in q for kw in (
        "求", "计算", "解方程", "解不等式", "求值", "求导", "积分", "化简",
        "判断", "讨论", "比较", "大小", "单调", "区间", "最大", "最小",
        "值域", "定义域", "图像", "图象", "极值", "零点", "周期", "对称",
        "怎么做", "如何解", "怎样解", "解答", "求解", "这道题",
    )):
        qtype = "calculation"
    else:
        qtype = "knowledge"

    session = socratic_guide_service.create_session(
        user_id=str(user.id),
        question=body.question,
        question_type=qtype,
        knowledge_points=kps,
    )
    return await socratic_guide_service.start_guide(session.session_id)


async def _dispatch_skill_knowledge(body: AgentQueryRequest, decision) -> Dict[str, Any]:
    """技能链路（知识图谱/图片答疑）：直接生成友好讲解文本，禁止返回原始 JSON/代码块

    - knowledge_graph：围绕知识点生成友好讲解（前置依赖+关联延伸+实例），图谱卡片由前端另行渲染
    - image_query：以识别到的题目内容为问题主体，走解题/讲解链路，针对题目本身作答
    """
    from app.services.llm_service import llm_service

    q = (body.question or "").strip()
    if decision.intent == "knowledge_graph":
        prompt = f"""请围绕高中数学知识点「{q}」生成知识依赖数据，输出 JSON 格式：
{{"explanation": "讲解文本（清晰定义+核心概念+一个简短实例，自然流畅中文，200-400字）", "prerequisites": [{{"name": "前置知识点名称", "description": "一句话说明为什么需要先掌握"}}], "related": [{{"name": "关联/延伸知识点名称", "description": "一句话说明关联关系"}}]}}

要求：
1. prerequisites 取 2-4 个真正的前置依赖，related 取 2-4 个延伸关联
2. name 只用简短的知识点名称（不超过 12 个汉字，如"平面直角坐标系""韦达定理"），禁止在 name 中写公式、方程或推导过程；公式与细节全部放进 description
3. explanation 中的数学公式一律用 LaTeX 格式（行内 $...$，独立公式 $$...$$ 且保持在同一行），不要用 Unicode 特殊符号
4. 只输出 JSON，不要 markdown 代码块标记"""

        try:
            import json as json_mod
            result = await llm_service.generate(prompt, temperature=0.3, max_tokens=1500)
            if result:
                text = result.strip()
                if text.startswith("```"):
                    text = text.split("\n", 1)[1] if "\n" in text else text
                    if text.endswith("```"):
                        text = text[:-3]
                data = json_mod.loads(text.strip())
                return {
                    "content": data.get("explanation", ""),
                    "knowledge_point": q,
                    "prerequisites": data.get("prerequisites") or [],
                    "related": data.get("related") or [],
                }
        except Exception:
            pass
        # 解析失败降级为纯文本讲解
        try:
            fallback = await llm_service.generate(
                f"请详细讲解知识点「{q}」，包含定义、前置依赖、关联延伸和一个实例，用自然中文段落，不要输出 JSON。",
                temperature=0.3, max_tokens=1500,
            )
            if fallback:
                return {"content": fallback, "knowledge_point": q}
        except Exception:
            pass
        return {"content": "生成失败，请稍后重试。", "knowledge_point": q}
    else:  # image_query
        prompt = f"""请解答以下题目，给出清晰的解题过程和最终答案。

题目：{q}

要求：
1. 先简要分析题目考查的知识点
2. 给出分步解题过程
3. 最后给出明确答案
4. 数学公式一律用 LaTeX 格式（行内 $...$，独立公式 $$...$$ 且保持在同一行），不要用 Unicode 特殊符号
用自然流畅的中文讲解，不要输出 JSON、不要输出代码块。"""

    try:
        result = await llm_service.generate(prompt, temperature=0.3, max_tokens=1500)
        if result:
            return {"content": result, "knowledge_point": q}
    except Exception:
        pass
    return {"content": "生成失败，请稍后重试。", "knowledge_point": q}


async def _dispatch_code(body: AgentQueryRequest, decision) -> Dict[str, Any]:
    """分发到代码练习 Agent"""
    result = await code_agent.process(
        question=body.question,
        sub_intent=decision.intent if decision.intent in ("generate", "debug", "explain") else "generate",
        knowledge_point="",
    )
    return result


async def _dispatch_multimodal(body: AgentQueryRequest, decision) -> Dict[str, Any]:
    """分发到多模态生成 Agent（意图区分：思维导图 mindmap / 其他示意图 flow_chart）"""
    diagram_type = "mindmap" if decision.intent == "generate_mindmap" else "flow_chart"
    result = await multimodal_agent.generate_diagram(
        topic=body.question,
        diagram_type=diagram_type,
        content=body.conversation_context or "",
    )
    return result


async def _dispatch_whiteboard(body: AgentQueryRequest) -> Dict[str, Any]:
    """解题白板技能：生成结构化分步解题（前端在对话气泡内渲染步骤卡片 + 逐步骤 AI 校验）"""
    prompt = f"""请为以下问题生成分步解题引导方案。核心原则：这是一个"学生自己做、AI 只批改"的练习，绝对禁止把解答过程写进任务说明。

题目：{body.question}

请输出 JSON 格式：
{{"steps": [{{"title": "第1步：...", "prompt": "任务说明（只告诉学生要做什么，不含任何算式结果）", "reference": "该步的参考答案（正确结果或关键结论，仅用于 AI 批改，不会展示给学生）"}}], "answer": "题目的最终答案"}}

对 prompt 的硬性禁令（违反即失败）：
- 禁止写出任何算式及其结果（如"将 x=3 代入 f(x)=2x+1 得到 f(3)=2×3+1"、"2×3=6"、"f(3)=7"这类全部不允许出现在 prompt 里）
- 禁止在 prompt 中给出 reference 的内容、结论或数值
- prompt 只描述"要做什么"，例如："请写出代入后的算式"、"请计算这个乘法"、"请把中间结果相加得出最终函数值"
- 可给方向性提示（如"注意先乘除后加减"），但不能替学生算出任何一步

参考对照（以 f(3)，f(x)=2x+1 为例）：
✗ 错误 prompt："将 x=3 代入 f(x)=2x+1，得到 f(3)=2×3+1"
✓ 正确 prompt："把 x=3 代入函数表达式，写出代入后的完整算式"
✗ 错误 prompt："先算乘法 2×3=6，再算加法 6+1=7，所以 f(3)=7"
✓ 正确 prompt："按运算顺序算出最终结果，写出 f(3) 的值"

其他要求：
1. 3-6 个步骤，每步聚焦一个推理点，由浅入深
2. 数学公式一律用 LaTeX 格式（行内 $...$），不要用 Unicode 特殊符号
3. reference 写该步的正确结果（如"f(3)=2×3+1"、"f(3)=7"）
4. 只输出 JSON，不要其他文字"""

    try:
        from app.services.llm_service import llm_service
        import json as json_mod

        result = await llm_service.generate(
            "你是一个擅长把问题拆解成清晰步骤的解题教练。\n\n" + prompt,
            temperature=0.3, max_tokens=1500,
        )
        if result:
            result = result.strip()
            if result.startswith("```"):
                result = result.split("\n", 1)[1] if "\n" in result else result
                if result.endswith("```"):
                    result = result[:-3]
            data = json_mod.loads(result)
            steps = data.get("steps") or []
            if steps:
                return {
                    "content": f"已为这道题生成分步解题引导（共 {len(steps)} 步）：请按顺序完成每一步，在输入框写下你的作答后点击「AI 校验」，全部步骤通过后会揭晓最终答案：",
                    "steps": steps,
                    "answer": data.get("answer", ""),
                }
    except Exception:
        pass

    # 降级兜底：纯文本分步解答（不返回原始 JSON）
    try:
        from app.services.llm_service import llm_service
        fallback = await llm_service.generate(
            f"请分步解答以下问题，用清晰的步骤说明（不要输出 JSON）：\n{body.question}",
            temperature=0.3, max_tokens=1500,
        )
        if fallback:
            return {"content": fallback, "steps": [], "answer": ""}
    except Exception:
        pass

    return {"content": "分步解题生成失败，请检查网络后重试。", "steps": [], "answer": ""}


async def _dispatch_analysis(body: AgentQueryRequest, user: User, decision) -> Dict[str, Any]:
    """分发到学情分析 Agent"""
    student_id = body.student_id or str(user.id)
    result = await analysis_agent.analyze(student_id)
    return result


async def _dispatch_simple(body: AgentQueryRequest, decision) -> Dict[str, Any]:
    """简单调度（非流式场景）"""
    if decision.agent == "code":
        return await _dispatch_code(body, decision)
    elif decision.agent == "multimodal":
        return await _dispatch_multimodal(body, decision)
    elif decision.agent == "analysis":
        return await _dispatch_analysis(body, None, decision)
    else:
        return {"content": "请使用 /stream 端点获取流式辅导。"}


def _build_knowledge_messages(body: AgentQueryRequest) -> List[Dict[str, str]]:
    """构建知识点辅导消息"""
    return [
        {
            "role": "system",
            "content": "你是一个专业的高中数学辅导助手。请用清晰易懂的语言回答学生的问题，结合实例进行讲解。",
        },
        {
            "role": "user",
            "content": body.question,
        },
    ]


def _build_code_messages(body: AgentQueryRequest) -> List[Dict[str, str]]:
    """构建代码练习消息"""
    return [
        {
            "role": "system",
            "content": "你是一个编程教育助手。请帮助学生理解和实现算法代码。",
        },
        {
            "role": "user",
            "content": body.question,
        },
    ]

# ─── 错题本接口 ────────────────────────────────────

class ErrorBookRequest(BaseModel):
    topic: str = Field(..., description="知识点名称")
    question: str = Field("", description="题目内容")
    student_answer: str = Field("", description="学生答案")
    correct_answer: str = Field("", description="正确答案")
    error_type: str = Field("concept", description="错误类型：concept/calculation/comprehension")
    source: str = Field("tutor", description="来源：tutor/practice/whiteboard")


@router.post("/error-book", response_model=ApiResponse)
async def add_error_book(
    body: ErrorBookRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """收录错题到数据库"""
    student_id = str(current_user.id)
    # 检查是否已存在相同知识点的错题
    existing = (
        await db.execute(
            select(ErrorBook).where(
                ErrorBook.student_id == student_id,
                ErrorBook.topic == body.topic,
            )
        )
    ).scalars().first()
    if existing:
        # 更新已有记录
        existing.question = body.question or existing.question
        existing.student_answer = body.student_answer
        existing.correct_answer = body.correct_answer
        existing.error_type = body.error_type
        existing.retry_count = (existing.retry_count or 0) + 1
        await db.commit()
        return ApiResponse(success=True, message="错题已更新", data={"id": existing.id, "retry_count": existing.retry_count})
    # 新增
    error_id = str(uuid.uuid4())
    error = ErrorBook(
        id=error_id,
        student_id=student_id,
        topic=body.topic,
        question=body.question,
        student_answer=body.student_answer,
        correct_answer=body.correct_answer,
        error_type=body.error_type,
        source=body.source,
    )
    db.add(error)
    await db.commit()
    return ApiResponse(success=True, message="错题已收录", data={"id": error_id, "topic": body.topic})


@router.get("/error-book", response_model=ApiResponse)
async def get_error_book(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """获取当前学生的错题本"""
    student_id = str(current_user.id)
    errors = list(
        (
            await db.execute(
                select(ErrorBook)
                .where(ErrorBook.student_id == student_id)
                .order_by(ErrorBook.created_at.desc())
                .limit(50)
            )
        ).scalars().all()
    )
    return ApiResponse(
        success=True,
        message="获取错题本成功",
        data={
            "errors": [
                {
                    "id": e.id,
                    "topic": e.topic,
                    "question": e.question,
                    "student_answer": e.student_answer,
                    "correct_answer": e.correct_answer,
                    "error_type": e.error_type,
                    "source": e.source,
                    "retry_count": e.retry_count,
                    # 已通过「去做错题」答对并标记掌握
                    "mastered": bool(e.last_retry_correct),
                    "created_at": e.created_at.isoformat() if e.created_at else "",
                }
                for e in errors
            ],
            "total": len(errors),
        },
    )


@router.delete("/error-book/{error_id}", response_model=ApiResponse)
async def delete_error_book(
    error_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """删除错题"""
    student_id = str(current_user.id)
    error = (
        await db.execute(
            select(ErrorBook).where(
                ErrorBook.id == error_id,
                ErrorBook.student_id == student_id,
            )
        )
    ).scalars().first()
    if not error:
        return ApiResponse(success=False, message="错题不存在")
    await db.delete(error)
    await db.commit()
    return ApiResponse(success=True, message="错题已删除")
