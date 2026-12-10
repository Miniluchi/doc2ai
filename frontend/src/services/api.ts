import type {
  ApiResponse,
  SessionAccount,
  ConnectionTestResult,
  ConversionJob,
  ConversionStats,
  CreateSourceRequest,
  MonitoringStatus,
  PaginatedResponse,
  Source,
  SourceStats,
  SyncLog,
} from '../types/api';

const API_BASE_URL = import.meta.env.VITE_API_URL;

/** Custom event dispatched when Google OAuth token is expired/revoked */
export const GOOGLE_TOKEN_EXPIRED_EVENT = 'google-auth-expired';

/** Custom event dispatched when the backend no longer recognises the session cookie */
export const SESSION_EXPIRED_EVENT = 'doc2ai-session-expired';

class ApiError extends Error {
  public status?: number;
  public data?: any;

  constructor(message: string, status?: number, data?: any) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

async function fetchApi<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const url = `${API_BASE_URL}${endpoint}`;

  // The session lives in an HttpOnly cookie the code cannot read: `include` makes
  // the browser attach it, including in development where the API is on another port.
  const requestInit: RequestInit = {
    ...options,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
  };

  try {
    const response = await fetch(url, requestInit);
    const data = await response.json();

    if (!response.ok) {
      if (response.status === 401 && data.code === 'TOKEN_EXPIRED') {
        window.dispatchEvent(new CustomEvent(GOOGLE_TOKEN_EXPIRED_EVENT));
      }
      if (response.status === 401 && data.code === 'UNAUTHENTICATED') {
        window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT));
      }

      throw new ApiError(data.message || 'An error occurred', response.status, data);
    }

    return data;
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }

    throw new ApiError(error instanceof Error ? error.message : 'Connection error', 0);
  }
}

// === Sources API ===

export const sourcesApi = {
  getAll: async (): Promise<Source[]> => {
    const response = await fetchApi<ApiResponse<Source[]>>('/sources');
    return response.data;
  },

  getById: async (id: string): Promise<Source> => {
    const response = await fetchApi<ApiResponse<Source>>(`/sources/${id}`);
    return response.data;
  },

  create: async (sourceData: CreateSourceRequest): Promise<Source> => {
    const response = await fetchApi<ApiResponse<Source>>('/sources', {
      method: 'POST',
      body: JSON.stringify(sourceData),
    });
    return response.data;
  },

  update: async (id: string, sourceData: Partial<CreateSourceRequest>): Promise<Source> => {
    const response = await fetchApi<ApiResponse<Source>>(`/sources/${id}`, {
      method: 'PUT',
      body: JSON.stringify(sourceData),
    });
    return response.data;
  },

  delete: async (id: string): Promise<void> => {
    await fetchApi<ApiResponse<null>>(`/sources/${id}`, {
      method: 'DELETE',
    });
  },

  testConnection: async (id: string): Promise<ConnectionTestResult> => {
    const response = await fetchApi<ApiResponse<ConnectionTestResult>>(`/sources/${id}/test`, {
      method: 'POST',
    });
    return response.data;
  },

  sync: async (id: string): Promise<void> => {
    await fetchApi<ApiResponse<{ success: boolean; message: string }>>(`/sources/${id}/sync`, {
      method: 'POST',
    });
  },

  getStats: async (): Promise<SourceStats> => {
    const response = await fetchApi<ApiResponse<SourceStats>>('/sources/stats');
    return response.data;
  },

  // The Drive is read with the signed-in account's token, held by the backend:
  // no credential ever transits through the browser.
  getGoogleDriveFolders: async (parentId: string): Promise<any[]> => {
    const response = await fetchApi<ApiResponse<any[]>>(
      `/sources/google-drive/folders?parent_id=${encodeURIComponent(parentId)}`,
      { method: 'POST' },
    );
    return response.data;
  },

  previewGoogleDriveFiles: async (
    folderId: string,
    extensions: string[],
  ): Promise<{ totalFiles: number; convertibleFiles: number; files: any[] }> => {
    const response = await fetchApi<
      ApiResponse<{ totalFiles: number; convertibleFiles: number; files: any[] }>
    >('/sources/google-drive/preview-files', {
      method: 'POST',
      body: JSON.stringify({ folder_id: folderId, extensions }),
    });
    return response.data;
  },
};

// === Conversions API ===

