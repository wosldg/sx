"""用户与权限管理服务（账号 CRUD / 禁用启用 / 重置密码 / 角色与班级 / 操作留痕）。"""

from __future__ import annotations

import csv
import io
import json
import re
import secrets
from typing import Any, Optional
from uuid import UUID

from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import BadRequestError, ConflictError, ForbiddenError, NotFoundError
from app.core.security import hash_password
from app.models import ClassMember, SchoolClass, User, UserOperationLog
from app.services import classroom_service


async def _get_user_or_404(session: AsyncSession, user_id: UUID) -> User:
    user = await session.get(User, user_id)
    if user is None:
        raise NotFoundError("user_not_found", "用户不存在")
    return user


def _ensure_teacher_scope(operator: User, target: User) -> None:
    """权限范围：教师只能查看/操作学生账号；管理员不受限（历史兼容）。"""
    if operator.role == "teacher" and target.role != "student":
        raise ForbiddenError("student_scope_only", "教师只能管理学生账号")


async def user_class_info(session: AsyncSession, user_id: UUID) -> tuple[list[UUID], list[str]]:
    rows = (
        await session.execute(
            select(ClassMember.class_id, SchoolClass.name)
            .join(SchoolClass, SchoolClass.id == ClassMember.class_id)
            .where(ClassMember.student_id == user_id)
            .order_by(SchoolClass.name)
        )
    ).all()
    return [row[0] for row in rows], [row[1] for row in rows]


def _to_out(user: User, class_ids: list[UUID], class_names: list[str]) -> dict[str, Any]:
    return {
        "id": user.id,
        "email": user.email,
        "username": user.username,
        "role": user.role,
        "disabled": user.disabled,
        "last_login_at": user.last_login_at,
        "last_active_at": user.last_active_at,
        "created_at": user.created_at,
        "class_ids": class_ids,
        "class_names": class_names,
    }


