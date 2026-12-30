"""HyperFrames 视频渲染服务

链路：LLM 视频脚本 → LLM 场景 HTML → 组装 HyperFrames 工程 → npx hyperframes render → MP4
本地渲染（无头浏览器逐帧 + ffmpeg 编码），不依赖外部视频 API。
"""
import asyncio
import glob
import importlib.util
import json
import os
import shutil
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

from app.services.llm_service import llm_service
from app.services.multimodal_agent import multimodal_agent

def resolve_ffmpeg() -> tuple[Optional[Path], Optional[Path]]:
    """定位 ffmpeg / ffprobe：环境变量 → PATH → static-ffmpeg 安装目录 → winget 等常见目录。

    注意：只按文件路径探测，不调用 static_ffmpeg.add_paths()（它会在下载/解锁时写锁文件，
    可能触发环境安全策略，导致后端进程被意外终止）。
    """
    env_ffmpeg = os.getenv("HYPERFRAMES_FFMPEG_PATH") or os.getenv("FFMPEG_PATH")
    env_ffprobe = os.getenv("HYPERFRAMES_FFPROBE_PATH") or os.getenv("FFPROBE_PATH")
    exe = ".exe" if os.name == "nt" else ""

    def _candidates(primary: Optional[str], name: str):
        if primary:
            yield Path(primary)
        found = shutil.which(name)
        if found:
            yield Path(found)
        try:
            spec = importlib.util.find_spec("static_ffmpeg")
            if spec and spec.origin:
                pkg = Path(spec.origin).resolve().parent
                yield pkg / "bin" / "win32" / f"{name}{exe}"
                yield pkg / "bin" / f"{name}{exe}"
        except Exception:
            pass
        home = Path.home()
        patterns = [
            str(home / "AppData/Local/Microsoft/WinGet/Packages/Gyan.FFmpeg*/**/bin" / f"{name}{exe}"),
            str(home / "scoop/apps/ffmpeg/current/bin" / f"{name}{exe}"),
            f"C:/ffmpeg/bin/{name}{exe}",
        ]
        for pat in patterns:
            for hit in glob.glob(pat, recursive=True):
                yield Path(hit)

    def _pick(primary: Optional[str], name: str) -> Optional[Path]:
        for c in _candidates(primary, name):
            try:
                if c.exists():
                    return c
            except OSError:
                continue
        return None

    return _pick(env_ffmpeg, "ffmpeg"), _pick(env_ffprobe, "ffprobe")


# 兼容旧引用（启动时解析一次，渲染时会再次解析）
FFMPEG_BIN = resolve_ffmpeg()[0] or Path("")

STORAGE_DIR = Path(__file__).resolve().parent.parent.parent / "storage"
PROJECT_DIR = STORAGE_DIR / "video-projects"
VIDEO_DIR = STORAGE_DIR / "videos"

RENDER_TIMEOUT = 900  # 渲染子进程超时（秒）

# 场景 HTML 生成提示词
SCENE_HTML_PROMPT = """你是数学教学视频画面设计师。请根据下面的视频脚本，为每个场景生成 HTML 画面内容（1280x720 画布）。

视频脚本：
{script_json}

要求：
1. 输出一个 JSON 数组，元素顺序与 scenes 一致，每个元素是对应场景的内层 HTML 字符串
2. 每个场景 HTML 应包含：
   - <h2>场景标题（不超过 12 个字）
   - 主体内容：公式（用 Unicode 符号如 x₁ x₂ ≤ ≥ → √ π 或 <sup>/<sub> 标签）、要点列表 <ul class="points"><li>…</li></ul>、或简单 SVG 示意图（坐标系/函数曲线/几何图形）
   - 底部字幕：<div class="caption">旁白文字</div>（用该场景的 narration）
   - 可用容器：公式用 <div class="formula">，要点卡片用 <div class="card">，标签用 <span class="tag">
3. 严格禁止：<script>、<style>、data-* 属性、外部资源（图片/字体/链接）、背景图
4. 要点每条不超过 20 个字，公式要醒目，整体简洁
5. 只输出 JSON 数组，不要任何其他文字

示例（数组中的一个元素）：
"<h2>什么是单调性</h2><div class='formula'>x₁ &lt; x₂ 时，f(x₁) &lt; f(x₂)</div><ul class='points'><li>单调递增：x 增大，f(x) 也增大</li><li>单调递减：x 增大，f(x) 反而减小</li></ul><div class='caption'>单调性刻画函数在区间上的整体升降趋势</div>\""""