export const conversionsApi = {
  getAll: async (
    page = 1,
    limit = 20,
    status?: string,
  ): Promise<PaginatedResponse<ConversionJob>> => {
    const params = new URLSearchParams({
      page: page.toString(),
      limit: limit.toString(),
      ...(status && { status }),
    });

    return await fetchApi<PaginatedResponse<ConversionJob>>(`/conversions?${params}`);
  },

  getById: async (id: string): Promise<ConversionJob> => {
    const response = await fetchApi<ApiResponse<ConversionJob>>(`/conversions/${id}`);
    return response.data;
  },

  cancel: async (id: string): Promise<ConversionJob> => {
    const response = await fetchApi<ApiResponse<ConversionJob>>(`/conversions/${id}`, {
      method: 'DELETE',
    });
    return response.data;
  },

  retry: async (id: string): Promise<ConversionJob> => {
    const response = await fetchApi<ApiResponse<ConversionJob>>(`/conversions/${id}/retry`, {
      method: 'POST',
    });
    return response.data;
  },

  getProgress: async (
    id: string,
  ): Promise<{
    id: string;
    status: string;
    progress: number;
    error?: string;
    startedAt?: string;
    completedAt?: string;
  }> => {
    const response = await fetchApi<ApiResponse<any>>(`/conversions/${id}/progress`);
    return response.data;
  },

  getStats: async (): Promise<ConversionStats> => {
    const response = await fetchApi<ApiResponse<ConversionStats>>('/conversions/stats');
    return response.data;
  },

  cleanup: async (olderThanDays = 30): Promise<{ deletedCount: number }> => {
    const response = await fetchApi<ApiResponse<{ deletedCount: number }>>('/conversions/cleanup', {
      method: 'POST',
      body: JSON.stringify({ olderThanDays }),
    });
    return response.data;
  },
};

// === Monitoring API ===

export const monitoringApi = {
  getStatus: async (): Promise<MonitoringStatus> => {
    const response = await fetchApi<ApiResponse<MonitoringStatus>>('/monitoring/status');
    return response.data;
  },

  start: async (): Promise<void> => {
    await fetchApi<ApiResponse<null>>('/monitoring/start', {
      method: 'POST',
    });
  },

  stop: async (): Promise<void> => {
    await fetchApi<ApiResponse<null>>('/monitoring/stop', {
      method: 'POST',
    });
  },

  restart: async (): Promise<void> => {
    await fetchApi<ApiResponse<null>>('/monitoring/restart', {
      method: 'POST',
    });
  },

  getLogs: async (sourceId?: string, limit = 50): Promise<SyncLog[]> => {
    const params = new URLSearchParams({
      limit: limit.toString(),
      ...(sourceId && { sourceId }),
    });

    const response = await fetchApi<ApiResponse<SyncLog[]>>(`/monitoring/logs?${params}`);
    return response.data;
  },

  syncSource: async (sourceId: string): Promise<void> => {
    await fetchApi<ApiResponse<null>>(`/monitoring/sync/${sourceId}`, {
      method: 'POST',
    });
  },

  healthCheck: async (): Promise<{
    status: string;
    monitoring: boolean;
    activeMonitors: number;
    totalSources: number;
    lastSync?: string;
    timestamp: string;
  }> => {
    const response = await fetchApi<ApiResponse<any>>('/monitoring/health');
    return response.data;
  },
};

// === Auth API ===

export const authApi = {
  /** The signed-in account, or null when there is no valid session (a 401 is the normal answer). */
  getSession: async (): Promise<SessionAccount | null> => {
    const response = await fetch(`${API_BASE_URL}/auth/session`, { credentials: 'include' });
    if (response.status === 401) return null;
    if (!response.ok) {
      throw new ApiError('Could not check the session', response.status);
    }
    const body = (await response.json()) as ApiResponse<SessionAccount>;
    return body.data;
  },

  /** URL of Google's consent screen; the backend binds a `state` value to this browser first. */
  getGoogleAuthUrl: async (): Promise<string> => {
    const response = await fetchApi<ApiResponse<{ authUrl: string }>>('/auth/google');
    return response.data.authUrl;
  },

  logout: async (): Promise<void> => {
    await fetchApi<ApiResponse<null>>('/auth/logout', { method: 'POST' });
  },
};

// === Health API ===

export const healthApi = {
  check: async (): Promise<{
    name: string;
    version: string;
    status: string;
    timestamp: string;
    environment: string;
    endpoints: Record<string, string>;
  }> => {
    const response = await fetchApi<any>('/health');
    return response;
  },
};

export { ApiError };
