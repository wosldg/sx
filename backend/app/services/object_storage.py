"""S3-compatible object storage helpers for MinIO."""

from __future__ import annotations

import mimetypes
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any


@dataclass(frozen=True)
class StoredObject:
    bucket: str
    object_key: str

    @property
    def uri(self) -> str:
        return f"s3://{self.bucket}/{self.object_key}"


class ObjectStorageService:
    def __init__(
        self,
        client: Any,
        raw_bucket: str,
        parsed_bucket: str,
        cleaned_bucket: str,
    ) -> None:
        self.client = client
        self.raw_bucket = raw_bucket
        self.parsed_bucket = parsed_bucket
        self.cleaned_bucket = cleaned_bucket

    @classmethod
    def from_settings(cls) -> "ObjectStorageService":
        from minio import Minio

        from app.core.config import get_settings

        settings = get_settings()
        client = Minio(
            endpoint=settings.minio_endpoint,
            access_key=settings.minio_access_key,
            secret_key=settings.minio_secret_key,
            secure=settings.minio_secure,
        )
        return cls(
            client=client,
            raw_bucket=settings.minio_bucket_raw,
            parsed_bucket=settings.minio_bucket_parsed,
            cleaned_bucket=settings.minio_bucket_cleaned,
        )

    def ensure_buckets(self) -> None:
        for bucket in (self.raw_bucket, self.parsed_bucket, self.cleaned_bucket):
            if not self.client.bucket_exists(bucket):
                self.client.make_bucket(bucket)

    def put_file(
        self,
        bucket: str,
        object_key: str,
        file_path: Path,
        content_type: str | None = None,
    ) -> StoredObject:
        content_type = content_type or mimetypes.guess_type(file_path.name)[0]
        self.client.fput_object(
            bucket_name=bucket,
            object_name=object_key,
            file_path=str(file_path),
            content_type=content_type,
        )
        return StoredObject(bucket=bucket, object_key=object_key)


def make_source_object_key(source_group: str, source_id: str, relative_path: str) -> str:
    filename = Path(relative_path).name
    return "/".join(
        [
            sanitize_key_part(source_group),
            sanitize_key_part(source_id),
            sanitize_filename(filename),
        ]
    )


def sanitize_key_part(value: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_.=-]+", "-", value).strip("-")
    return cleaned or "unknown"


def sanitize_filename(value: str) -> str:
    return value.replace("\\", "/").split("/")[-1]

