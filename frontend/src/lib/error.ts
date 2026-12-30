export function getErrorDetail(error: unknown, fallback: string): string {
  if (error && typeof error === "object") {
    const candidate = error as {
      response?: { data?: { detail?: unknown } };
      message?: unknown;
    };
    const detail = candidate.response?.data?.detail;
    if (typeof detail === "string" && detail) return detail;
    if (typeof candidate.message === "string" && candidate.message) {
      return candidate.message;
    }
  }
  return fallback;
}
