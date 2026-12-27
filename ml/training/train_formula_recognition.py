"""手写数学公式识别模型训练脚本（M7 粗版骨架）。

方案：TrOCR（microsoft/trocr-base-handwritten）微调，输出 LaTeX 序列。
数据格式见 ml/datasets/prepare_formula_data.py。

用法：
    # 1) 检查数据
    python ml/datasets/prepare_formula_data.py --check
    # 2) 干跑（不下载模型，仅校验数据与配置）
    python ml/training/train_formula_recognition.py --dry-run
    # 3) 正式训练（需要 GPU 与可访问 HuggingFace / 本地模型缓存）
    python ml/training/train_formula_recognition.py --epochs 3 --batch-size 8

产物：
    ml/weights/trocr_formula/    （微调后的模型与 processor）
    ml/evaluation/reports/formula_train_metrics.json
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

ML_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DATA_DIR = ML_DIR / "datasets" / "formula"
DEFAULT_BASE_MODEL = "microsoft/trocr-base-handwritten"


def load_jsonl(path: Path) -> list[dict]:
    rows: list[dict] = []
    with path.open(encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def main() -> None:
    parser = argparse.ArgumentParser(description="训练手写数学公式识别模型（TrOCR 微调）")
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_DATA_DIR)
    parser.add_argument("--base-model", default=DEFAULT_BASE_MODEL)
    parser.add_argument("--output-dir", type=Path, default=ML_DIR / "weights" / "trocr_formula")
    parser.add_argument("--report-dir", type=Path, default=ML_DIR / "evaluation" / "reports")
    parser.add_argument("--epochs", type=int, default=3)
    parser.add_argument("--batch-size", type=int, default=8)
    parser.add_argument("--lr", type=float, default=5e-5)
    parser.add_argument("--max-length", type=int, default=128)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    labels_path = args.data_dir / "labels.jsonl"
    splits_path = args.data_dir / "splits.json"
    if not labels_path.exists() or not splits_path.exists():
        raise SystemExit(
            f"缺少数据：{labels_path} 或 {splits_path}。\n"
            "请先按 ml/README.md 准备 CROHME / HME100K / 自采样本数据。"
        )

    rows = load_jsonl(labels_path)
    splits = json.loads(splits_path.read_text(encoding="utf-8"))
    train_rows = [r for r in rows if r["image"] in set(splits.get("train", []))]
    val_rows = [r for r in rows if r["image"] in set(splits.get("val", []))]
    test_rows = [r for r in rows if r["image"] in set(splits.get("test", []))]
    print(f"数据规模: train={len(train_rows)} val={len(val_rows)} test={len(test_rows)}")
    if not train_rows:
        raise SystemExit("train 划分为空，请检查 splits.json 与 labels.jsonl")

    if args.dry_run:
        sample = train_rows[0]
        print("干跑检查通过：")
        print("  base_model =", args.base_model)
        print("  sample =", sample["image"], "->", sample.get("latex", "")[:60])
        print("  输出目录 =", args.output_dir)
        print("提示：正式训练需要 torch/transformers 与 GPU。")
        return

    try:
        import torch
        from PIL import Image
        from torch.utils.data import Dataset
        from transformers import (
            Seq2SeqTrainer,
            Seq2SeqTrainingArguments,
            TrOCRProcessor,
            VisionEncoderDecoderModel,
        )
    except Exception as exc:  # pragma: no cover
        raise SystemExit(f"缺少训练依赖：{exc}。请安装 torch、transformers、Pillow。") from exc

    class FormulaDataset(Dataset):
        def __init__(self, items: list[dict], data_dir: Path, processor: TrOCRProcessor, max_length: int):
            self.items = items
            self.data_dir = data_dir
            self.processor = processor
            self.max_length = max_length

        def __len__(self) -> int:
            return len(self.items)

        def __getitem__(self, idx: int) -> dict:
            item = self.items[idx]
            image = Image.open(self.data_dir / item["image"]).convert("RGB")
            pixel_values = self.processor(image, return_tensors="pt").pixel_values.squeeze(0)
            labels = self.processor.tokenizer(
                item.get("latex", ""),
                padding="max_length",
                max_length=self.max_length,
                truncation=True,
            ).input_ids
            labels = [l if l != self.processor.tokenizer.pad_token_id else -100 for l in labels]
            return {"pixel_values": pixel_values, "labels": torch.tensor(labels)}

    processor = TrOCRProcessor.from_pretrained(args.base_model)
    model = VisionEncoderDecoderModel.from_pretrained(args.base_model)
    model.config.decoder_start_token_id = processor.tokenizer.cls_token_id
    model.config.pad_token_id = processor.tokenizer.pad_token_id

    train_ds = FormulaDataset(train_rows, args.data_dir, processor, args.max_length)
    val_ds = FormulaDataset(val_rows, args.data_dir, processor, args.max_length) if val_rows else None

    args.output_dir.mkdir(parents=True, exist_ok=True)
    training_args = Seq2SeqTrainingArguments(
        output_dir=str(args.output_dir),
        num_train_epochs=args.epochs,
        per_device_train_batch_size=args.batch_size,
        per_device_eval_batch_size=args.batch_size,
        learning_rate=args.lr,
        predict_with_generate=True,
        eval_strategy="epoch" if val_ds else "no",
        save_strategy="epoch",
        logging_steps=20,
        fp16=torch.cuda.is_available(),
        report_to=[],
    )
    trainer = Seq2SeqTrainer(
        model=model,
        args=training_args,
        train_dataset=train_ds,
        eval_dataset=val_ds,
        tokenizer=processor.tokenizer,
    )
    result = trainer.train()
    trainer.save_model(str(args.output_dir))
    processor.save_pretrained(str(args.output_dir))

    args.report_dir.mkdir(parents=True, exist_ok=True)
    metrics = {
        "model": args.base_model,
        "train_size": len(train_rows),
        "val_size": len(val_rows),
        "test_size": len(test_rows),
        "epochs": args.epochs,
        "train_loss": float(result.training_loss),
        "eval_metrics": getattr(trainer, "eval_metrics", None),
    }
    (args.report_dir / "formula_train_metrics.json").write_text(
        json.dumps(metrics, ensure_ascii=False, indent=2, default=str), encoding="utf-8"
    )
    print("训练完成:", json.dumps(metrics, ensure_ascii=False, default=str))


if __name__ == "__main__":
    main()
