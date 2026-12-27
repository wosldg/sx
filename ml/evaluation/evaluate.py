"""模型评估脚本（M7 粗版）。

用法：
    python ml/evaluation/evaluate.py --task difficulty
    python ml/evaluation/evaluate.py --task formula --pred-file predictions.jsonl
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

ML_DIR = Path(__file__).resolve().parent.parent


def load_jsonl(path: Path) -> list[dict]:
    rows: list[dict] = []
    with path.open(encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def levenshtein(a: str, b: str) -> int:
    if len(a) < len(b):
        a, b = b, a
    previous = list(range(len(b) + 1))
    for i, ca in enumerate(a, start=1):
        current = [i]
        for j, cb in enumerate(b, start=1):
            current.append(
                min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (ca != cb))
            )
        previous = current
    return previous[-1]


def evaluate_difficulty() -> None:
    import joblib
    from sklearn.metrics import accuracy_score, classification_report

    bundle_path = ML_DIR / "weights" / "difficulty_baseline.joblib"
    test_path = ML_DIR / "datasets" / "processed" / "difficulty_test.jsonl"
    if not bundle_path.exists() or not test_path.exists():
        raise SystemExit("缺少模型或测试集，请先运行 prepare_difficulty_data.py 与 train_difficulty_predictor.py")
    bundle = joblib.load(bundle_path)
    rows = load_jsonl(test_path)
    preds = bundle["model"].predict(bundle["vectorizer"].transform([r["text"] for r in rows]))
    labels = [r["label"] for r in rows]
    report = {
        "task": "difficulty",
        "test_size": len(rows),
        "accuracy": round(float(accuracy_score(labels, preds)), 4),
        "classification_report": classification_report(labels, preds, zero_division=0, output_dict=True),
    }
    out = ML_DIR / "evaluation" / "reports" / "difficulty_eval.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"difficulty accuracy={report['accuracy']} -> {out}")


def evaluate_formula(pred_file: Path) -> None:
    rows = load_jsonl(pred_file)
    if not rows:
        raise SystemExit(f"预测文件为空: {pred_file}")
    exact = 0
    total_chars = 0
    correct_chars = 0
    for row in rows:
        gt = row.get("gt", "")
        pred = row.get("pred", "")
        if gt == pred:
            exact += 1
        dist = levenshtein(gt, pred)
        total_chars += max(len(gt), 1)
        correct_chars += max(len(gt) - dist, 0)
    report = {
        "task": "formula",
        "samples": len(rows),
        "exact_match": round(exact / len(rows), 4),
        "char_accuracy": round(correct_chars / total_chars, 4),
    }
    out = ML_DIR / "evaluation" / "reports" / "formula_eval.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False), "->", out)


def main() -> None:
    parser = argparse.ArgumentParser(description="模型评估")
    parser.add_argument("--task", choices=["difficulty", "formula"], default="difficulty")
    parser.add_argument("--pred-file", type=Path, default=None)
    args = parser.parse_args()
    if args.task == "difficulty":
        evaluate_difficulty()
    else:
        if args.pred_file is None:
            raise SystemExit("--task formula 需要 --pred-file predictions.jsonl")
        evaluate_formula(args.pred_file)


if __name__ == "__main__":
    main()
