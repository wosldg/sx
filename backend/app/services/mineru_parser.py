"""MinerU-backed document parsing for cleaned resources.

This module intentionally avoids hard dependencies on the backend runtime stack.
It can run from a standalone script with only Python stdlib plus openpyxl.
"""

from __future__ import annotations

import hashlib
import http.client
import io
import json
import os
import re
import time
import urllib.error
import urllib.request
import urllib.parse
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterable, Protocol, Sequence

LOCAL_TEXT_EXTENSIONS = {".md", ".txt"}
LOCAL_EXCEL_EXTENSIONS = {".xls"}
MINERU_EXTENSIONS = {
    ".pdf",
    ".doc",
    ".docx",
    ".ppt",
    ".pptx",
    ".xlsx",
    ".png",
    ".jpg",
    ".jpeg",
    ".bmp",
    ".tiff",
    ".html",
    ".htm",
}
HTML_EXTENSIONS = {".html", ".htm"}
DONE_STATES = {"done", "success", "finished", "complete"}
FAILED_STATES = {"failed", "error", "timeout"}


@dataclass(frozen=True)
class MinerUParserConfig:
    base_url: str = "https://mineru.net"
    api_token: str = ""
    model_version: str = "vlm"
    poll_interval_seconds: float = 5.0
    poll_timeout_seconds: float = 600.0
    batch_size: int = 20

    @classmethod
    def from_env(cls) -> "MinerUParserConfig":
        return cls(
            base_url=os.getenv("MINERU_BASE_URL", "https://mineru.net").rstrip("/"),
            api_token=os.getenv("MINERU_API_TOKEN", ""),
            model_version=os.getenv("MINERU_MODEL_VERSION", "vlm"),
            poll_interval_seconds=float(os.getenv("MINERU_POLL_INTERVAL_SECONDS", "5")),
            poll_timeout_seconds=float(os.getenv("MINERU_POLL_TIMEOUT_SECONDS", "600")),
            batch_size=int(os.getenv("MINERU_BATCH_SIZE", "20")),
        )


def load_dotenv_file(path: Path) -> None:
    if not path.is_file():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            continue
        key, value = stripped.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        os.environ.setdefault(key, value)


@dataclass(frozen=True)
class ParsedDocument:
    source_path: Path
    output_dir: Path
    markdown_path: Path
    archive_path: Path | None
    method: str
    batch_id: str | None
    data_id: str
    source_hash: str


@dataclass(frozen=True)
class HttpResponse:
    status_code: int
    content: bytes
    headers: dict[str, str]

    @property
    def text(self) -> str:
        return self.content.decode("utf-8", errors="ignore")

    def json(self) -> dict[str, Any]:
        payload = json.loads(self.text)
        if not isinstance(payload, dict):
            raise RuntimeError("Expected JSON object from MinerU")
        return payload

    def raise_for_status(self) -> None:
        if self.status_code >= 400:
            raise RuntimeError(f"HTTP {self.status_code}: {self.text[:300]}")


class HttpTransport(Protocol):
    def request(
        self,
        method: str,
        url: str,
        headers: dict[str, str] | None = None,
        json_body: dict[str, Any] | None = None,
        content: bytes | None = None,
    ) -> HttpResponse:
        ...


