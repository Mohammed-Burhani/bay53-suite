// ==================== API Client ====================
// Centralized HTTP client for all .NET API calls

import { auth } from "@/lib/auth";
import { captureResponse, responseMessage, type ActivityTrace } from "@/lib/activity-log/recorder";

export const ERP_API_BASE_URL = (process.env.NEXT_PUBLIC_API_BASE_URL || "https://bay53service.bay53.com/api").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public data?: unknown
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export type ApiRequestOptions = RequestInit & {
  trace?: ActivityTrace;
  /** HTTP errors the caller handles without a console error. */
  skipErrorLogForStatuses?: readonly number[];
};

async function request<T>(
  endpoint: string,
  { trace, skipErrorLogForStatuses, ...options }: ApiRequestOptions = {}
): Promise<T> {
  const url = `${ERP_API_BASE_URL}${endpoint}`;
  const method = options.method ?? "GET";
  const startedAt = Date.now();
  const recordCall = (status: number | null, ok: boolean, body: unknown, message?: string) =>
    trace?.record({
      method,
      endpoint: endpoint.split("?")[0],
      http_status: status,
      ok,
      message: message ?? responseMessage(body, ok),
      response: captureResponse(body),
      started_at: new Date(startedAt).toISOString(),
      duration_ms: Date.now() - startedAt,
    });

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    accept: "*/*",
    ...(options.headers as Record<string, string>),
  };

  // Attach session token
  const sessionId = auth.getSessionId();
  if (sessionId) {
    headers["Authorization"] = sessionId;
  }

  if (process.env.NODE_ENV === "development" && !endpoint.startsWith("/Auth/")) {
    console.info(`[.NET API] ${options.method ?? "GET"} ${url}`, {
      body: options.body ? JSON.parse(options.body as string) : undefined,
    });
  }

  let response: Response;
  let text: string;
  try {
    response = await fetch(url, { ...options, headers });
    text = await response.text();
  } catch (error) {
    recordCall(null, false, null, error instanceof Error ? error.message : String(error));
    throw error;
  }

  let body: unknown = text;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      // Plain text is also a valid API response.
    }
  }

  const sessionExpired = text === "Invalid Session or Session Expired";
  if (trace) {
    recordCall(sessionExpired ? 401 : response.status, response.ok && !sessionExpired, text ? body : null);
  }

  // The API can return session errors with a successful HTTP status.
  if (sessionExpired) {
    auth.clearSession();
    if (typeof window !== "undefined") {
      window.location.href = "/login";
    }
    throw new ApiError(401, "Session expired", text);
  }

  if (!response.ok) {
    if (!skipErrorLogForStatuses?.includes(response.status)) {
      console.error("API Error Response:", {
        status: response.status,
        url,
        data: body,
      });
    }
    throw new ApiError(response.status, `API Error: ${response.status}`, body);
  }

  return (text ? body : undefined) as T;
}

export const apiClient = {
  get: <T>(endpoint: string, options?: ApiRequestOptions) =>
    request<T>(endpoint, { ...options, method: "GET" }),

  post: <T>(endpoint: string, body: unknown, options?: ApiRequestOptions) =>
    request<T>(endpoint, {
      ...options,
      method: "POST",
      body: JSON.stringify(body),
    }),

  put: <T>(endpoint: string, body: unknown, options?: ApiRequestOptions) =>
    request<T>(endpoint, {
      ...options,
      method: "PUT",
      body: JSON.stringify(body),
    }),

  delete: <T>(endpoint: string, options?: ApiRequestOptions) =>
    request<T>(endpoint, { ...options, method: "DELETE" }),
};
