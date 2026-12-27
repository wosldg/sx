from __future__ import annotations

import json
import zipfile
from pathlib import Path
from typing import Any

from app.services.source_chunking import SourceBlock


def load_mineru_blocks(content_list_path: Path) -> list[SourceBlock]:
    items = _load_content_list(content_list_path)
    image_paths_by_page = _images_by_page(items)
    blocks: list[SourceBlock] = []

    for item in items:
        text = _item_text(item)
        if not text:
            continue
        page_idx = _page_idx(item)
        blocks.append(
            SourceBlock(
                text=text,
                page_idx=page_idx,
                image_paths=tuple(image_paths_by_page.get(page_idx, [])),
                heading_path=_heading_path(item),
            )
        )
    return blocks


def load_mineru_blocks_or_fallback(
    content_list_path: Path,
    markdown_text: str,
) -> tuple[list[SourceBlock], str]:
    try:
        if content_list_path.is_file():
            return load_mineru_blocks(content_list_path), ""

        archive_path = content_list_path.parent / "full.zip"
        blocks = load_mineru_blocks_from_zip(archive_path)
        if blocks:
            return blocks, ""
    except Exception as exc:
        warning = f"content_list metadata unavailable: {exc}"
        return _fallback_blocks(markdown_text), warning

    return (
        _fallback_blocks(markdown_text),
        f"content_list metadata unavailable: {content_list_path}",
    )


def load_mineru_blocks_from_zip(archive_path: Path) -> list[SourceBlock]:
    if not archive_path.is_file():
        return []
    with zipfile.ZipFile(archive_path) as archive:
        for name in archive.namelist():
            if name.endswith("content_list.json"):
                payload = archive.read(name).decode("utf-8", errors="ignore")
                items = json.loads(payload)
                if not isinstance(items, list):
                    return []
                temp_path = archive_path.parent / "content_list.json"
                temp_path.write_text(
                    json.dumps(items, ensure_ascii=False),
                    encoding="utf-8",
                )
                return load_mineru_blocks(temp_path)
    return []


def _load_content_list(path: Path) -> list[dict[str, Any]]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, list):
        raise ValueError("content_list.json must contain a list")
    return [item for item in payload if isinstance(item, dict)]


def _images_by_page(items: list[dict[str, Any]]) -> dict[int | None, list[str]]:
    result: dict[int | None, list[str]] = {}
    for item in items:
        image_path = _image_path(item)
        if not image_path:
            continue
        page_idx = _page_idx(item)
        result.setdefault(page_idx, []).append(image_path)
    return result


def _item_text(item: dict[str, Any]) -> str:
    for key in ("text", "content", "md_content"):
        value = item.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
    return ""


def _image_path(item: dict[str, Any]) -> str:
    for key in ("img_path", "image_path", "path"):
        value = item.get(key)
        if isinstance(value, str) and value.strip():
            return value.replace("\\", "/").strip()
    return ""


def _page_idx(item: dict[str, Any]) -> int | None:
    value = item.get("page_idx", item.get("page"))
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _heading_path(item: dict[str, Any]) -> tuple[str, ...]:
    heading = item.get("heading_path") or item.get("section_hierarchy")
    if isinstance(heading, list):
        return tuple(str(part) for part in heading if str(part).strip())
    title = item.get("title")
    if isinstance(title, str) and title.strip():
        return (title.strip(),)
    return ()


def _fallback_blocks(markdown_text: str) -> list[SourceBlock]:
    text = markdown_text.strip()
    if not text:
        return []
    return [SourceBlock(text=text)]
