from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Iterable


MAX_SECTION_CHARS = 1200
SLIDE_LIMIT_CHARS = 1500
TARGET_WINDOW_CHARS = 700
OVERLAP_CHARS = 80


@dataclass(frozen=True)
class SourceBlock:
    text: str
    page_idx: int | None = None
    image_paths: tuple[str, ...] = ()
    heading_path: tuple[str, ...] = ()
    sheet_name: str | None = None


@dataclass(frozen=True)
class SourceChunk:
    text: str
    page_idx_start: int | None
    page_idx_end: int | None
    image_paths: tuple[str, ...]
    heading_path: tuple[str, ...]
    sheet_name: str | None
    chunk_strategy: str


def chunk_document(
    blocks: Iterable[SourceBlock],
    *,
    source_format: str,
) -> list[SourceChunk]:
    normalized = [block for block in blocks if block.text.strip()]
    fmt = source_format.lower().lstrip(".")

    if fmt in {"ppt", "pptx"}:
        return _chunk_slides(normalized)
    if fmt in {"pdf", "doc", "docx"}:
        return _chunk_paginated_sections(normalized)
    if fmt in {"xls", "xlsx"}:
        return _chunk_sheets(normalized)
    if fmt in {"html", "htm", "md", "txt"}:
        return _chunk_heading_sections(normalized)
    return _chunk_paginated_sections(normalized)


def split_with_limit(
    text: str,
    *,
    limit: int = MAX_SECTION_CHARS,
    target_size: int = TARGET_WINDOW_CHARS,
    overlap: int = OVERLAP_CHARS,
) -> list[str]:
    text = _normalize_text(text)
    if not text:
        return []
    if len(text) <= limit:
        return [text]

    paragraphs = [part.strip() for part in re.split(r"\n{2,}", text) if part.strip()]
    if not paragraphs:
        paragraphs = [text]

    chunks: list[str] = []
    current = ""
    for paragraph in paragraphs:
        if len(paragraph) > limit:
            if current:
                chunks.append(current)
                current = ""
            chunks.extend(
                _split_sentences(
                    paragraph,
                    target_size=target_size,
                    limit=limit,
                    overlap=overlap,
                )
            )
            continue

        candidate = f"{current}\n\n{paragraph}".strip() if current else paragraph
        if len(candidate) <= limit:
            current = candidate
        else:
            chunks.append(current)
            current = paragraph

    if current:
        chunks.append(current)
    return chunks


def _chunk_slides(blocks: list[SourceBlock]) -> list[SourceChunk]:
    groups = _group_by_key(blocks, lambda block: block.page_idx)
    result: list[SourceChunk] = []
    for _, group in groups:
        text = "\n\n".join(block.text.strip() for block in group)
        parts = (
            [text]
            if len(_normalize_text(text)) <= SLIDE_LIMIT_CHARS
            else split_with_limit(text, limit=MAX_SECTION_CHARS)
        )
        strategy = "slide" if len(parts) == 1 else "sentence_window"
        result.extend(_make_chunks(parts, group, strategy))
    return result


def _chunk_paginated_sections(blocks: list[SourceBlock]) -> list[SourceChunk]:
    groups = _group_contiguous_by_key(blocks, lambda block: block.heading_path)
    result: list[SourceChunk] = []
    for _, group in groups:
        text = "\n\n".join(block.text.strip() for block in group)
        parts = split_with_limit(text, limit=MAX_SECTION_CHARS)
        strategy = "heading_paragraph" if len(parts) == 1 else "sentence_window"
        result.extend(_make_chunks(parts, group, strategy))
    return result


def _chunk_sheets(blocks: list[SourceBlock]) -> list[SourceChunk]:
    groups = _group_contiguous_by_key(blocks, lambda block: block.sheet_name)
    result: list[SourceChunk] = []
    for _, group in groups:
        text = "\n\n".join(block.text.strip() for block in group)
        if len(_normalize_text(text)) <= 1500:
            parts = [_normalize_text(text)]
            strategy = "sheet"
        else:
            parts = split_with_limit(text, limit=MAX_SECTION_CHARS)
            strategy = "sheet_region"
        result.extend(_make_chunks(parts, group, strategy))
    return result


