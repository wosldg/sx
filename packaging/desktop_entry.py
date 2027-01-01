"""SkillForge 桌面版启动入口（PyInstaller 单文件 exe 使用）。

职责：
1. 解析 .env（内嵌默认配置 + 数据目录覆盖），设置运行环境变量；
2. 首次运行把内嵌的种子数据库 / Milvus 索引复制到可写数据目录；
3. 启动 FastAPI（含前端静态页面托管），健康检查通过后自动打开浏览器；
4. 关闭控制台窗口即停止服务。
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import shutil
import socket
import sys
import threading
import time
import traceback
import urllib.request
import webbrowser
from pathlib import Path

APP_NAME = "SkillForge 高中数学智能体"


def _is_frozen() -> bool:
    return bool(getattr(sys, "frozen", False))


def _bundle_root() -> Path:
    """只读资源根目录：冻结时为 _MEIPASS，源码运行时为仓库根目录。"""
    if _is_frozen():
        return Path(getattr(sys, "_MEIPASS", Path(sys.executable).resolve().parent))
    return Path(__file__).resolve().parent.parent


def _load_env_file(path: Path, override: bool) -> None:
    if not path.is_file():
        return
    try:
        text = path.read_text(encoding="utf-8-sig")
    except OSError:
        return
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        if override or key not in os.environ:
            os.environ[key] = value


def _prepare_data_dir() -> Path:
    candidates: list[Path] = []
    env_dir = os.environ.get("SKILLFORGE_DATA_DIR")
    if env_dir:
        candidates.append(Path(env_dir))
    if _is_frozen():
        # 默认放在 exe 同目录的 data/，便于拷贝整个文件夹携带数据
        candidates.append(Path(sys.executable).resolve().parent / "data")
        local_app_data = os.environ.get("LOCALAPPDATA")
        if local_app_data:
            candidates.append(Path(local_app_data) / "SkillForge" / "data")
    else:
        candidates.append(_bundle_root() / "backend")

    for candidate in candidates:
        try:
            (candidate / "storage" / "uploads").mkdir(parents=True, exist_ok=True)
            probe = candidate / ".write_test"
            probe.write_text("ok", encoding="utf-8")
            probe.unlink()
            return candidate
        except OSError:
            continue
    raise SystemExit("无法创建可写数据目录，请确认磁盘权限或设置 SKILLFORGE_DATA_DIR。")


def _seed_file(src: Path, dst: Path, label: str) -> None:
    if dst.exists() or not src.is_file():
        return
    try:
        dst.parent.mkdir(parents=True, exist_ok=True)
        print(f"[初始化] 正在释放{label}（首次运行需要一点时间）...", flush=True)
        shutil.copy2(src, dst)
    except OSError as exc:
        print(f"[警告] 释放{label}失败：{exc}", flush=True)


def _seed_dir(src: Path, dst: Path, label: str, *, replace_if_empty: bool = False) -> None:
    if not src.is_dir():
        return
    if dst.exists():
        if replace_if_empty and dst.is_dir() and not any(dst.iterdir()):
            shutil.rmtree(dst, ignore_errors=True)
        else:
            return
    try:
        dst.parent.mkdir(parents=True, exist_ok=True)
        print(f"[初始化] 正在释放{label}（首次运行需要一点时间）...", flush=True)
        shutil.copytree(src, dst)
    except OSError as exc:
        print(f"[警告] 释放{label}失败：{exc}", flush=True)


def _merge_dir(src: Path, dst: Path, label: str) -> None:
    """目录合并释放：只补缺失文件，不覆盖已有文件（用于上传图片等用户数据）。"""
    if not src.is_dir():
        return
    try:
        copied = 0
        for item in src.rglob("*"):
            if item.is_file():
                target = dst / item.relative_to(src)
                if not target.exists():
                    target.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(item, target)
                    copied += 1
        if copied:
            print(f"[初始化] 已释放{label}（{copied} 个文件）", flush=True)
    except OSError as exc:
        print(f"[警告] 释放{label}失败：{exc}", flush=True)


def _prepare_environment(data_dir: Path) -> None:
    bundle = _bundle_root()
    set("SKILLFORGE_DATA_DIR", str(data_dir))

    # 配置优先级：进程环境变量 > 数据目录 .env > 内嵌 .env
    bundled_env = bundle / ".env"
    _load_env_file(bundled_env, override=False)
    external_env = data_dir / ".env"
    if _is_frozen() and not external_env.exists() and bundled_env.is_file():
        try:
            shutil.copy2(bundled_env, external_env)
        except OSError:
            pass
    if external_env.resolve() != bundled_env.resolve():
        _load_env_file(external_env, override=True)

    # 种子数据
    storage = data_dir / "storage"
    _seed_file(bundle / "storage" / "app.db", storage / "app.db", "数据库")
    _merge_dir(bundle / "storage" / "uploads", storage / "uploads", "示例上传图片")
    milvus_db = data_dir / "milvus_data.db"
    _seed_dir(bundle / "milvus_data.db", milvus_db, "向量索引", replace_if_empty=True)

    # 关键运行参数（强制指向可写数据目录）
    db_path = (storage / "app.db").resolve().as_posix()
    set("DATABASE_URL", f"sqlite+aiosqlite:///{db_path}")
    set("MILVUS_MODE", os.environ.get("MILVUS_MODE", "lite"))
    set("MILVUS_LITE_PATH", milvus_db.resolve().as_posix())
    set("PYTHONUTF8", "1")
    set("PYTHONIOENCODING", "utf-8")
    if (bundle / "models_cache").is_dir():
        set("SKILLFORGE_MODEL_DIR", str(bundle / "models_cache"))
        set("HF_HUB_OFFLINE", "1")
        set("TRANSFORMERS_OFFLINE", "1")


def set(key: str, value: str) -> None:  # noqa: A001 - 简单包装，语义清晰
    os.environ[key] = value


def _port_available(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        try:
            sock.bind(("127.0.0.1", port))
            return True
        except OSError:
            return False


def _is_skillforge(port: int) -> bool:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/v1/health", timeout=1.5) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        return data.get("status") == "ok" and data.get("service") == "skillforge-api"
    except Exception:
        return False


def _choose_port(preferred: int) -> int:
    for port in range(preferred, preferred + 30):
        if _port_available(port):
            return port
    return 0  # 由系统分配


def _open_browser_when_ready(url: str, stop: threading.Event) -> None:
    deadline = time.time() + 180
    while time.time() < deadline and not stop.is_set():
        try:
            with urllib.request.urlopen(f"{url}/api/v1/health", timeout=1.5):
                pass
            webbrowser.open(url)
            return
        except Exception:
            time.sleep(0.4)


def main() -> int:
    parser = argparse.ArgumentParser(description=APP_NAME)
    parser.add_argument("--no-browser", action="store_true", help="启动后不自动打开浏览器")
    parser.add_argument("--port", type=int, default=0, help="指定端口（默认 8000，占用时自动递增）")
    parser.add_argument("--self-test", action="store_true", help="仅执行打包完整性自检后退出")
    args = parser.parse_args()

    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
        datefmt="%H:%M:%S",
    )

    if not _is_frozen():
        # 源码运行时的最小保证
        backend_dir = _bundle_root() / "backend"
        if str(backend_dir) not in sys.path:
            sys.path.insert(0, str(backend_dir))

    print("=" * 64, flush=True)
    print(f"  {APP_NAME} - 本地桌面版", flush=True)
    print("=" * 64, flush=True)

    data_dir = _prepare_data_dir()
    _prepare_environment(data_dir)
    print(f"[初始化] 数据目录：{data_dir}", flush=True)

    if args.self_test:
        return _self_test(_bundle_root(), data_dir)

    preferred = args.port or int(os.environ.get("SKILLFORGE_PORT", "8000") or "8000")
    if _is_skillforge(preferred):
        url = f"http://127.0.0.1:{preferred}"
        print(f"[提示] 检测到已运行的实例：{url}，直接打开页面。", flush=True)
        if not args.no_browser:
            webbrowser.open(url)
        return 0

    port = _choose_port(preferred)
    stop = threading.Event()
    if port == 0:
        # 极端情况下回退到随机可用端口
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]

    url = f"http://127.0.0.1:{port}"
    if not args.no_browser:
        threading.Thread(target=_open_browser_when_ready, args=(url, stop), daemon=True).start()

    print(f"[启动] 服务地址：{url}", flush=True)
    print("[启动] 首次加载模型可能需要稍等，浏览器会自动打开页面。", flush=True)
    print("[启动] 关闭本窗口或按 Ctrl+C 即可停止服务。", flush=True)

    import uvicorn

    from app.main import app

    try:
        uvicorn.run(
            app,
            host="127.0.0.1",
            port=port,
            log_level="info",
            loop="asyncio",
            access_log=False,
        )
    finally:
        stop.set()
    return 0


def _self_test(bundle: Path, data_dir: Path) -> int:
    """打包完整性自检：核对内置资源，并真实加载模型 / 执行一次向量检索。"""
    import asyncio

    failures: list[str] = []

    def check(name: str, cond: bool, detail: str = "") -> None:
        print(f"  [{'OK' if cond else 'FAIL'}] {name}" + (f" — {detail}" if detail else ""), flush=True)
        if not cond:
            failures.append(name)

    print("[自检] 资源文件：", flush=True)
    check("前端静态页面", (bundle / "frontend_out" / "index.html").is_file())
    check("种子数据库", (bundle / "storage" / "app.db").is_file())
    check("Milvus 向量索引", (bundle / "milvus_data.db").exists())
    check("TrOCR 公式识别权重", (bundle / "ml" / "weights" / "trocr_formula" / "config.json").is_file())
    check("HMER 检测权重", (bundle / "ml" / "weights" / "hmer_detection" / "best.pt").is_file())
    check("错因分类权重", (bundle / "ml" / "weights" / "error_classifier" / "config.json").is_file())
    check("ffmpeg", (bundle / "static_ffmpeg" / "bin" / "win32" / "ffmpeg.exe").is_file())
    check("BGE 模型缓存", (bundle / "models_cache" / "models" / "BAAI--bge-large-zh-v1.5").is_dir())

    print("[自检] 重型依赖导入：", flush=True)
    for mod in (
        "torch",
        "transformers",
        "sentence_transformers",
        "ultralytics",
        "pymilvus",
        "milvus_lite",
        "sklearn",
        "joblib",
        "static_ffmpeg",
    ):
        try:
            module = __import__(mod)
            check(f"import {mod}", True, str(getattr(module, "__version__", "")))
        except Exception as exc:  # noqa: BLE001
            check(f"import {mod}", False, f"{type(exc).__name__}: {exc}")
            traceback.print_exc()

    async def _async_checks() -> None:
        vector: list[float] | None = None
        try:
            from app.services.embedding import BGELargeEmbeddingService

            service = BGELargeEmbeddingService()
            vector = await service.embed("自检：函数的单调性与导数")
            check("BGE 向量推理", len(vector) == 1024, f"dim={len(vector)}")
        except Exception as exc:  # noqa: BLE001
            check("BGE 向量推理", False, f"{type(exc).__name__}: {exc}")
            traceback.print_exc()
        try:
            from app.services.milvus_client import MilvusService

            milvus = MilvusService()
            await milvus.connect()
            # 持久化的 collection 初始可能处于 released 状态，检索前先确保已加载
            await milvus.ensure_math_chunks()
            if vector is not None:
                hits = await milvus.search_math_chunks(vector, top_k=2, include_needs_review=True)
                check("Milvus 向量检索", len(hits) > 0, f"hits={len(hits)}")
            else:
                check("Milvus 连接", True)
            await milvus.disconnect()
        except Exception as exc:  # noqa: BLE001
            check("Milvus 向量检索", False, f"{type(exc).__name__}: {exc}")
            traceback.print_exc()

    asyncio.run(_async_checks())
    if failures:
        print(f"[自检] 失败 {len(failures)} 项：{'、'.join(failures)}", flush=True)
        return 1
    print("[自检] 全部通过", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
