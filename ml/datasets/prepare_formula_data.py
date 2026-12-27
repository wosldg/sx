"""手写数学公式识别数据集准备（M7 占位脚本）。

目标：把公开数据集（CROHME / HME100K）与自采样本统一成如下格式：

    ml/datasets/formula/
    ├── images/                 # 公式/解题片段裁剪图（png/jpg）
    ├── labels.jsonl            # 每行 {"image": "images/xxx.png", "latex": "x^2+1=0", "source": "crohme|hme100k|self"}
    └── splits.json             # {"train": [...], "val": [...], "test": [...]}（图片相对路径列表）

自采样本标注规范：
- 裁剪到单条公式或解题步骤，避免整页倾斜/阴影；
- latex 用标准 LaTeX（分式 \\frac{}{}，上标 ^，下标 _，根号 \\sqrt{}）；
- 每人至少 20~50 张，覆盖常见函数、方程、不等式、数列、解析几何公式。

用法：
    python ml/datasets/prepare_formula_data.py --check
    python ml/datasets/prepare_formula_data.py --merge --extra labels_self.jsonl
"""

from __future__ import annotations

import argparse
import json
import random
from pathlib import Path

ML_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DIR = ML_DIR / "datasets" / "formula"


def load_labels(path: Path) -> list[dict]:
    rows: list[dict] = []
    with path.open(encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def check(data_dir: Path) -> None:
    labels_path = data_dir / "labels.jsonl"
    if not labels_path.exists():
        print(f"[提示] 未找到 {labels_path}，请先放入公开数据集或自采样本并按 README 生成 labels.jsonl")
        return
    rows = load_labels(labels_path)
    missing = [r["image"] for r in rows if not (data_dir / r["image"]).exists()]
    print(f"标注条数: {len(rows)}，缺失图片: {len(missing)}")
    if missing:
        print("缺失示例:", missing[:5])


def merge(data_dir: Path, extra: Path, seed: int = 42) -> None:
    labels_path = data_dir / "labels.jsonl"
    rows = load_labels(labels_path) if labels_path.exists() else []
    extra_rows = load_labels(extra)
    rows.extend(extra_rows)
    # 去重（image 相同保留最后一条）
    dedup = {r["image"]: r for r in rows}
    rows = list(dedup.values())
    rng = random.Random(seed)
    rng.shuffle(rows)
    n = len(rows)
    n_train = int(n * 0.8)
    n_val = int(n * 0.1)
    splits = {
        "train": [r["image"] for r in rows[:n_train]],
        "val": [r["image"] for r in rows[n_train : n_train + n_val]],
        "test": [r["image"] for r in rows[n_train + n_val :]],
    }
    labels_path.write_text(
        "\n".join(json.dumps(r, ensure_ascii=False) for r in rows) + "\n", encoding="utf-8"
    )
    (data_dir / "splits.json").write_text(json.dumps(splits, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"合并完成: {n} 条 -> {labels_path}，划分 train={len(splits['train'])} val={len(splits['val'])} test={len(splits['test'])}")


def main() -> None:
    parser = argparse.ArgumentParser(description="手写公式识别数据集准备")
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_DIR)
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--merge", action="store_true")
    parser.add_argument("--extra", type=Path, default=None)
    args = parser.parse_args()

    if args.check:
        check(args.data_dir)
    elif args.merge:
        if args.extra is None:
            raise SystemExit("--merge 需要同时提供 --extra 标注文件")
        merge(args.data_dir, args.extra)
    else:
        print("请使用 --check 或 --merge --extra <file>")


if __name__ == "__main__":
    main()
