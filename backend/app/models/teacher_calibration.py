"""教师绩效校准模块：初评分数、调整记录、会议清单、个人设置。"""

from __future__ import annotations

from typing import Optional
from uuid import UUID

from sqlalchemy import Integer, String, Text, UniqueConstraint

from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class TeacherCalibrationScore(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "teacher_calibration_scores"
    __table_args__ = (UniqueConstraint("owner_id", "name", "department", name="uq_tc_score_owner_name_dept"),)

    owner_id: Mapped[UUID] = mapped_column(index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    department: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    position: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    raw_score: Mapped[int] = mapped_column(Integer, nullable=False)
    raw_grade: Mapped[str] = mapped_column(String(4), nullable=False)
    final_score: Mapped[int] = mapped_column(Integer, nullable=False)
    final_grade: Mapped[str] = mapped_column(String(4), nullable=False)
    comment: Mapped[Optional[str]] = mapped_column(Text(), nullable=True)
    source: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    period: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)

    def to_dict(self) -> dict:
        return {
            "姓名": self.name,
            "部门": self.department,
            "岗位": self.position or "",
            "初评分数": self.raw_score,
            "初评等级": self.raw_grade,
            "校准后分数": self.final_score,
            "校准后等级": self.final_grade,
            "初评评语": self.comment or "",
            "数据来源": self.source or "",
            "评定期次": self.period or "",
        }


class TeacherCalibrationAdjustment(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "teacher_calibration_adjustments"

    owner_id: Mapped[UUID] = mapped_column(index=True, nullable=False)
    teacher_name: Mapped[str] = mapped_column(String(80), nullable=False)
    department: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    from_grade: Mapped[str] = mapped_column(String(4), nullable=False)
    to_grade: Mapped[str] = mapped_column(String(4), nullable=False)
    from_score: Mapped[int] = mapped_column(Integer, nullable=False)
    to_score: Mapped[int] = mapped_column(Integer, nullable=False)
    reason: Mapped[str] = mapped_column(Text(), nullable=False)
    operator: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    adjusted_at: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    source: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)

    def to_dict(self) -> dict:
        return {
            "教师姓名": self.teacher_name,
            "部门": self.department,
            "调整前等级": self.from_grade,
            "调整后等级": self.to_grade,
            "调整前分数": self.from_score,
            "调整后分数": self.to_score,
            "调整理由": self.reason,
            "操作人": self.operator or "",
            "调整时间": self.adjusted_at or "",
            "数据来源": self.source or "",
        }


class TeacherCalibrationMeeting(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "teacher_calibration_meeting"

    owner_id: Mapped[UUID] = mapped_column(index=True, nullable=False)
    subject: Mapped[str] = mapped_column(String(160), nullable=False)
    department: Mapped[Optional[str]] = mapped_column(String(80), nullable=True, index=True)
    topic_type: Mapped[str] = mapped_column(String(40), nullable=False)
    evidence: Mapped[Optional[str]] = mapped_column(Text(), nullable=True)
    action: Mapped[Optional[str]] = mapped_column(Text(), nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="待讨论")
    conclusion: Mapped[Optional[str]] = mapped_column(Text(), nullable=True)
    teacher_name: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    created_label: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    source: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)

    def to_dict(self) -> dict:
        return {
            "议题对象": self.subject,
            "部门": self.department or "",
            "议题类型": self.topic_type,
            "数据依据": self.evidence or "",
            "建议动作": self.action or "",
            "讨论状态": self.status,
            "会议结论": self.conclusion or "",
            "关联教师": self.teacher_name or "",
            "创建时间": self.created_label or "",
            "数据来源": self.source or "",
        }


class TeacherCalibrationSetting(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "teacher_calibration_settings"
    __table_args__ = (UniqueConstraint("owner_id", name="uq_tc_setting_owner"),)

    owner_id: Mapped[UUID] = mapped_column(index=True, nullable=False, unique=True)
    config_name: Mapped[str] = mapped_column(String(60), nullable=False, default="个人设置")
    period: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    meeting_date: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    signature: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    ratio_s: Mapped[int] = mapped_column(Integer, nullable=False, default=10)
    ratio_a: Mapped[int] = mapped_column(Integer, nullable=False, default=30)
    ratio_b: Mapped[int] = mapped_column(Integer, nullable=False, default=50)
    ratio_c: Mapped[int] = mapped_column(Integer, nullable=False, default=10)
    anomaly_threshold: Mapped[int] = mapped_column(Integer, nullable=False, default=8)
    cluster_threshold: Mapped[int] = mapped_column(Integer, nullable=False, default=60)
    demo_state: Mapped[str] = mapped_column(String(20), nullable=False, default="演示中")
    note: Mapped[Optional[str]] = mapped_column(Text(), nullable=True)
    updated_label: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)

    def to_dict(self) -> dict:
        return {
            "配置名称": self.config_name,
            "评定期次": self.period or "",
            "校准会日期": self.meeting_date or "",
            "署名": self.signature or "",
            "指导比例S": self.ratio_s,
            "指导比例A": self.ratio_a,
            "指导比例B": self.ratio_b,
            "指导比例C": self.ratio_c,
            "异常阈值": self.anomaly_threshold,
            "扎堆阈值": self.cluster_threshold,
            "演示状态": self.demo_state,
            "个人备注": self.note or "",
            "更新时间": self.updated_label or "",
        }