# 页面骨架（后端控制时序契约，LLM 只产出场景内层 HTML）
PAGE_TEMPLATE = """<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=1280, height=720"/>
<script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
<style>
:root { --ground:#f6f4ec; --ink:#25584B; --accent:#5a9e8e; --accent2:#e8f0ea; }
* { margin:0; padding:0; box-sizing:border-box; }
html, body { width:1280px; height:720px; overflow:hidden; background:var(--ground); font-family:"Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif; color:var(--ink); }
#root { width:100%; height:100%; position:relative; }
.scene { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; }
.scene-inner { position:relative; width:100%; height:100%; display:flex; flex-direction:column; align-items:center; justify-content:center; padding:64px 110px; }
.scene h2 { font-size:46px; font-weight:700; margin-bottom:36px; letter-spacing:-0.02em; }
.scene .formula { font-size:52px; font-weight:600; color:var(--accent); margin:18px 0; font-family:"Cambria Math","Times New Roman",serif; }
.scene .points { font-size:30px; line-height:1.85; text-align:left; margin:14px 0; }
.scene .points li { margin-bottom:12px; list-style:none; padding-left:34px; position:relative; }
.scene .points li::before { content:""; position:absolute; left:6px; top:16px; width:12px; height:12px; border-radius:4px; background:var(--accent); }
.scene .card { background:#fff; border:2px solid #e3ece6; border-radius:20px; padding:34px 46px; box-shadow:0 8px 24px rgba(37,88,75,0.08); }
.scene .tag { display:inline-block; background:var(--accent2); color:var(--accent); font-size:24px; font-weight:600; padding:8px 20px; border-radius:999px; margin:6px; }
.scene .caption { position:absolute; bottom:44px; left:60px; right:60px; text-align:center; font-size:25px; color:#4a6a62; background:rgba(255,255,255,0.8); padding:12px 40px; border-radius:12px; }
.scene svg { max-width:440px; }
</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="{total}" data-width="1280" data-height="720">
{clips}
</div>
<script>
const tl = gsap.timeline({paused:true});
{tweens}
window.__timelines["main"] = tl;
tl.seek(0);
</script>
</body>
</html>"""


