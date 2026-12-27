from __future__ import annotations

import hashlib
import json
from typing import Any

from app.services.source_chunking import SourceChunk


def build_source_doc_record(
    *,
    chunk: SourceChunk,
    source_path: str,
    file_name: str,
    course: str,
    school: str,
    resource_type: str,
    parse_method: str,
    source_format: str,
    skill_ids: list[str],
    chunk_index: int,
) -> dict[str, Any]:
    source_format = source_format.lower().lstrip(".")
    heading_path = list(chunk.heading_path)
    image_paths = list(chunk.image_paths)
    search_text = _build_search_text(
        chunk=chunk,
        source_path=source_path,
        file_name=file_name,
        course=course,
        school=school,
        resource_type=resource_type,
        parse_method=parse_method,
        source_format=source_format,
        chunk_index=chunk_index,
    )
    content_id = _stable_content_id(
        source_path=source_path,
        chunk_index=chunk_index,
        chunk=chunk,
        source_format=source_format,
    )

    jsonl_record: dict[str, Any] = {
        "content_id": content_id,
        "title": file_name[:300],
        "content_type": "source_doc",
        "difficulty": "intermediate",
        "unit_ids": skill_ids,
        "search_text": search_text[:4096],
        "source_path": source_path,
        "file_name": file_name,
        "course": course,
        "school": school,
        "resource_type": resource_type,
        "parse_method": parse_method,
        "page_idx_start": chunk.page_idx_start,
        "page_idx_end": chunk.page_idx_end,
        "image_paths": image_paths,
        "heading_path": heading_path,
        "sheet_name": chunk.sheet_name,
        "source_format": source_format,
        "chunk_strategy": chunk.chunk_strategy,
        "_text_for_embed": search_text,
    }
    jsonl_record["milvus_row"] = to_milvus_row(jsonl_record)
    return jsonl_record


def to_milvus_row(record: dict[str, Any]) -> dict[str, Any]:
    return {
        "content_id": record["content_id"],
        "title": record["title"],
        "content_type": record["content_type"],
        "difficulty": record["difficulty"],
        "unit_ids": record["unit_ids"],
        "search_text": record["search_text"],
        "page_idx_start": _page_to_milvus(record.get("page_idx_start")),
        "page_idx_end": _page_to_milvus(record.get("page_idx_end")),
        "image_paths": json.dumps(record.get("image_paths", []), ensure_ascii=False),
        "heading_path": json.dumps(record.get("heading_path", []), ensure_ascii=False),
        "sheet_name": record.get("sheet_name") or "",
        "source_format": record.get("source_format") or "",
        "chunk_strategy": record.get("chunk_strategy") or "",
    }


def _build_search_text(
    *,
    chunk: SourceChunk,
    source_path: str,
    file_name: str,
    course: str,
    school: str,
    resource_type: str,
    parse_method: str,
    source_format: str,
    chunk_index: int,
) -> str:
    heading = " > ".join(chunk.heading_path)
    sheet = chunk.sheet_name or ""
    location = ""
    if chunk.page_idx_start is not None:
        location = f"pages={chunk.page_idx_start}-{chunk.page_idx_end}"
    elif sheet:
        location = f"sheet={sheet}"
    metadata = (
        f"[source_doc] course={course} | school={school} | rtype={resource_type} | "
        f"src={source_path} | format={source_format} | parse={parse_method} | "
        f"strategy={chunk.chunk_strategy} | chunk={chunk_index} | {location}"
    )
    header_parts = [file_name, heading, sheet]
    header = "\n".join(part for part in header_parts if part)
    return f"{metadata}\n\n{header}\n\n{chunk.text}".strip()


def _stable_content_id(
    *,
    source_path: str,
    chunk_index: int,
    chunk: SourceChunk,
    source_format: str,
) -> str:
    basis = "|".join(
        [
            source_path,
            source_format,
            str(chunk_index),
            chunk.chunk_strategy,
            str(chunk.page_idx_start),
            str(chunk.page_idx_end),
            chunk.text,
        ]
    )
    return "src_" + hashlib.sha1(basis.encode("utf-8")).hexdigest()[:16]


def _page_to_milvus(value: Any) -> int:
    if value is None:
        return -1
    try:
        return int(value)
    except (TypeError, ValueError):
        return -1