class UrlLibTransport:
    def __init__(self, base_url: str, timeout_seconds: float = 60.0) -> None:
        self.base_url = base_url.rstrip("/")
        self.timeout_seconds = timeout_seconds

    def request(
        self,
        method: str,
        url: str,
        headers: dict[str, str] | None = None,
        json_body: dict[str, Any] | None = None,
        content: bytes | None = None,
    ) -> HttpResponse:
        if content is not None and json_body is None and url.startswith(("http://", "https://")):
            return self._binary_request(method, url, dict(headers or {}), content)

        target = url if url.startswith(("http://", "https://")) else f"{self.base_url}{url}"
        body = content
        request_headers = dict(headers or {})
        if json_body is not None:
            body = json.dumps(json_body).encode("utf-8")
            request_headers.setdefault("Content-Type", "application/json")
        request = urllib.request.Request(
            target,
            data=body,
            headers=request_headers,
            method=method,
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout_seconds) as response:
                return HttpResponse(
                    status_code=response.status,
                    content=response.read(),
                    headers=dict(response.headers.items()),
                )
        except urllib.error.HTTPError as exc:
            return HttpResponse(
                status_code=exc.code,
                content=exc.read(),
                headers=dict(exc.headers.items()),
            )

    def _binary_request(
        self,
        method: str,
        url: str,
        headers: dict[str, str],
        content: bytes,
    ) -> HttpResponse:
        parsed = urllib.parse.urlparse(url)
        connection_cls = http.client.HTTPSConnection if parsed.scheme == "https" else http.client.HTTPConnection
        path = parsed.path or "/"
        if parsed.query:
            path = f"{path}?{parsed.query}"
        request_headers = {
            "Content-Length": str(len(content)),
            **headers,
        }
        connection = connection_cls(parsed.netloc, timeout=self.timeout_seconds)
        try:
            connection.request(method, path, body=content, headers=request_headers)
            response = connection.getresponse()
            return HttpResponse(
                status_code=response.status,
                content=response.read(),
                headers=dict(response.getheaders()),
            )
        finally:
            connection.close()