class VideoRenderService:
    def __init__(self):
        self.tasks: Dict[str, Dict[str, Any]] = {}

    def get_task(self, task_id: str) -> Optional[Dict[str, Any]]:
        return self.tasks.get(task_id)

    def create_task(self, topic: str, question: str) -> str:
        task_id = uuid.uuid4().hex[:12]
        self.tasks[task_id] = {
            "status": "scripting",  # scripting → composing → rendering → done / failed
            "video_url": "",
            "error": "",
            "topic": topic,
        }
        asyncio.create_task(self._run(task_id, topic, question))
        return task_id

    async def _run(self, task_id: str, topic: str, question: str) -> None:
        t = self.tasks[task_id]
        try:
            # 1. 生成脚本
            t["status"] = "scripting"
            script_result = await multimodal_agent.generate_video_script(topic, question)
            script = script_result.get("video_script")
            if not script or not script.get("scenes"):
                raise RuntimeError("视频脚本生成失败")
            t["script"] = script

            # 2. 生成场景 HTML
            t["status"] = "composing"
            blocks = await self._generate_scene_blocks(script)

            # 3. 组装工程并渲染（MP4 必须在清理工程目录前移走）
            t["status"] = "rendering"
            proj = PROJECT_DIR / task_id
            self._write_project(proj, script, blocks)
            mp4 = None
            try:
                mp4 = await self._render(proj, task_id)
                if mp4:
                    VIDEO_DIR.mkdir(parents=True, exist_ok=True)
                    shutil.move(str(mp4), str(VIDEO_DIR / f"{task_id}.mp4"))
            finally:
                try:
                    shutil.rmtree(str(proj), ignore_errors=True)
                except BaseException:  # noqa: BLE001 清理失败不影响任务结果
                    pass
            if not mp4:
                raise RuntimeError("视频渲染失败，请稍后重试")
            t["status"] = "done"
            t["video_url"] = f"/api/v1/tutor/agent/video-file/{task_id}.mp4"
        except Exception as e:
            t["status"] = "failed"
            t["error"] = str(e)

    async def _generate_scene_blocks(self, script: Dict[str, Any]) -> List[str]:
        """LLM 生成每场景内层 HTML；失败时降级为模板块"""
        scenes = script.get("scenes", [])
        for attempt in range(2):
            try:
                prompt = SCENE_HTML_PROMPT.format(
                    script_json=json.dumps(script, ensure_ascii=False, indent=1)
                )
                if attempt == 1:
                    prompt += "\n\n注意：上次输出不是合法 JSON，请严格只输出 JSON 数组。"
                result = await llm_service.generate(
                    "你是数学教学视频画面设计师，只输出合法 JSON。" + "\n\n" + prompt,
                    temperature=0.5,
                    max_tokens=6000,
                )
                if not result:
                    continue
                text = result.strip()
                if text.startswith("```"):
                    text = text.split("\n", 1)[1] if "\n" in text else text
                    if text.endswith("```"):
                        text = text[:-3]
                data = json.loads(text)
                if isinstance(data, list) and len(data) == len(scenes) and all(isinstance(x, str) for x in data):
                    return data
            except Exception:
                continue
        # 降级：确定性模板块
        return [self._fallback_block(s) for s in scenes]

    @staticmethod
    def _fallback_block(scene: Dict[str, Any]) -> str:
        points = scene.get("key_points") or []
        title = (points[0][:12] if points else str(scene.get("visual", ""))[:12]) or "知识点讲解"
        lis = "".join(f"<li>{p}</li>" for p in points[:4])
        return (
            f"<h2>{title}</h2>"
            f"<div class='card'><ul class='points'>{lis}</ul></div>"
            f"<div class='caption'>{scene.get('narration', '')}</div>"
        )

    @staticmethod
    def _write_project(proj: Path, script: Dict[str, Any], blocks: List[str]) -> None:
        proj.mkdir(parents=True, exist_ok=True)
        scenes = script.get("scenes", [])
        clips, tweens = [], []
        cursor = 0.0
        for i, (scene, block) in enumerate(zip(scenes, blocks)):
            d = float(scene.get("duration", 10) or 10)
            s = cursor
            cursor += d
            clips.append(
                f'  <div class="clip scene" id="scene-{i}" data-start="{s:g}" data-duration="{d:g}" data-track-index="1">\n'
                f'    <div class="scene-inner">{block}</div>\n'
                f"  </div>"
            )
            tweens.append(
                f'tl.fromTo("#scene-{i} .scene-inner", {{opacity:0, y:40}}, {{opacity:1, y:0, duration:0.6, ease:"power2.out"}}, {s:g});'
            )
            tweens.append(
                f'tl.to("#scene-{i} .scene-inner", {{opacity:0, y:-30, duration:0.5, ease:"power2.in"}}, {max(s + d - 0.5, s):g});'
            )
        # 注意：模板含大量 CSS/JS 花括号，不能用 str.format（会把 CSS 规则当格式字段），用占位符替换
        html = PAGE_TEMPLATE.replace("{total}", f"{cursor:g}").replace("{clips}", "\n".join(clips)).replace("{tweens}", "\n".join(tweens))
        (proj / "index.html").write_text(html, encoding="utf-8")
        (proj / "hyperframes.json").write_text(
            json.dumps({
                "$schema": "https://hyperframes.heygen.com/schema/hyperframes.json",
                "registry": "https://raw.githubusercontent.com/heygen-com/hyperframes/main/registry",
                "paths": {"blocks": "compositions", "components": "compositions/components", "assets": "assets"},
                "media": {"autoProxy": True},
            }, indent=2),
            encoding="utf-8",
        )
        (proj / "meta.json").write_text(
            json.dumps({"id": proj.name, "name": proj.name, "createdAt": "2026-12-29T00:00:00.000Z"}),
            encoding="utf-8",
        )
        (proj / "package.json").write_text(
            json.dumps({"name": proj.name, "private": True, "type": "module"}, indent=2),
            encoding="utf-8",
        )

    @staticmethod
    async def _render(proj: Path, task_id: str) -> Optional[Path]:
        """调用 npx hyperframes render 渲染 MP4；失败时抛出带原因的错误"""
        npx = shutil.which("npx")
        if os.name == "nt":
            # Git Bash 下的 npx 是无扩展名 sh 脚本，直接 CreateProcess 会报 WinError 193，必须用 npx.cmd
            npx = shutil.which("npx.cmd") or shutil.which("npx.exe") or (npx and shutil.which(npx + ".cmd")) or npx or "npx.cmd"
        env = os.environ.copy()
        ffmpeg, ffprobe = resolve_ffmpeg()
        if ffmpeg:
            env["HYPERFRAMES_FFMPEG_PATH"] = str(ffmpeg)
            env["PATH"] = f"{ffmpeg.parent}{os.pathsep}{env.get('PATH', '')}"
        if ffprobe:
            env["HYPERFRAMES_FFPROBE_PATH"] = str(ffprobe)
        if not ffmpeg:
            raise RuntimeError("未找到 ffmpeg：请安装 ffmpeg 或执行 pip install static-ffmpeg 后重启后端")
        try:
            proc = await asyncio.create_subprocess_exec(
                npx, "-y", "hyperframes", "render", "--output", f"{task_id}.mp4",
                cwd=str(proj), env=env,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.STDOUT,
            )
            out, _ = await asyncio.wait_for(proc.communicate(), timeout=RENDER_TIMEOUT)
            mp4 = proj / f"{task_id}.mp4"
            if proc.returncode == 0 and mp4.exists():
                return mp4
            text = out.decode("utf-8", errors="ignore") if out else ""
            tail = text.strip()[-300:]
            print(f"[video-render] render failed rc={proc.returncode}: {tail}")
            raise RuntimeError(f"视频渲染失败（rc={proc.returncode}）：{tail or '无输出'}")
        except asyncio.TimeoutError:
            print("[video-render] render timeout")
            raise RuntimeError("视频渲染超时（超过 15 分钟），请稍后重试")
        except RuntimeError:
            raise
        except Exception as e:
            print(f"[video-render] render error: {e}")
            raise RuntimeError(f"视频渲染失败：{e}")


video_render_service = VideoRenderService()