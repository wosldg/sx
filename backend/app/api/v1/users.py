"""用户与权限管理 API（教师与管理员可访问，教师仅可管理学生账号）。

覆盖：学生账号管理（列表/创建/编辑）、权限校验（TeacherUser 依赖，
teacher 或 admin 通过；管理员为历史兼容保留）、禁用启用与重置密码
（吊销 refresh token）、班级归属维护（班级数据隔离）、管理操作留痕查询。
"""

from __future__ import annotations

from typing import Optional
from urllib.parse import quote
from uuid import UUID

from fastapi import APIRouter, File, Query, UploadFile
from fastapi.responses import Response

from app.api.admin_deps import TeacherUser
from app.api.dependencies import SessionDependency
from app.core.errors import ConflictError
from app.schemas.user_admin import (
    ClassOptionOut,
    UserAdminListResponse,
    UserAdminOut,
    UserBatchStatusOut,
    UserBatchStatusRequest,
    UserCreateRequest,
    UserImportOut,
    UserOperationLogListResponse,
    UserOperationLogOut,
    UserResetPasswordRequest,
    UserStatsOut,
    UserUpdateRequest,
)
from app.services import classroom_service, user_admin_service

router = APIRouter(prefix="/teacher/users", tags=["teacher-users"])


def _student_only(operator) -> bool:
    """教师视角收紧为仅学生账号；管理员不受限（历史兼容）。"""
    return operator.role == "teacher"


@router.get("/stats", response_model=UserStatsOut)
async def get_stats(
    session: SessionDependency,
    operator: TeacherUser,
) -> UserStatsOut:
    """学生统计卡数据（总数 / 正常 / 已禁用 / 班级数）。"""
    return UserStatsOut(**await user_admin_service.get_user_stats(session, operator))


@router.get("/classes", response_model=list[ClassOptionOut])
async def list_class_options(
    session: SessionDependency,
    operator: TeacherUser,
) -> list[ClassOptionOut]:
    """教师可选的班级列表（用于筛选与批量导入分配班级）。"""
    rows = await user_admin_service.list_class_options(session, operator)
    return [ClassOptionOut(**row) for row in rows]


@router.get("/import/template")
async def download_import_template(
    session: SessionDependency,
    operator: TeacherUser,
) -> Response:
    """下载学生批量导入 CSV 模板（UTF-8 BOM）。"""
    csv_text = await user_admin_service.export_student_import_template(session, operator)
    filename = "学生批量导入模板.csv"
    return Response(
        content="\ufeff" + csv_text,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}"},
    )


@router.post("/import", response_model=UserImportOut)
async def import_students(
    session: SessionDependency,
    operator: TeacherUser,
    file: UploadFile = File(...),
) -> UserImportOut:
    """上传 CSV 批量创建学生账号并分配班级（逐行校验，返回成功与失败明细）。"""
    raw = await file.read()
    if len(raw) > 1024 * 1024:
        raise ConflictError("file_too_large", "CSV 文件不能超过 1 MB")
    if not raw.strip():
        raise ConflictError("empty_file", "上传文件为空")
    return UserImportOut(**await user_admin_service.import_students_from_csv(session, operator, raw))


@router.post("/batch-status", response_model=UserBatchStatusOut)
async def batch_set_status(
    payload: UserBatchStatusRequest,
    session: SessionDependency,
    operator: TeacherUser,
) -> UserBatchStatusOut:
    """批量启用或禁用学生账号（教师视角仅作用于学生）。"""
    result = await user_admin_service.batch_set_disabled(
        session, payload.user_ids, payload.disabled, operator
    )
    return UserBatchStatusOut(**result)


@router.get("", response_model=UserAdminListResponse)
async def list_users(
    session: SessionDependency,
    operator: TeacherUser,
    keyword: Optional[str] = Query(default=None, max_length=100),
    role: Optional[str] = Query(default=None),
    disabled: Optional[bool] = Query(default=None),
    class_id: Optional[UUID] = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
) -> UserAdminListResponse:
    only_students = _student_only(operator)
    if class_id is not None:
        await classroom_service.ensure_class_access(session, class_id, operator)
    total, rows = await user_admin_service.list_users(
        session,
        keyword=keyword,
        role=None if only_students else role,
        disabled=disabled,
        class_id=class_id,
        student_only=only_students,
        page=page,
        page_size=page_size,
    )
    items = []
    for user in rows:
        class_ids, class_names = await user_admin_service.user_class_info(session, user.id)
        items.append(
            user_admin_service._to_out(user, class_ids, class_names)
        )
    return UserAdminListResponse(total=total, page=page, page_size=page_size, items=items)