def _chunk_heading_sections(blocks: list[SourceBlock]) -> list[SourceChunk]:
    result: list[SourceChunk] = []
    for block in blocks:
        parts = split_with_limit(block.text, limit=MAX_SECTION_CHARS)
        if len(parts) == 1:
            strategy = "heading" if block.heading_path else "paragraph"
        else:
            strategy = "sentence_window"
        result.extend(_make_chunks(parts, [block], strategy))
    return result


def _make_chunks(
    parts: list[str],
    blocks: list[SourceBlock],
    strategy: str,
) -> list[SourceChunk]:
    page_indices = [block.page_idx for block in blocks if block.page_idx is not None]
    page_start = min(page_indices) if page_indices else None
    page_end = max(page_indices) if page_indices else None
    image_paths = _unique_paths(
        path for block in blocks for path in block.image_paths
    )
    heading_path = next(
        (block.heading_path for block in blocks if block.heading_path),
        (),
    )
    sheet_name = next(
        (block.sheet_name for block in blocks if block.sheet_name),
        None,
    )
    return [
        SourceChunk(
            text=part,
            page_idx_start=page_start,
            page_idx_end=page_end,
            image_paths=image_paths,
            heading_path=heading_path,
            sheet_name=sheet_name,
            chunk_strategy=strategy,
        )
        for part in parts
        if part.strip()
    ]


def _split_sentences(
    text: str,
    *,
    target_size: int,
    limit: int,
    overlap: int,
) -> list[str]:
    sentences = [
        part.strip()
        for part in re.split(r"(?<=[。！？!?；;．.])\s*|\n+", text)
        if part.strip()
    ]
    if not sentences:
        sentences = [text]

    result: list[str] = []
    current = ""
    for sentence in sentences:
        if len(sentence) > limit:
            if current:
                result.append(current)
                current = ""
            result.extend(_hard_split(sentence, limit))
            continue

        candidate = f"{current}{sentence}" if current else sentence
        if current and len(candidate) > target_size:
            result.append(current)
            tail = current[-overlap:] if overlap else ""
            current = f"{tail}{sentence}"
        else:
            current = candidate

        if len(current) >= limit:
            result.append(current[:limit])
            current = current[limit - overlap :] if overlap else ""

    if current:
        result.append(current)
    return result


def _hard_split(text: str, limit: int) -> list[str]:
    return [text[start : start + limit] for start in range(0, len(text), limit)]


def _normalize_text(text: str) -> str:
    return re.sub(r"[ \t]+\n", "\n", re.sub(r"\n{3,}", "\n\n", text)).strip()


def _unique_paths(paths: Iterable[str]) -> tuple[str, ...]:
    seen: set[str] = set()
    result: list[str] = []
    for path in paths:
        if path and path not in seen:
            seen.add(path)
            result.append(path)
    return tuple(result)


def _group_by_key(
    blocks: list[SourceBlock],
    key_fn,
) -> list[tuple[object, list[SourceBlock]]]:
    groups: dict[object, list[SourceBlock]] = {}
    order: list[object] = []
    for block in blocks:
        key = key_fn(block)
        if key not in groups:
            groups[key] = []
            order.append(key)
        groups[key].append(block)
    return [(key, groups[key]) for key in order]


def _group_contiguous_by_key(
    blocks: list[SourceBlock],
    key_fn,
) -> list[tuple[object, list[SourceBlock]]]:
    if not blocks:
        return []
    groups: list[tuple[object, list[SourceBlock]]] = []
    current_key = key_fn(blocks[0])
    current = [blocks[0]]
    for block in blocks[1:]:
        key = key_fn(block)
        if key == current_key:
            current.append(block)
        else:
            groups.append((current_key, current))
            current_key = key
            current = [block]
    groups.append((current_key, current))
    return groups
