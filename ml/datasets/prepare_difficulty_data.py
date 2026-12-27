"""准备试题难度预测数据集（M7）。

数据来源：sx-project/newdata/chunks/questions.jsonl（1102 题，含 level: L1/L2/L3）
输出：ml/datasets/processed/difficulty_{train,val,test}.jsonl
用法：
    python ml/datasets/prepare_difficulty_data.py
    python ml/datasets/prepare_difficulty_data.py --data-file ../newdata/chunks/questions.jsonl
"""

from __future__ import annotations

import argparse
import json
import random
from collections import Counter
from pathlib import Path

ML_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DATA_FILE = ML_DIR.parents[2] / "newdata" / "chunks" / "questions.jsonl"


def load_rows(path: Path) -> list[dict]:
    rows: list[dict] = []
    with path.open(encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def build_text(row: dict) -> str:
    parts = [
        row.get("question_type") or "",
        row.get("stem") or "",
        " ".join(row.get("options") or []),
        row.get("solution") or "",
    ]
    return "\n".join(p for p in parts if p).strip()


def main() -> None:
    parser = argparse.ArgumentParser(description="准备难度预测数据集")
    parser.add_argument("--data-file", type=Path, default=DEFAULT_DATA_FILE)
    parser.add_argument("--out-dir", type=Path, default=ML_DIR / "datasets" / "processed")
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    rows = load_rows(args.data_file)
    if not rows:
        raise SystemExit(f"数据文件为空或不存在: {args.data_file}")

    samples = [
        {"text": build_text(r), "label": r.get("level") or "L1", "chunk_id": r.get("chunk_id")}
        for r in rows
    ]
    rng = random.Random(args.seed)
    rng.shuffle(samples)
    n = len(samples)
    n_train = int(n * 0.8)
    n_val = int(n * 0.1)
    splits = {
        "train": samples[:n_train],
        "val": samples[n_train : n_train + n_val],
        "test": samples[n_train + n_val :],
    }
    args.out_dir.mkdir(parents=True, exist_ok=True)
    for name, items in splits.items():
        out = args.out_dir / f"difficulty_{name}.jsonl"
        with out.open("w", encoding="utf-8") as fh:
            for item in items:
                fh.write(json.dumps(item, ensure_ascii=False) + "\n")
        dist = Counter(item["label"] for item in items)
        print(f"{name}: {len(items)} 条 -> {out} 分布={dict(dist)}")


if __name__ == "__main__":
    main()
