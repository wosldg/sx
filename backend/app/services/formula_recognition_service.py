"""HMER 手写公式识别服务（YOLOv8 公式区域检测 + TrOCR 识别，进程内加载）。

降级链（方案 2.3）：
- 权重缺失 / torch 不可用 → 视觉 LLM → 仍失败返回 source=failed（调用方转 pending_manual）
- 检测未检出公式块 → 整图当公式块继续识别
- 识别置信度 < 0.7 → 视觉 LLM 兜底 → 仍失败返回 source=failed

权重由 ml/training/run_hmer_pipeline.py 训练产出：
- ml/weights/hmer_detection/best.pt
- ml/weights/trocr_formula/
"""

from __future__ import annotations

import base64
import logging
import threading
from pathlib import Path

logger = logging.getLogger(__name__)

ML_DIR = Path(__file__).resolve().parents[3] / "ml"
DETECTOR_PATH = ML_DIR / "weights" / "hmer_detection" / "best.pt"
RECOGNIZER_DIR = ML_DIR / "weights" / "trocr_formula"
UPLOAD_ROOT = Path(__file__).resolve().parents[2] / "storage" / "uploads"
CONFIDENCE_THRESHOLD = 0.7


def resolve_image_path(path: str) -> str:
    """相对路径（如 student/xxx.png）按上传目录解析；绝对路径原样返回。"""
    p = Path(path)
    if p.is_absolute():
        return str(p)
    return str(UPLOAD_ROOT / path)

_lock = threading.Lock()
_state: dict = {"loaded": False, "detector": None, "recognizer": None, "processor": None}
_visual_available: bool | None = None


def _load_models() -> bool:
    """懒加载 HMER 权重（线程安全，失败返回 False 并降级）。"""
    global _state
    with _lock:
        if _state["loaded"]:
            return _state["recognizer"] is not None
        _state["loaded"] = True
        try:
            import torch

            if RECOGNIZER_DIR.exists():
                from transformers import TrOCRProcessor, VisionEncoderDecoderModel

                model = VisionEncoderDecoderModel.from_pretrained(str(RECOGNIZER_DIR))
                processor = TrOCRProcessor.from_pretrained(str(RECOGNIZER_DIR))
                if torch.cuda.is_available():
                    model = model.to("cuda")
                model.eval()
                # 确保生成从 <s> 起步（基座 generation_config 误设为 eos）
                model.generation_config.decoder_start_token_id = processor.tokenizer.cls_token_id
                model.generation_config.eos_token_id = processor.tokenizer.eos_token_id
                model.generation_config.pad_token_id = processor.tokenizer.pad_token_id
                _state["recognizer"] = model
                _state["processor"] = processor
            if DETECTOR_PATH.exists():
                from ultralytics import YOLO

                _state["detector"] = YOLO(str(DETECTOR_PATH))
            logger.info(
                "HMER 模型加载: detector=%s recognizer=%s",
                _state["detector"] is not None,
                _state["recognizer"] is not None,
            )
        except Exception as exc:
            logger.warning("HMER 模型加载失败，降级视觉 LLM: %s: %s", type(exc).__name__, exc)
            _state["recognizer"] = None
            _state["detector"] = None
        return _state["recognizer"] is not None


def _recognize_crop(image, torch, model, processor) -> tuple[str, float]:
    inputs = processor(image, return_tensors="pt")
    if torch.cuda.is_available():
        inputs = {k: v.to("cuda") for k, v in inputs.items()}
    with torch.no_grad():
        out = model.generate(
            **inputs, max_length=128, output_scores=True, return_dict_in_generate=True
        )
    hyp = processor.batch_decode(out.sequences, skip_special_tokens=True)[0]
    probs = torch.softmax(torch.stack(out.scores, dim=1), dim=-1)
    idx = out.sequences[0][1 : 1 + probs.shape[1]]
    conf = float(torch.gather(probs[0], 1, idx.unsqueeze(-1)).mean())
    return hyp, conf


