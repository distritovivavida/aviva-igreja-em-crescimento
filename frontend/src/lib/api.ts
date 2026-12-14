export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly fieldErrors?: Record<string, string>;

  constructor(
    status: number,
    message: string,
    code = 'API_ERROR',
    fieldErrors?: Record<string, string>
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

let cachedCsrfToken: string | null = null;

function readCookie(name: string): string | null {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = document.cookie.match(new RegExp(`(?:^|; )${escaped}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export async function ensureCsrfToken(): Promise<string> {
  const fromCookie = readCookie('aviva_csrf');
  if (fromCookie && fromCookie.length >= 32) {
    cachedCsrfToken = fromCookie;
    return fromCookie;
  }
  if (cachedCsrfToken) {
    return cachedCsrfToken;
  }
  const res = await fetch('/api/auth/csrf', { credentials: 'include' });
  const data = (await res.json()) as { csrfToken: string };
  cachedCsrfToken = data.csrfToken;
  return data.csrfToken;
}

export function resetCsrfCache() {
  cachedCsrfToken = null;
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    isFormData?: boolean;
  } = {}
): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {};

  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const token = await ensureCsrfToken();
    headers['X-CSRF-Token'] = token;
  }

  let body: BodyInit | undefined;
  if (options.body !== undefined) {
    if (options.isFormData && options.body instanceof FormData) {
      body = options.body;
    } else {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.body);
    }
  }

  const response = await fetch(path, {
    method,
    headers,
    body,
    credentials: 'include',
  });

  if (response.status === 403 && !['GET', 'HEAD'].includes(method)) {
    const clone = response.clone();
    const errBody = await clone.json().catch(() => null);
    if (errBody?.code === 'CSRF_INVALID') {
      resetCsrfCache();
      const freshToken = await ensureCsrfToken();
      headers['X-CSRF-Token'] = freshToken;
      const retry = await fetch(path, { method, headers, body, credentials: 'include' });
      return parseResponse<T>(retry);
    }
  }

  return parseResponse<T>(response);
}

async function parseResponse<T>(response: Response): Promise<T> {
  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const data = isJson ? await response.json().catch(() => ({})) : null;

  if (!response.ok) {
    throw new ApiError(
      response.status,
      data?.error || 'Não foi possível concluir a operação. Tente novamente.',
      data?.code || 'API_ERROR',
      data?.fieldErrors
    );
  }

  return data as T;
}
