# -*- mode: python ; coding: utf-8 -*-
"""SkillForge 单文件 exe 打包配置。

环境变量：
- SKILLFORGE_EDITION=core  仅核心后端 + 前端（快速验证打包链路）
- SKILLFORGE_EDITION=full  完整版：额外打包模型权重、Embedding 模型缓存、Milvus 索引、ffmpeg
"""

import importlib.util
import os
import sys
from pathlib import Path

from PyInstaller.utils.hooks import collect_submodules, copy_metadata

SPEC_DIR = Path(SPECPATH).resolve()          # .../packaging
REPO = SPEC_DIR.parent                       # .../backend 的上一级（仓库根）
BACKEND = REPO / "backend"
WORKSPACE = REPO.parents[1]                  # .../sx-project（knowledge/、data/ 所在处）
HOME = Path.home()
# static_ffmpeg 可能装在系统 site-packages（打包 venv 使用 --system-site-packages），按实际路径定位
_STATIC_FFMPEG_SPEC = importlib.util.find_spec("static_ffmpeg")
STATIC_FFMPEG_BIN = (
    Path(_STATIC_FFMPEG_SPEC.origin).resolve().parent / "bin"
    if _STATIC_FFMPEG_SPEC and _STATIC_FFMPEG_SPEC.origin
    else None
)

EDITION = os.environ.get("SKILLFORGE_EDITION", "full").lower()
FULL = EDITION == "full"
EXE_NAME = os.environ.get("SKILLFORGE_EXE_NAME", "SkillForge" if FULL else "SkillForge-core")

# ── 资源文件 ────────────────────────────────────────────────
datas = [
    (str(REPO / "frontend" / "out"), "frontend_out"),
    (str(BACKEND / ".env"), "."),
    (str(BACKEND / "storage" / "app.db"), "storage"),
    (str(BACKEND / "storage" / "uploads"), "storage/uploads"),
    (str(WORKSPACE / "knowledge"), "knowledge"),
    (str(WORKSPACE / "data" / "1" / "评分要点.md"), "data/1"),
    (str(REPO / "newdata" / "chunks"), "newdata/chunks"),
    (str(REPO / "lesson_plan_templates"), "lesson_plan_templates"),
    (str(REPO / "ml" / "weights" / "difficulty_baseline.joblib"), "ml/weights"),
]

if FULL:
    datas += [
        (str(REPO / "ml" / "weights" / "hmer_detection"), "ml/weights/hmer_detection"),
        (str(REPO / "ml" / "weights" / "trocr_formula"), "ml/weights/trocr_formula"),
        (str(REPO / "ml" / "weights" / "error_classifier"), "ml/weights/error_classifier"),
        (
            str(HOME / ".cache" / "skillforge" / "models" / "models" / "BAAI--bge-large-zh-v1.5"),
            "models_cache/models/BAAI--bge-large-zh-v1.5",
        ),
        # 目录型 datas：目标目录必须写成 milvus_data.db，否则内容会被摊平到 _MEIPASS 根目录
        (str(HOME / ".cache" / "skillforge" / "milvus_data.db"), "milvus_data.db"),
    ]
    if STATIC_FFMPEG_BIN and STATIC_FFMPEG_BIN.is_dir():
        datas.append((str(STATIC_FFMPEG_BIN), "static_ffmpeg/bin"))

# ── 隐式导入 ────────────────────────────────────────────────
hiddenimports = [
    "aiosqlite",
    "greenlet",
    "sqlalchemy.dialects.sqlite",
    "sqlalchemy.dialects.sqlite.aiosqlite",
    "sqlalchemy.ext.asyncio",
    "multipart",
    "python_multipart",
    "pwdlib.hashers.argon2",
    "uvicorn.logging",
    "uvicorn.loops.auto",
    "uvicorn.loops.asyncio",
    "uvicorn.protocols.http.auto",
    "uvicorn.protocols.http.h11_impl",
    "uvicorn.protocols.http.httptools_impl",
    "uvicorn.protocols.websockets.auto",
    "uvicorn.protocols.websockets.websockets_impl",
    "uvicorn.lifespan.on",
    "yaml",
    "docx",
    "reportlab",
    "openpyxl",
    "edge_tts",
    "langgraph",
    "static_ffmpeg",
]
hiddenimports += collect_submodules("app")
hiddenimports += collect_submodules("milvus_lite")

excludes = ["tkinter", "pytest", "IPython", "jupyter", "notebook"]