def recognize_formula_image(image_path: str) -> dict:
    """单图公式识别（同步，调用方用 asyncio.to_thread 包装）。

    返回 {"latex": str|None, "confidence": float, "source": "hmer"|"failed"}
    """
    if not _load_models():
        return {"latex": None, "confidence": 0.0, "source": "failed"}
    try:
        import torch
        from PIL import Image

        img = Image.open(resolve_image_path(image_path)).convert("RGB")
        crops: list = []
        detector = _state.get("detector")
        if detector is not None:
            res = detector.predict(img, conf=0.25, verbose=False)[0]
            for box in res.boxes:
                if int(box.cls[0]) == 0:  # formula
                    x1, y1, x2, y2 = map(int, box.xyxy[0].tolist())
                    crops.append(
                        img.crop(
                            (
                                max(0, x1 - 5),
                                max(0, y1 - 5),
                                min(img.width, x2 + 5),
                                min(img.height, y2 + 5),
                            )
                        )
                    )
        if not crops:
            crops = [img]  # 降级：整图当公式块
        model, processor = _state["recognizer"], _state["processor"]
        best_latex, best_conf = "", 0.0
        for crop in crops:
            latex, conf = _recognize_crop(crop, torch, model, processor)
            if conf > best_conf:
                best_latex, best_conf = latex, conf
        return {
            "latex": best_latex or None,
            "confidence": best_conf,
            "source": "hmer" if best_conf >= CONFIDENCE_THRESHOLD else "low_confidence",
        }
    except Exception as exc:
        logger.warning("HMER 识别失败: %s: %s", type(exc).__name__, exc)
        return {"latex": None, "confidence": 0.0, "source": "failed"}


async def recognize_with_visual_llm(image_path: str) -> str | None:
    """视觉 LLM 兜底识别（多模态消息），失败返回 None。"""
    try:
        from app.ai.client import ProfileAIClient

        data = Path(resolve_image_path(image_path)).read_bytes()
        b64 = base64.b64encode(data).decode()
        client = ProfileAIClient()
        messages = [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": "识别图中的手写数学公式，只输出 LaTeX，不要解释。"},
                    {
                        "type": "image_url",
                        "image_url": {"url": f"data:image/png;base64,{b64}"},
                    },
                ],
            }
        ]
        out = await client._complete(messages, max_tokens=256)
        return (out or "").strip() or None
    except Exception as exc:
        logger.warning("视觉 LLM 识别失败: %s", type(exc).__name__)
        return None


async def transcribe_solution_steps(image_path: str) -> str | None:
    """整图转写手写解题过程为文本步骤（每行一步），供单题诊断使用。

    HMER 模型面向单公式识别，整过程转写用视觉 LLM。失败返回 None。
    """
    if not await visual_llm_available():
        return None
    try:
        from app.ai.client import ProfileAIClient

        data = Path(resolve_image_path(image_path)).read_bytes()
        b64 = base64.b64encode(data).decode()
        client = ProfileAIClient()
        messages = [
            {
                "role": "user",
                "content": [
                    {
                        "type": "text",
                        "text": (
                            "请将图中手写的数学解题过程转写为文本，按步骤分行，每行以「第一步：」"
                            "「第二步：」…开头。保留原有内容（含公式与算式），不要纠错、不要补充、"
                            "不要解释，只输出转写内容。"
                        ),
                    },
                    {
                        "type": "image_url",
                        "image_url": {"url": f"data:image/png;base64,{b64}"},
                    },
                ],
            }
        ]
        out = await client._complete(messages, max_tokens=1024)
        return (out or "").strip() or None
    except Exception as exc:
        logger.warning("解题过程转写失败: %s", type(exc).__name__)
        return None


async def visual_llm_available() -> bool:
    """探测当前 LLM 是否支持图片输入（结果缓存）。"""
    global _visual_available
    if _visual_available is not None:
        return _visual_available
    # 1x1 白色 PNG 探测
    tiny_png_b64 = (
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
    )
    try:
        from app.ai.client import ProfileAIClient

        client = ProfileAIClient()
        messages = [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": "图中有什么？简短回答。"},
                    {
                        "type": "image_url",
                        "image_url": {"url": f"data:image/png;base64,{tiny_png_b64}"},
                    },
                ],
            }
        ]
        await client._complete(messages, max_tokens=32)
        _visual_available = True
    except Exception:
        _visual_available = False
    logger.info("视觉 LLM 可用性探测: %s", _visual_available)
    return _visual_available