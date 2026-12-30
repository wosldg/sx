"""
分层缓存服务 - 核心高频知识点永久缓存 + 普通问题 TTL 缓存
轻量内存实现，不引入 Redis 依赖
"""
import time
from typing import Any, Optional, Dict
from dataclasses import dataclass, field


# 核心高频知识点（永久缓存）- 高中数学主题
PERMANENT_CACHE_KEYS = {
    "函数", "导数", "数列", "三角函数", "向量", "不等式",
    "立体几何", "解析几何", "圆锥曲线", "概率", "统计",
    "排列组合", "二项式定理", "复数", "集合", "常用逻辑用语",
}

DEFAULT_TTL = 3600  # 1 小时


@dataclass
class CacheEntry:
    """缓存条目"""
    value: Any
    created_at: float
    ttl: float  # 0 表示永久


class TieredCacheService:
    """分层缓存服务"""

    def __init__(self, max_size: int = 1000):
        self._store: Dict[str, CacheEntry] = {}
        self._max_size = max_size

    def get(self, key: str) -> Optional[Any]:
        """获取缓存"""
        entry = self._store.get(key)
        if entry is None:
            return None

        # 检查 TTL 是否过期
        if entry.ttl > 0 and (time.time() - entry.created_at) > entry.ttl:
            del self._store[key]
            return None

        return entry.value

    def set(self, key: str, value: Any, ttl: float = DEFAULT_TTL) -> None:
        """设置缓存"""
        # 超过最大容量时清理过期条目
        if len(self._store) >= self._max_size:
            self._evict_expired()

        # 判断是否为永久缓存键
        is_permanent = key in PERMANENT_CACHE_KEYS or any(
            k in key for k in PERMANENT_CACHE_KEYS
        )

        effective_ttl = 0 if is_permanent else ttl

        self._store[key] = CacheEntry(
            value=value,
            created_at=time.time(),
            ttl=effective_ttl,
        )

    def invalidate(self, key: str) -> None:
        """使缓存失效"""
        self._store.pop(key, None)

    def clear(self) -> None:
        """清空缓存"""
        self._store.clear()

    def stats(self) -> Dict[str, Any]:
        """缓存统计"""
        total = len(self._store)
        permanent = sum(1 for e in self._store.values() if e.ttl == 0)
        return {
            "total_entries": total,
            "permanent_entries": permanent,
            "temporary_entries": total - permanent,
            "max_size": self._max_size,
        }

    def _evict_expired(self) -> None:
        """清理过期条目"""
        now = time.time()
        expired_keys = [
            k for k, e in self._store.items()
            if e.ttl > 0 and (now - e.created_at) > e.ttl
        ]
        for k in expired_keys:
            del self._store[k]


# 全局单例
cache_service = TieredCacheService()