async def list_users(
    session: AsyncSession,
    *,
    keyword: Optional[str] = None,
    role: Optional[str] = None,
    disabled: Optional[bool] = None,
    class_id: Optional[UUID] = None,
    student_only: bool = False,
    page: int = 1,
    page_size: int = 20,
) -> tuple[int, list[User]]:
    stmt = select(User)
    if keyword:
        like = f"%{keyword.strip()}%"
        stmt = stmt.where(or_(User.username.ilike(like), User.email.ilike(like)))
    if role:
        stmt = stmt.where(User.role == role)
    if disabled is not None:
        stmt = stmt.where(User.disabled == disabled)
    if class_id is not None:
        stmt = stmt.where(
            User.id.in_(select(ClassMember.student_id).where(ClassMember.class_id == class_id))
        )
    # 教师视角：列表与搜索都限定学生账号
    if student_only:
        stmt = stmt.where(User.role == "student")

    total = int(await session.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    stmt = stmt.order_by(User.created_at.desc()).offset((page - 1) * page_size).limit(page_size)
    rows = list((await session.scalars(stmt)).all())
    return total, rows


async def get_user_out(
    session: AsyncSession, user_id: UUID, operator: Optional[User] = None
) -> dict[str, Any]:
    user = await _get_user_or_404(session, user_id)
    if operator is not None:
        _ensure_teacher_scope(operator, user)
    class_ids, class_names = await user_class_info(session, user_id)
    return _to_out(user, class_ids, class_names)


async def _sync_class_members(
    session: AsyncSession, user_id: UUID, class_ids: list[UUID]
) -> None:
    """把用户的班级归属同步为 class_ids（班级数据隔离的归属来源）。"""
    valid_ids = set()
    for cid in dict.fromkeys(class_ids):
        if await session.get(SchoolClass, cid) is None:
            raise NotFoundError("class_not_found", f"班级不存在: {cid}")
        valid_ids.add(cid)

    existing = list(
        (
            await session.scalars(
                select(ClassMember).where(ClassMember.student_id == user_id)
            )
        ).all()
    )
    existing_ids = {row.class_id for row in existing}
    for row in existing:
        if row.class_id not in valid_ids:
            await session.delete(row)
    for cid in sorted(valid_ids - existing_ids):
        session.add(ClassMember(class_id=cid, student_id=user_id))


async def record_operation(
    session: AsyncSession,
    *,
    operator: User,
    target_user_id: UUID,
    action: str,
    detail: Optional[dict] = None,
) -> None:
    session.add(
        UserOperationLog(
            operator_id=operator.id,
            target_user_id=target_user_id,
            action=action,
            detail=detail or {},
        )
    )


async def create_user(
    session: AsyncSession, data: dict[str, Any], operator: User
) -> dict[str, Any]:
    email = str(data["email"]).strip().lower()
    existing = await session.scalar(select(User).where(User.email == email))
    if existing is not None:
        raise ConflictError("email_exists", "该邮箱已被注册")

    role = data.get("role", "student")
    # 教师创建账号时角色固定为学生
    if operator.role == "teacher":
        role = "student"

    password = str(data["password"]) if data.get("password") else generate_temporary_password()
    user = User(
        email=email,
        username=str(data["username"]).strip(),
        password_hash=hash_password(password),
        role=role,
    )
    session.add(user)
    await session.flush()

    class_ids: list[UUID] = list(data.get("class_ids") or [])
    if class_ids:
        await _sync_class_members(session, user.id, class_ids)

    await record_operation(
        session,
        operator=operator,
        target_user_id=user.id,
        action="create",
        detail={"role": user.role, "class_ids": [str(c) for c in class_ids]},
    )
    await session.commit()
    await session.refresh(user)
    _, names = await user_class_info(session, user.id)
    return {**_to_out(user, class_ids, names), "initial_password": password}


async def update_user(
    session: AsyncSession, user_id: UUID, data: dict[str, Any], operator: User
) -> dict[str, Any]:
    user = await _get_user_or_404(session, user_id)
    _ensure_teacher_scope(operator, user)
    # 变更明细统一记录为「字段: 变更前 -> 变更后」，一次请求只写一条日志
    changes: dict[str, str] = {}

    if data.get("username"):
        new_username = str(data["username"]).strip()
        if new_username != user.username:
            changes["username"] = f"{user.username} -> {new_username}"
            user.username = new_username
    if data.get("role") and data["role"] != user.role:
        if operator.role == "teacher" and data["role"] != "student":
            raise ForbiddenError("student_scope_only", "教师只能管理学生账号")
        if user_id == operator.id and data["role"] != "admin":
            raise ConflictError("self_role_change", "不能修改自己的管理员角色")
        changes["role"] = f"{user.role} -> {data['role']}"
        user.role = data["role"]
    if data.get("class_ids") is not None:
        new_class_ids = list(dict.fromkeys(data["class_ids"]))
        _, old_names = await user_class_info(session, user_id)
        await _sync_class_members(session, user_id, new_class_ids)
        _, new_names = await user_class_info(session, user_id)
        old_label = "、".join(old_names) or "无"
        new_label = "、".join(new_names) or "无"
        if old_label != new_label:
            changes["class"] = f"{old_label} -> {new_label}"

    if changes:
        await record_operation(
            session, operator=operator, target_user_id=user_id, action="update", detail=changes
        )
        await session.commit()
        await session.refresh(user)
    class_ids, class_names = await user_class_info(session, user_id)
    return _to_out(user, class_ids, class_names)


async def set_disabled(
    session: AsyncSession, user_id: UUID, disabled: bool, operator: User
) -> dict[str, Any]:
    user = await _get_user_or_404(session, user_id)
    _ensure_teacher_scope(operator, user)
    if user_id == operator.id and disabled:
        raise ConflictError("self_disable", "不能禁用自己的账号")
    if user.disabled == disabled:
        class_ids, class_names = await user_class_info(session, user_id)
        return _to_out(user, class_ids, class_names)

    user.disabled = disabled
    # 吊销该用户所有 refresh token（access token 最多 15 分钟自然过期）
    user.refresh_token_version += 1
    await record_operation(
        session,
        operator=operator,
        target_user_id=user_id,
        action="disable" if disabled else "enable",
        detail={"disabled": disabled},
    )
    await session.commit()
    await session.refresh(user)
    class_ids, class_names = await user_class_info(session, user_id)
    return _to_out(user, class_ids, class_names)


_PASSWORD_ALPHABET = (
    "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789"
)
_PASSWORD_SPECIALS = "@#!%"


def generate_temporary_password(length: int = 12) -> str:
    """生成便于口头传达且不易混淆的临时密码（含大小写、数字与符号）。"""
    rng = secrets.SystemRandom()
    chars = [
        rng.choice("abcdefghjkmnpqrstuvwxyz"),
        rng.choice("ABCDEFGHJKMNPQRSTUVWXYZ"),
        rng.choice("23456789"),
        rng.choice(_PASSWORD_SPECIALS),
    ]
    chars += [rng.choice(_PASSWORD_ALPHABET + _PASSWORD_SPECIALS) for _ in range(max(0, length - 4))]
    rng.shuffle(chars)
    return "".join(chars)


async def reset_password(
    session: AsyncSession,
    user_id: UUID,
    new_password: Optional[str],
    operator: User,
) -> str:
    """重置密码；未指定 new_password 时自动生成临时密码并返回。"""
    user = await _get_user_or_404(session, user_id)
    _ensure_teacher_scope(operator, user)
    generated = new_password is None
    password = generate_temporary_password() if generated else str(new_password)
    user.password_hash = hash_password(password)
    user.refresh_token_version += 1
    await record_operation(
        session,
        operator=operator,
        target_user_id=user_id,
        action="reset_password",
        detail={"generated": generated},
    )
    await session.commit()
    return password


async def batch_set_disabled(
    session: AsyncSession,
    user_ids: list[UUID],
    disabled: bool,
    operator: User,
) -> dict[str, int]:
    """批量启用 / 禁用学生账号；教师视角仅作用于学生，跳过非学生与自身。"""
    unique_ids = list(dict.fromkeys(user_ids))
    rows = list((await session.scalars(select(User).where(User.id.in_(unique_ids)))).all())
    by_id = {row.id: row for row in rows}
    affected = 0
    for uid in unique_ids:
        user = by_id.get(uid)
        if user is None or (operator.role == "teacher" and user.role != "student"):
            continue
        if disabled and uid == operator.id:
            continue
        if user.disabled == disabled:
            continue
        user.disabled = disabled
        user.refresh_token_version += 1
        await record_operation(
            session,
            operator=operator,
            target_user_id=uid,
            action="disable" if disabled else "enable",
            detail={"disabled": disabled, "batch": True},
        )
        affected += 1
    if affected:
        await session.commit()
    return {"affected": affected, "skipped": len(unique_ids) - affected}


async def get_user_stats(session: AsyncSession, operator: User) -> dict[str, int]:
    """返回学生总数、正常、已禁用与教师可见班级数。"""
    total = int(
        await session.scalar(select(func.count()).select_from(User).where(User.role == "student"))
        or 0
    )
    disabled_count = int(
        await session.scalar(
            select(func.count()).select_from(User).where(User.role == "student", User.disabled.is_(True))
        )
        or 0
    )
    classes = await classroom_service.list_classes(session, operator)
    return {
        "total_students": total,
        "active_students": total - disabled_count,
        "disabled_students": disabled_count,
        "class_count": len(classes),
    }


async def list_class_options(session: AsyncSession, operator: User) -> list[dict[str, Any]]:
    classes = await classroom_service.list_classes(session, operator)
    return [{"id": c.id, "name": c.name} for c in classes]


async def export_student_import_template(session: AsyncSession, operator: User) -> str:
    """生成学生批量导入 CSV 模板（UTF-8 BOM 由路由层添加）。"""
    classes = await list_class_options(session, operator)
    sample_class = classes[0]["name"] if classes else ""
    output = io.StringIO()
    writer = csv.writer(output, lineterminator="\r\n")
    writer.writerow(["邮箱", "姓名", "初始密码", "班级"])
    writer.writerow(["student_example@sxtest.com", "示例学生", "Stu@123456", sample_class])
    return output.getvalue()


_EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_CLASS_SPLIT_PATTERN = re.compile(r"[、,，;；|]+")
_HEADER_ALIASES = {
    "邮箱": "email",
    "email": "email",
    "e-mail": "email",
    "姓名": "username",
    "用户名": "username",
    "username": "username",
    "name": "username",
    "初始密码": "password",
    "密码": "password",
    "password": "password",
    "班级": "class",
    "班级名称": "class",
    "班级id": "class",
    "class": "class",
    "class_id": "class",
    "classes": "class",
}
_MAX_IMPORT_ROWS = 500


def _decode_csv_bytes(raw: bytes) -> str:
    for encoding in ("utf-8-sig", "gb18030", "gbk"):
        try:
            return raw.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise BadRequestError("invalid_csv_encoding", "CSV 编码无法识别，请使用 UTF-8 或 GBK 保存")


async def import_students_from_csv(
    session: AsyncSession, operator: User, raw: bytes
) -> dict[str, Any]:
    """解析 CSV 并逐行创建学生账号、分配班级；逐行回报成功与失败原因。"""
    text = _decode_csv_bytes(raw)
    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise BadRequestError("empty_csv", "CSV 文件为空或缺少表头")

    header_map: dict[str, str] = {}
    for col in reader.fieldnames:
        key = (col or "").strip().lstrip("\ufeff").lower()
        canonical = _HEADER_ALIASES.get(key)
        if canonical and canonical not in header_map:
            header_map[canonical] = col
    if "email" not in header_map or "username" not in header_map:
        raise BadRequestError(
            "invalid_csv_header", "CSV 需包含「邮箱」「姓名」列，建议先下载模板"
        )

    classes = await list_class_options(session, operator)
    class_by_name = {c["name"]: c["id"] for c in classes}
    class_by_id = {str(c["id"]).lower(): c["id"] for c in classes}

    rows = list(reader)
    if len(rows) > _MAX_IMPORT_ROWS:
        raise BadRequestError("too_many_rows", f"单次最多导入 {_MAX_IMPORT_ROWS} 行")

    existing_emails = set(
        (
            await session.scalars(
                select(User.email).where(
                    User.email.in_([(r.get(header_map["email"]) or "").strip().lower() for r in rows])
                )
            )
        ).all()
    )
    seen_emails: set[str] = set()
    items: list[dict[str, Any]] = []
    errors: list[dict[str, Any]] = []

    for index, row in enumerate(rows, start=2):
        email = (row.get(header_map["email"]) or "").strip().lower()
        username = (row.get(header_map["username"]) or "").strip()
        raw_password = (row.get(header_map.get("password", "")) or "").strip() if "password" in header_map else ""
        raw_class = (row.get(header_map["class"]) or "").strip() if "class" in header_map else ""

        if not email and not username and not raw_password and not raw_class:
            continue
        if not email or not _EMAIL_PATTERN.match(email):
            errors.append({"row": index, "email": email, "reason": "邮箱格式不正确"})
            continue
        if len(username) < 2 or len(username) > 80:
            errors.append({"row": index, "email": email, "reason": "姓名需为 2~80 个字符"})
            continue
        if raw_password and len(raw_password) < 8:
            errors.append({"row": index, "email": email, "reason": "初始密码至少 8 位"})
            continue
        if email in existing_emails or email in seen_emails:
            errors.append({"row": index, "email": email, "reason": "邮箱已存在或在本文件中重复"})
            continue

        class_ids: list[UUID] = []
        class_names: list[str] = []
        class_error = ""
        for token in _CLASS_SPLIT_PATTERN.split(raw_class):
            name = token.strip()
            if not name:
                continue
            cid = class_by_id.get(name.lower())
            if cid is None:
                cid = class_by_name.get(name)
            if cid is None:
                class_error = f"班级「{name}」不存在或无权访问"
                break
            if cid not in class_ids:
                class_ids.append(cid)
                class_names.append(next(c["name"] for c in classes if c["id"] == cid))
        if class_error:
            errors.append({"row": index, "email": email, "reason": class_error})
            continue

        password = raw_password or generate_temporary_password()
        user = User(
            email=email,
            username=username,
            password_hash=hash_password(password),
            role="student",
        )
        try:
            session.add(user)
            await session.flush()
            if class_ids:
                await _sync_class_members(session, user.id, class_ids)
            await record_operation(
                session,
                operator=operator,
                target_user_id=user.id,
                action="create",
                detail={
                    "role": "student",
                    "class_ids": [str(c) for c in class_ids],
                    "source": "csv_import",
                },
            )
            await session.commit()
        except IntegrityError:
            await session.rollback()
            errors.append({"row": index, "email": email, "reason": "邮箱已存在，创建失败"})
            continue

        seen_emails.add(email)
        existing_emails.add(email)
        items.append(
            {
                "email": email,
                "username": username,
                "temporary_password": password,
                "class_names": class_names,
            }
        )

    return {
        "created": len(items),
        "failed": len(errors),
        "items": items,
        "errors": errors,
    }


def _student_target_subquery():
    return select(User.id).where(User.role == "student")


async def list_operation_logs(
    session: AsyncSession,
    *,
    target_user_id: Optional[UUID] = None,
    limit: int = 50,
    student_only: bool = False,
) -> tuple[int, list[dict[str, Any]]]:
    stmt = select(UserOperationLog)
    if target_user_id is not None:
        stmt = stmt.where(UserOperationLog.target_user_id == target_user_id)
    # 教师视角：仅展示目标为学生的操作记录
    if student_only:
        stmt = stmt.where(UserOperationLog.target_user_id.in_(_student_target_subquery()))
    total = int(
        await session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    )
    # created_at 秒级精度可能并列，用 id 兜底保证顺序确定
    stmt = stmt.order_by(UserOperationLog.created_at.desc(), UserOperationLog.id.desc()).limit(limit)
    rows = list((await session.scalars(stmt)).all())

    operator_ids = {row.operator_id for row in rows if row.operator_id is not None}
    operators: dict[UUID, str] = {}
    if operator_ids:
        op_rows = (
            await session.execute(select(User.id, User.username).where(User.id.in_(operator_ids)))
        ).all()
        operators = {row[0]: row[1] for row in op_rows}

    items = [
        {
            "id": row.id,
            "operator_id": row.operator_id,
            "operator_username": operators.get(row.operator_id) if row.operator_id else None,
            "target_user_id": row.target_user_id,
            "action": row.action,
            "detail": row.detail or {},
            "created_at": row.created_at,
        }
        for row in rows
    ]
    return total, items


# CSV 公式注入风险前缀（Excel/WPS 会把以这些字符开头的单元格当作公式执行）
_CSV_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def _csv_escape(value: str) -> str:
    """CSV 字段转义：整体加双引号、内部引号翻倍；对公式注入前缀加单引号防御。"""
    text = str(value)
    if text[:1] in _CSV_FORMULA_PREFIXES:
        text = "'" + text
    return '"' + text.replace('"', '""') + '"'


async def export_operation_logs(
    session: AsyncSession,
    *,
    target_user_id: Optional[UUID] = None,
    student_only: bool = False,
) -> str:
    """服务端全量导出操作日志为 CSV 文本（不含 BOM，由路由层添加）。

    导出全部匹配记录（不受分页/limit 限制），按时间倒序。
    """
    stmt = select(UserOperationLog)
    if target_user_id is not None:
        stmt = stmt.where(UserOperationLog.target_user_id == target_user_id)
    # 教师视角：仅导出目标为学生的操作记录
    if student_only:
        stmt = stmt.where(UserOperationLog.target_user_id.in_(_student_target_subquery()))
    # created_at 秒级精度可能并列，用 id 兜底保证顺序确定
    stmt = stmt.order_by(UserOperationLog.created_at.desc(), UserOperationLog.id.desc())
    rows = list((await session.scalars(stmt)).all())

    operator_ids = {row.operator_id for row in rows if row.operator_id is not None}
    operators: dict[UUID, str] = {}
    if operator_ids:
        op_rows = (
            await session.execute(select(User.id, User.username).where(User.id.in_(operator_ids)))
        ).all()
        operators = {row[0]: row[1] for row in op_rows}

    lines = [",".join(_csv_escape(h) for h in ("时间", "操作人", "目标用户ID", "操作", "详情"))]
    for row in rows:
        detail = json.dumps(row.detail or {}, ensure_ascii=False, sort_keys=True)
        lines.append(
            ",".join(
                _csv_escape(v)
                for v in (
                    row.created_at.strftime("%Y-%m-%d %H:%M:%S") if row.created_at else "",
                    operators.get(row.operator_id, "-") if row.operator_id else "-",
                    str(row.target_user_id),
                    row.action,
                    detail,
                )
            )
        )
    return "\r\n".join(lines)