@router.post("", response_model=UserAdminOut, status_code=201)
async def create_user(
    payload: UserCreateRequest,
    session: SessionDependency,
    operator: TeacherUser,
) -> UserAdminOut:
    data = await user_admin_service.create_user(session, payload.model_dump(), operator)
    return UserAdminOut(**data)


@router.get("/operation-logs", response_model=UserOperationLogListResponse)
async def list_operation_logs(
    session: SessionDependency,
    operator: TeacherUser,
    target_user_id: Optional[UUID] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
) -> UserOperationLogListResponse:
    total, items = await user_admin_service.list_operation_logs(
        session,
        target_user_id=target_user_id,
        limit=limit,
        student_only=_student_only(operator),
    )
    return UserOperationLogListResponse(
        total=total, items=[UserOperationLogOut(**item) for item in items]
    )


@router.get("/operation-logs/export")
async def export_operation_logs(
    session: SessionDependency,
    operator: TeacherUser,
    target_user_id: Optional[UUID] = Query(default=None),
) -> Response:
    """服务端全量导出操作日志（CSV，UTF-8 BOM，字段转义，防公式注入）。

    注意：路由必须声明在 /{user_id} 之前，避免被动态段吞掉。
    """
    csv_text = await user_admin_service.export_operation_logs(
        session,
        target_user_id=target_user_id,
        student_only=_student_only(operator),
    )
    filename = "用户管理操作日志.csv"
    return Response(
        content="\ufeff" + csv_text,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}"},
    )


@router.get("/{user_id}", response_model=UserAdminOut)
async def get_user(
    user_id: UUID,
    session: SessionDependency,
    operator: TeacherUser,
) -> UserAdminOut:
    data = await user_admin_service.get_user_out(session, user_id, operator)
    return UserAdminOut(**data)


@router.patch("/{user_id}", response_model=UserAdminOut)
async def update_user(
    user_id: UUID,
    payload: UserUpdateRequest,
    session: SessionDependency,
    operator: TeacherUser,
) -> UserAdminOut:
    data = await user_admin_service.update_user(session, user_id, payload.model_dump(), operator)
    return UserAdminOut(**data)


@router.post("/{user_id}/disable", response_model=UserAdminOut)
async def disable_user(
    user_id: UUID,
    session: SessionDependency,
    operator: TeacherUser,
) -> UserAdminOut:
    data = await user_admin_service.set_disabled(session, user_id, True, operator)
    return UserAdminOut(**data)


@router.post("/{user_id}/enable", response_model=UserAdminOut)
async def enable_user(
    user_id: UUID,
    session: SessionDependency,
    operator: TeacherUser,
) -> UserAdminOut:
    data = await user_admin_service.set_disabled(session, user_id, False, operator)
    return UserAdminOut(**data)


@router.post("/{user_id}/reset-password")
async def reset_password(
    user_id: UUID,
    payload: UserResetPasswordRequest,
    session: SessionDependency,
    operator: TeacherUser,
) -> dict[str, str]:
    password = await user_admin_service.reset_password(
        session, user_id, payload.new_password, operator
    )
    return {
        "message": "密码已重置，该用户的所有登录态已吊销",
        "temporary_password": password,
    }


@router.get("/{user_id}/operation-logs", response_model=UserOperationLogListResponse)
async def list_user_operation_logs(
    user_id: UUID,
    session: SessionDependency,
    operator: TeacherUser,
    limit: int = Query(default=50, ge=1, le=200),
) -> UserOperationLogListResponse:
    if _student_only(operator):
        # 教师仅可查看学生账号的操作日志，目标非学生直接 403
        await user_admin_service.get_user_out(session, user_id, operator)
    total, items = await user_admin_service.list_operation_logs(
        session,
        target_user_id=user_id,
        limit=limit,
        student_only=_student_only(operator),
    )
    return UserOperationLogListResponse(
        total=total, items=[UserOperationLogOut(**item) for item in items]
    )