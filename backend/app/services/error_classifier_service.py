"""错因分类模型（M-B）推理服务：BGE-small-zh 分类器预测 E1~E7。

权重目录：ml/weights/error_classifier/（训练见 ml/training/train_error_classifier.py）。
输入：题目 + 标准答案 + 学生作答 + 批改点评（AI feedback）→ (error_type, confidence)。
权重缺失或依赖不可用时返回 (None, 0.0)，调用方按无模型降级处理。
"""

from __future__ import annotations

import json
import logging
import threading
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

from app.core.paths import project_root

WEIGHTS_DIR = project_root() / "ml" / "weights" / "error_classifier"

_lock = threading.Lock()
_cache: dict[str, Any] = {}


def _load() -> dict[str, Any]:
    if "loaded" in _cache:
        return _cache
    with _lock:
        if "loaded" in _cache:
            return _cache
        _cache["loaded"] = True
        _cache["model"] = None
        if not (WEIGHTS_DIR / "config.json").exists():
            logger.info("错因分类模型权重不存在，跳过：%s", WEIGHTS_DIR)
            return _cache
        try:
            import torch
            from transformers import AutoModelForSequenceClassification, AutoTokenizer

            tokenizer = AutoTokenizer.from_pretrained(str(WEIGHTS_DIR), local_files_only=True)
            model = AutoModelForSequenceClassification.from_pretrained(
                str(WEIGHTS_DIR), local_files_only=True
            )
            device = "cuda" if torch.cuda.is_available() else "cpu"
            model.to(device).eval()
            labels = json.loads((WEIGHTS_DIR / "labels.json").read_text(encoding="utf-8"))
            _cache.update(
                {
                    "model": model,
                    "tokenizer": tokenizer,
                    "device": device,
                    "id2label": labels.get("id2label") or {str(i): f"E{i + 1}" for i in range(7)},
                    "torch": torch,
                }
            )
            logger.info("错因分类模型已加载：%s（device=%s）", WEIGHTS_DIR, device)
        except Exception as exc:  # noqa: BLE001
            logger.warning("错因分类模型加载失败：%s: %s", type(exc).__name__, exc)
    return _cache


def predict_error_type(
    stem: str,
    answer: str,
    student_answer: str,
    feedback: str = "",
    question_type: str = "",
    max_length: int = 384,
) -> tuple[str | None, float]:
    """返回 (error_type, confidence)；模型不可用时返回 (None, 0.0)。"""
    cache = _load()
    model = cache.get("model")
    if model is None:
        return None, 0.0
    torch = cache["torch"]
    tokenizer = cache["tokenizer"]
    device = cache["device"]
    text = (
        f"题型：{question_type or '未知'}\n"
        f"题目：{stem}\n"
        f"标准答案：{answer}\n"
        f"学生作答：{student_answer}\n"
        f"批改点评：{feedback}"
    )
    enc = tokenizer(
        text, truncation=True, max_length=max_length, return_tensors="pt"
    )
    with torch.no_grad():
        logits = model(
            input_ids=enc["input_ids"].to(device),
            attention_mask=enc["attention_mask"].to(device),
        ).logits
        prob = torch.softmax(logits, dim=-1)[0]
        conf, idx = prob.max(dim=-1)
    label = cache["id2label"].get(str(int(idx.item())))
    return label, float(conf.item())