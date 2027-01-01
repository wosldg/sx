"""教师端「学情数据分析」工作台数据表。

四类数据分别落库，页面新增/修改/删除即时写回，换设备或浏览器数据仍在：
- analytics_raw_records        成绩 / 作业 / 出勤原始数据
- analytics_knowledge_stats    知识点掌握度与补讲安排
- analytics_workbench_reports  期次对比与学情报告
- analytics_workbench_settings 教师个人设置
"""

from __future__ import annotations

from typing import Optional

from sqlalchemy import Float, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class _OwnerMixin:
    owner_id: Mapped[Optional[str]] = mapped_column(
        String(36), nullable=True, index=True
    )  # 教师用户 ID（字符串保存，兼容 UUID 与无登录态本地调试）


class AnalyticsRawRecord(_OwnerMixin, UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "analytics_raw_records"

    period: Mapped[str] = mapped_column(String(64), nullable=False, default="", index=True)
    data_type: Mapped[str] = mapped_column(String(20), nullable=False, default="成绩")
    student_name: Mapped[str] = mapped_column(String(100), nullable=False, default="")
    class_name: Mapped[str] = mapped_column(String(100), nullable=False, default="", index=True)
    point_code: Mapped[str] = mapped_column(String(64), nullable=False, default="", index=True)
    knowledge_name: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    theme: Mapped[str] = mapped_column(String(100), nullable=False, default="")
    score_rate: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    attendance_rate: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    note: Mapped[str] = mapped_column(Text, nullable=False, default="")
    source: Mapped[str] = mapped_column(String(20), nullable=False, default="手工")
    recorded_at: Mapped[str] = mapped_column(String(64), nullable=False, default="")


class AnalyticsKnowledgeStat(_OwnerMixin, UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "analytics_knowledge_stats"

    period: Mapped[str] = mapped_column(String(64), nullable=False, default="", index=True)
    class_name: Mapped[str] = mapped_column(String(100), nullable=False, default="", index=True)
    point_code: Mapped[str] = mapped_column(String(64), nullable=False, default="", index=True)
    knowledge_name: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    theme: Mapped[str] = mapped_column(String(100), nullable=False, default="")
    mastery: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    prev_mastery: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    delta: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    weak_level: Mapped[str] = mapped_column(String(20), nullable=False, default="良好")
    remedy_advice: Mapped[str] = mapped_column(Text, nullable=False, default="")
    remedy_status: Mapped[str] = mapped_column(String(20), nullable=False, default="待补讲")
    source: Mapped[str] = mapped_column(String(20), nullable=False, default="生成")
    updated_label: Mapped[str] = mapped_column(String(64), nullable=False, default="")


class AnalyticsWorkbenchReport(_OwnerMixin, UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "analytics_workbench_reports"

    title: Mapped[str] = mapped_column(String(200), nullable=False, default="学情分析报告")
    period: Mapped[str] = mapped_column(String(64), nullable=False, default="", index=True)
    compare_period: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    class_name: Mapped[str] = mapped_column(String(100), nullable=False, default="")
    class_avg: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    prev_avg: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    improvement: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    weak_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    improved_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    tier_summary: Mapped[str] = mapped_column(Text, nullable=False, default="")
    body: Mapped[str] = mapped_column(Text, nullable=False, default="")
    author: Mapped[str] = mapped_column(String(100), nullable=False, default="数学教师")
    generated_at: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    source: Mapped[str] = mapped_column(String(20), nullable=False, default="生成")


class AnalyticsWorkbenchSetting(_OwnerMixin, UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "analytics_workbench_settings"

    config_name: Mapped[str] = mapped_column(String(100), nullable=False, default="个人设置")
    teacher_name: Mapped[str] = mapped_column(String(100), nullable=False, default="数学教师")
    class_name: Mapped[str] = mapped_column(String(100), nullable=False, default="高一(1)班")
    current_period: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    compare_period: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    weak_line: Mapped[float] = mapped_column(Float, nullable=False, default=60)
    watch_line: Mapped[float] = mapped_column(Float, nullable=False, default=75)
    extend_line: Mapped[float] = mapped_column(Float, nullable=False, default=85)
    basic_line: Mapped[float] = mapped_column(Float, nullable=False, default=60)
    attendance_warn_line: Mapped[float] = mapped_column(Float, nullable=False, default=95)
    note: Mapped[str] = mapped_column(Text, nullable=False, default="")
    demo_state: Mapped[str] = mapped_column(String(20), nullable=False, default="演示中")
    updated_label: Mapped[str] = mapped_column(String(64), nullable=False, default="")
