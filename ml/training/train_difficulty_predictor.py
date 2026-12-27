"""试题难度预测模型训练脚本（M7 粗版基线）。

粗版基线：TF-IDF（字符 n-gram）+ LogisticRegression，输出 L1/L2/L3/L4 分类。
TODO（队友细化）：升级为 BERT/RoBERTa-wwm 微调（transformers），对比指标。

用法：
    python ml/datasets/prepare_difficulty_data.py
    python ml/training/train_difficulty_predictor.py
产物：
    ml/weights/difficulty_baseline.joblib
    ml/evaluation/reports/difficulty_metrics.json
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


def main() -> None:
    parser = argparse.ArgumentParser(description="训练试题难度预测模型（粗版基线）")
    parser.add_argument("--data-dir", type=Path, default=ML_DIR / "datasets" / "processed")
    parser.add_argument("--weights-dir", type=Path, default=ML_DIR / "weights")
    parser.add_argument("--report-dir", type=Path, default=ML_DIR / "evaluation" / "reports")
    args = parser.parse_args()

    from sklearn.feature_extraction.text import TfidfVectorizer
    from sklearn.linear_model import LogisticRegression
    from sklearn.metrics import accuracy_score, classification_report, confusion_matrix
    import joblib

    train = load_jsonl(args.data_dir / "difficulty_train.jsonl")
    val = load_jsonl(args.data_dir / "difficulty_val.jsonl")
    test = load_jsonl(args.data_dir / "difficulty_test.jsonl")
    if not train or not test:
        raise SystemExit("缺少训练/测试数据，请先运行 ml/datasets/prepare_difficulty_data.py")

    x_train = [r["text"] for r in train]
    y_train = [r["label"] for r in train]
    x_val = [r["text"] for r in val]
    y_val = [r["label"] for r in val]
    x_test = [r["text"] for r in test]
    y_test = [r["label"] for r in test]

    vectorizer = TfidfVectorizer(analyzer="char", ngram_range=(1, 3), max_features=20000)
    x_train_vec = vectorizer.fit_transform(x_train)
    model = LogisticRegression(max_iter=1000)
    model.fit(x_train_vec, y_train)

    metrics: dict = {
        "model": "tfidf_char_lr_baseline",
        "train_size": len(train),
        "val_size": len(val),
        "test_size": len(test),
        "labels": sorted(set(y_train) | set(y_test)),
    }
    if x_val:
        val_pred = model.predict(vectorizer.transform(x_val))
        metrics["val_accuracy"] = round(float(accuracy_score(y_val, val_pred)), 4)
    test_pred = model.predict(vectorizer.transform(x_test))
    metrics["test_accuracy"] = round(float(accuracy_score(y_test, test_pred)), 4)
    metrics["confusion_matrix"] = confusion_matrix(y_test, test_pred).tolist()
    metrics["classification_report"] = classification_report(
        y_test, test_pred, zero_division=0, output_dict=True
    )

    args.weights_dir.mkdir(parents=True, exist_ok=True)
    args.report_dir.mkdir(parents=True, exist_ok=True)
    joblib.dump({"vectorizer": vectorizer, "model": model}, args.weights_dir / "difficulty_baseline.joblib")
    (args.report_dir / "difficulty_metrics.json").write_text(
        json.dumps(metrics, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(json.dumps({k: metrics[k] for k in ("model", "val_accuracy", "test_accuracy") if k in metrics}, ensure_ascii=False))


if __name__ == "__main__":
    main()