class MinerUDocumentParser:
    """Parse local documents into Markdown, using MinerU for rich formats."""

    def __init__(
        self,
        config: MinerUParserConfig | None = None,
        transport: HttpTransport | None = None,
        poll_interval_seconds: float | None = None,
        poll_timeout_seconds: float | None = None,
        batch_size: int | None = None,
    ) -> None:
        self.config = config or MinerUParserConfig.from_env()
        self.poll_interval_seconds = (
            poll_interval_seconds
            if poll_interval_seconds is not None
            else self.config.poll_interval_seconds
        )
        self.poll_timeout_seconds = (
            poll_timeout_seconds
            if poll_timeout_seconds is not None
            else self.config.poll_timeout_seconds
        )
        self.batch_size = batch_size if batch_size is not None else self.config.batch_size
        self.transport = transport or UrlLibTransport(base_url=self.config.base_url)

    def __enter__(self) -> "MinerUDocumentParser":
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        return None

    def parse_documents(
        self,
        source_paths: Sequence[Path],
        output_root: Path,
    ) -> list[ParsedDocument]:
        output_root = Path(output_root)
        output_root.mkdir(parents=True, exist_ok=True)

        results: list[ParsedDocument] = []
        mineru_jobs: dict[str, list[Path]] = {}

        for source_path in source_paths:
            suffix = source_path.suffix.lower()
            if suffix in LOCAL_TEXT_EXTENSIONS:
                results.append(self._parse_local_text(source_path, output_root))
            elif suffix in LOCAL_EXCEL_EXTENSIONS:
                results.append(self._parse_local_excel(source_path, output_root))
            elif suffix in MINERU_EXTENSIONS:
                model_version = "MinerU-HTML" if suffix in HTML_EXTENSIONS else self.config.model_version
                mineru_jobs.setdefault(model_version, []).append(source_path)
            else:
                raise ValueError(f"Unsupported document type: {source_path.suffix}")

        for model_version, paths in mineru_jobs.items():
            for batch in self._chunked(paths, self.batch_size):
                results.extend(self._parse_mineru_batch(batch, output_root, model_version))

        return sorted(results, key=lambda item: item.source_path.as_posix())

    def _parse_local_text(self, source_path: Path, output_root: Path) -> ParsedDocument:
        text = source_path.read_text(encoding="utf-8", errors="ignore")
        return self._write_local_result(source_path, output_root, "local", text)

    def _parse_local_excel(self, source_path: Path, output_root: Path) -> ParsedDocument:
        from openpyxl import load_workbook

        workbook = load_workbook(source_path, read_only=True, data_only=True)
        try:
            sections: list[str] = []
            for sheet_name in workbook.sheetnames:
                sheet = workbook[sheet_name]
                rows = list(sheet.iter_rows(values_only=True))
                if not rows:
                    continue
                headers = [normalize_text(cell) for cell in rows[0]]
                body = rows[1:]
                sections.append(f"# {sheet_name}")
                sections.append(render_markdown_table(headers, body))
            markdown = "\n\n".join(section for section in sections if section.strip())
        finally:
            workbook.close()
        return self._write_local_result(
            source_path,
            output_root,
            "excel",
            markdown or f"# {source_path.stem}\n",
        )

    def _parse_mineru_batch(
        self,
        batch_paths: Sequence[Path],
        output_root: Path,
        model_version: str,
    ) -> list[ParsedDocument]:
        if not self.config.api_token:
            raise RuntimeError("MINERU_API_TOKEN is required for MinerU parsing")

        files_payload = [
            {"name": path.name, "data_id": self._data_id_for(path)}
            for path in batch_paths
        ]
        upload_response = self._request_json(
            "POST",
            "/api/v4/file-urls/batch",
            json_body={
                "files": files_payload,
                "model_version": model_version,
            },
        )
        upload_data = upload_response.get("data", upload_response)
        batch_id = upload_data["batch_id"]
        file_urls = upload_data.get("file_urls", [])
        if len(file_urls) != len(batch_paths):
            raise RuntimeError("MinerU batch response does not match upload count")

        for path, upload_url in zip(batch_paths, file_urls):
            response = self.transport.request("PUT", upload_url, content=path.read_bytes())
            response.raise_for_status()

        result_items = self._poll_batch_results(batch_id)
        result_by_name = {
            item.get("file_name"): item
            for item in result_items
            if item.get("file_name")
        }

        parsed: list[ParsedDocument] = []
        for source_path in batch_paths:
            item = result_by_name.get(source_path.name)
            if item is None:
                raise RuntimeError(f"Missing MinerU result for {source_path.name}")
            parsed.append(self._write_remote_result(source_path, output_root, batch_id, item))
        return parsed

    def _poll_batch_results(self, batch_id: str) -> list[dict[str, Any]]:
        deadline = time.monotonic() + self.poll_timeout_seconds
        while True:
            payload = self._request_json("GET", f"/api/v4/extract-results/batch/{batch_id}")
            data = payload.get("data", payload)
            extract_results = data.get("extract_result", [])
            if isinstance(extract_results, dict):
                extract_results = [extract_results]
            states = [
                normalize_text(item.get("state") or item.get("status"))
                for item in extract_results
            ]
            if extract_results and all(state in DONE_STATES for state in states):
                return extract_results
            if any(state in FAILED_STATES for state in states):
                raise RuntimeError(f"MinerU batch {batch_id} failed: {states}")
            if time.monotonic() >= deadline:
                raise TimeoutError(f"MinerU batch {batch_id} timed out")
            time.sleep(self.poll_interval_seconds)

    def _write_local_result(
        self,
        source_path: Path,
        output_root: Path,
        method: str,
        markdown: str,
    ) -> ParsedDocument:
        output_dir = self._output_dir_for(source_path, output_root)
        output_dir.mkdir(parents=True, exist_ok=True)
        markdown_path = output_dir / "full.md"
        markdown_path.write_text(markdown.rstrip() + "\n", encoding="utf-8")
        manifest = {
            "source_path": source_path.as_posix(),
            "method": method,
            "data_id": self._data_id_for(source_path),
            "source_hash": sha256_file(source_path),
        }
        (output_dir / "result.json").write_text(
            json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        return ParsedDocument(
            source_path=source_path,
            output_dir=output_dir,
            markdown_path=markdown_path,
            archive_path=None,
            method=method,
            batch_id=None,
            data_id=manifest["data_id"],
            source_hash=manifest["source_hash"],
        )

    def _write_remote_result(
        self,
        source_path: Path,
        output_root: Path,
        batch_id: str,
        result_item: dict[str, Any],
    ) -> ParsedDocument:
        output_dir = self._output_dir_for(source_path, output_root)
        output_dir.mkdir(parents=True, exist_ok=True)
        zip_url = result_item.get("full_zip_url") or result_item.get("zip_url")
        markdown_url = result_item.get("markdown_url")
        archive_path = output_dir / "full.zip" if zip_url else None

        markdown_path = output_dir / "full.md"
        if zip_url:
            response = self.transport.request("GET", zip_url)
            response.raise_for_status()
            content = response.content
            if archive_path is None:
                archive_path = output_dir / "full.zip"
            archive_path.write_bytes(content)
            markdown_path.write_text(extract_markdown_from_zip(content), encoding="utf-8")
        elif markdown_url:
            response = self.transport.request("GET", markdown_url)
            response.raise_for_status()
            markdown_path.write_text(response.text, encoding="utf-8")
        else:
            raise RuntimeError("MinerU result did not contain a download URL")

        manifest = {
            "source_path": source_path.as_posix(),
            "method": "mineru",
            "data_id": self._data_id_for(source_path),
            "batch_id": batch_id,
            "source_hash": sha256_file(source_path),
            "result_item": result_item,
        }
        (output_dir / "result.json").write_text(
            json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        return ParsedDocument(
            source_path=source_path,
            output_dir=output_dir,
            markdown_path=markdown_path,
            archive_path=archive_path,
            method="mineru",
            batch_id=batch_id,
            data_id=manifest["data_id"],
            source_hash=manifest["source_hash"],
        )

    def _request_json(self, method: str, path: str, **kwargs: Any) -> dict[str, Any]:
        headers = dict(kwargs.pop("headers", {}) or {})
        headers.update(self._auth_headers())
        response = self.transport.request(method, path, headers=headers, **kwargs)
        response.raise_for_status()
        return response.json()

    def _auth_headers(self) -> dict[str, str]:
        token = self.config.api_token.strip()
        if not token:
            return {}
        return {"Authorization": f"Bearer {token}"}

    def _data_id_for(self, source_path: Path) -> str:
        return stable_id(source_path.as_posix())

    def _output_dir_for(self, source_path: Path, output_root: Path) -> Path:
        return output_root / f"{sanitize_slug(source_path.stem)}_{sha1_short(source_path.as_posix())}"

    @staticmethod
    def _chunked(items: Sequence[Path], size: int) -> Iterable[list[Path]]:
        for i in range(0, len(items), size):
            yield list(items[i : i + size])


def sanitize_slug(value: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9\u4e00-\u9fff]+", "_", value).strip("_")
    return cleaned or "document"


def sha1_short(value: str) -> str:
    return hashlib.sha1(value.encode("utf-8")).hexdigest()[:8]


def stable_id(value: str) -> str:
    return f"doc_{sha1_short(value + '::mineru')}"


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def normalize_text(value: Any) -> str:
    if value is None:
        return ""
    return re.sub(r"\s+", " ", str(value)).strip()


def render_markdown_table(headers: Sequence[str], rows: Sequence[Sequence[Any]]) -> str:
    header_row = [normalize_text(item) for item in headers]
    lines = [
        "| " + " | ".join(header_row) + " |",
        "| " + " | ".join("---" for _ in header_row) + " |",
    ]
    for row in rows:
        lines.append(
            "| "
            + " | ".join(normalize_text(item) for item in list(row)[: len(header_row)])
            + " |"
        )
    return "\n".join(lines)


def extract_markdown_from_zip(content: bytes) -> str:
    with zipfile.ZipFile(io.BytesIO(content)) as zf:
        for candidate in ("full.md", "result.md", "markdown.md"):
            try:
                with zf.open(candidate) as fh:
                    return fh.read().decode("utf-8", errors="ignore")
            except KeyError:
                continue
        names = zf.namelist()
        if names:
            with zf.open(names[0]) as fh:
                return fh.read().decode("utf-8", errors="ignore")
    raise RuntimeError("MinerU zip archive did not contain markdown content")
