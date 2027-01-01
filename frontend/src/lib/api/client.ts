const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "/api/v1";

// 重试配置
const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 1000; // 1秒

export interface AuthAdapter {
  getAccessToken(): string | null;
  refreshAccessToken(): Promise<string | null>;
}

interface ApiRequestOptions {
  retryAuth?: boolean;
  retries?: number; // 自定义重试次数
}

const anonymousAuth: AuthAdapter = {
  getAccessToken: () => null,
  refreshAccessToken: async () => null,
};

let authAdapter = anonymousAuth;
let authGeneration = 0;
let refreshFlight:
  | {
      generation: number;
      promise: Promise<string | null>;
    }
  | null = null;

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function assertBrowserRuntime(): void {
  if (typeof window === "undefined") {
    throw new Error("API client is only available in the browser");
  }
}

export function configureAuth(adapter: AuthAdapter): void {
  assertBrowserRuntime();
  authAdapter = adapter;
  authGeneration += 1;
  refreshFlight = null;
}

function requestUrl(path: string): string {
  return `${API_BASE_URL.replace(/\/$/, "")}/${path.replace(/^\//, "")}`;
}

function buildInit(init: RequestInit, accessToken: string | null): RequestInit {
  const headers = new Headers(init.headers);
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  return { ...init, headers, credentials: 'omit' };
}

async function errorMessage(response: Response): Promise<string> {
  try {
    const payload = (await response.clone().json()) as {
      detail?: string | Array<{ msg?: string; message?: string }> | { message?: string };
      message?: string;
    };
    if (typeof payload.detail === "string") return payload.detail;
    if (Array.isArray(payload.detail)) {
      const firstMsg = payload.detail.find((e) => e?.msg)?.msg;
      if (firstMsg) return firstMsg;
    } else if (payload.detail?.message) {
      return payload.detail.message;
    }
    if (payload.message) return payload.message;
  } catch {
    // Fall back to the HTTP status text for non-JSON responses.
  }
  return response.statusText || `Request failed with status ${response.status}`;
}

/**
 * 延迟函数
 */
function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * 判断是否应该重试（网络错误、5xx错误、408超时）
 */
function shouldRetry(status?: number, error?: Error): boolean {
  if (!status && error) {
    // 网络错误（无状态码）
    return true;
  }
  // 5xx服务器错误或408超时
  return status ? (status >= 500 || status === 408) : false;
}

function refreshOnce(
  adapter: AuthAdapter,
  generation: number,
): Promise<string | null> {
  if (refreshFlight?.generation === generation) {
    return refreshFlight.promise;
  }
  const flight = {
    generation,
    promise: Promise.resolve()
      .then(() => adapter.refreshAccessToken())
      .catch(() => null)
      .finally(() => {
        if (refreshFlight === flight) refreshFlight = null;
      }),
  };
  refreshFlight = flight;
  return flight.promise;
}

export async function apiFetchResponse(
  path: string,
  init: RequestInit = {},
  options: ApiRequestOptions = {},
): Promise<Response> {
  assertBrowserRuntime();
  const requestAdapter = authAdapter;
  const requestGeneration = authGeneration;
  const initialToken = requestAdapter.getAccessToken();
  
  const maxRetries = options.retries ?? MAX_RETRIES;
  let lastError: Error | undefined;
  let lastStatus: number | undefined;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      let response = await fetch(requestUrl(path), buildInit(init, initialToken));

      if (
        options.retryAuth !== false &&
        response.status === 401 &&
        authGeneration === requestGeneration
      ) {
        const currentToken = requestAdapter.getAccessToken();
        const refreshedToken =
          currentToken && currentToken !== initialToken
            ? currentToken
            : await refreshOnce(requestAdapter, requestGeneration);
        if (refreshedToken && authGeneration === requestGeneration) {
          response = await fetch(requestUrl(path), buildInit(init, refreshedToken));
        }
      }

      if (!response.ok) {
        // 4xx 属于客户端错误，立即抛出并保留真实状态码（调用方依赖 status，如 404 触发新建会话）
        if (!shouldRetry(response.status)) {
          throw new ApiError(response.status, await errorMessage(response));
        }
        lastStatus = response.status;
      } else {
        return response;
      }
    } catch (error) {
      // 已是 ApiError（含 4xx 状态码）时直接向上抛，避免被重试逻辑重包装成 status=0
      if (error instanceof ApiError) throw error;
      lastError = error as Error;
      // 网络错误，继续重试
    }

    // 如果还有重试机会，等待后重试（指数退避）
    if (attempt < maxRetries && shouldRetry(lastStatus, lastError)) {
      const delayMs = RETRY_DELAY_MS * Math.pow(2, attempt);
      console.warn(`API请求失败，${delayMs}ms后重试 (${attempt + 1}/${maxRetries}):`, path);
      await sleep(delayMs);
    }
  }

  // 所有重试都失败了
  if (lastError) {
    throw new ApiError(0, `网络请求失败: ${lastError.message}`, lastError);
  }
  throw new ApiError(lastStatus ?? 0, `API请求失败，已重试 ${maxRetries} 次`);
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
  options: ApiRequestOptions = {},
): Promise<T> {
  const response = await apiFetchResponse(path, init, options);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}