if FULL:
    hiddenimports += [
        "torch",
        "torchvision",
        "transformers",
        "sentence_transformers",
        "sklearn",
        "joblib",
        "PIL",
        "ultralytics",
        "pymilvus",
        "static_ffmpeg",
        "sentencepiece",
        "safetensors",
        "tokenizers",
        "accelerate",
    ]
    hiddenimports += collect_submodules("ultralytics")
    hiddenimports += collect_submodules("sentence_transformers")
    # 模型已随包内置，无需 ModelScope 下载链路；排除其连带拉入的训练框架以控制体积
    excludes += [
        "modelscope",
        "lightning",
        "pytorch_lightning",
        "pytorch_forecasting",
        "torchmetrics",
        "onnx",
        "onnxruntime",
        "onnxscript",
        "tensorboard",
    ]
    for dist_name in (
        "torch",
        "torchvision",
        "transformers",
        "sentence-transformers",
        "ultralytics",
        "scikit-learn",
        "numpy",
        "pymilvus",
        "milvus-lite",
        "huggingface-hub",
        "tokenizers",
        "safetensors",
        "static-ffmpeg",
    ):
        try:
            datas += copy_metadata(dist_name)
        except Exception as exc:  # noqa: BLE001
            print(f"[spec] skip metadata {dist_name}: {exc}")
else:
    excludes += [
        "torch",
        "torchvision",
        "torchaudio",
        "transformers",
        "sentence_transformers",
        "sentencepiece",
        "tokenizers",
        "safetensors",
        "sklearn",
        "scipy",
        "pandas",
        "matplotlib",
        "numba",
        "llvmlite",
        "onnx",
        "onnxruntime",
        "onnxscript",
        "ultralytics",
        "cv2",
        "pymilvus",
        "milvus_lite",
        "modelscope",
        "static_ffmpeg",
        "tensorboard",
    ]

a = Analysis(
    [str(SPEC_DIR / "desktop_entry.py")],
    pathex=[str(BACKEND)],
    binaries=[],
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=excludes,
    noarchive=False,
    optimize=0,
)

# 剔除 PyTorch CUDA 相关 DLL（目标机器使用 CPU 推理即可），并清理 torch 头文件/测试数据
_CUDA_HINTS = (
    "cublas",
    "cudnn",
    "cufft",
    "cufftw",
    "cusparse",
    "cusolver",
    "nvrtc",
    "nvjitlink",
    "curand",
    "cupti",
    "cudart",
    "caffe2_nvrtc",
    "nvtoolsext",
    "nvperf",
    "c10_cuda",
    "torch_cuda",
    "libiompstubs",
    "cufile",
    "nccl",
)


def _is_cuda_binary(entry_name: str) -> bool:
    low = entry_name.lower().replace("\\", "/")
    if not any(tag in low for tag in ("torch", "nvidia", "cuda")):
        return False
    base = low.rsplit("/", 1)[-1]
    return any(hint in base for hint in _CUDA_HINTS)


def _is_unneeded_data(entry_name: str) -> bool:
    low = entry_name.lower().replace("\\", "/")
    return (
        "/torch/include/" in low
        or "/torch/share/" in low
        or "/torch/test/" in low
        or low.startswith("torch/include/")
        or low.startswith("torch/test/")
        or "/nvidia/" in low
    )


if FULL:
    before_bin = len(a.binaries)
    a.binaries = [b for b in a.binaries if not _is_cuda_binary(b[0])]
    before_data = len(a.datas)
    a.datas = [d for d in a.datas if not _is_unneeded_data(d[0])]
    print(f"[spec] binaries filtered: {before_bin} -> {len(a.binaries)}; datas: {before_data} -> {len(a.datas)}")

# torchvision 0.29 的原生扩展改名为 _C_stable.pyd / image_stable.pyd，PyInstaller 旧 hook 收集不到，手动补齐
if FULL:
    _tv_spec = importlib.util.find_spec("torchvision")
    if _tv_spec and _tv_spec.origin:
        _tv_dir = Path(_tv_spec.origin).resolve().parent
        for _f in sorted(_tv_dir.iterdir()):
            if _f.is_file() and _f.suffix.lower() in (".pyd", ".dll"):
                a.binaries.append((f"torchvision\\{_f.name}", str(_f), "BINARY"))
        print(f"[spec] torchvision native files added from {_tv_dir}")

# milvus_data.db/LOCK 是运行期锁文件，可能被正在运行的 Milvus 进程占用，打包不需要
a.datas = [
    d for d in a.datas
    if not d[0].replace("\\", "/").endswith("milvus_data.db/LOCK")
]
a.binaries = [
    b for b in a.binaries
    if not b[0].replace("\\", "/").endswith("milvus_data.db/LOCK")
]

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name=EXE_NAME,
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=True,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)
