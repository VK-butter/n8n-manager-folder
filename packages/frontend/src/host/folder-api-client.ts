import type {
  BootstrapResponse,
  CreateFolderInput,
  CreatePinInput,
  CreateSmartGroupInput,
  DeleteFolderResult,
  ManagedFolder,
  PinnedItem,
  ReconcileResult,
  SmartGroup,
  SmartGroupRule,
  UpdateFolderInput,
  UpdateSmartGroupInput,
  WorkflowAssignment,
} from '@n8n-fm/shared';

import { getN8nBrowserId } from './n8n-client.js';

export class FolderApiClient {
  private readonly base = '/_folder-manager/api/v1';

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const browserId = getN8nBrowserId();
    const res = await fetch(`${this.base}${path}`, {
      ...init,
      credentials: 'same-origin',
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        accept: 'application/json',
        ...(browserId ? { 'browser-id': browserId } : {}),
        ...(init.headers || {}),
      },
    });
    if (!res.ok) {
      let msg = `Folder Service error (${res.status})`;
      try {
        const body = (await res.json()) as { error?: { message?: string } };
        if (body?.error?.message) msg = body.error.message;
      } catch {
        // Ignore
      }
      const err = new Error(msg) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    return (await res.json()) as T;
  }

  bootstrap(): Promise<BootstrapResponse> {
    return this.request<BootstrapResponse>('/bootstrap');
  }

  createFolder(input: Partial<CreateFolderInput> & { name: string }): Promise<ManagedFolder> {
    return this.request<ManagedFolder>('/folders', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  updateFolder(id: string, input: UpdateFolderInput): Promise<ManagedFolder> {
    return this.request<ManagedFolder>(`/folders/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  }

  deleteFolder(id: string): Promise<DeleteFolderResult> {
    return this.request<DeleteFolderResult>(`/folders/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  assignWorkflow(
    workflowId: string,
    folderId: string | null
  ): Promise<{ assignment: WorkflowAssignment | null }> {
    return this.request(`/assignments/${encodeURIComponent(workflowId)}`, {
      method: 'PUT',
      body: JSON.stringify({ folderId }),
    });
  }

  deleteAssignment(workflowId: string): Promise<{ removedWorkflowIds: string[] }> {
    return this.request(`/assignments/${encodeURIComponent(workflowId)}`, {
      method: 'DELETE',
    });
  }

  bulkAssign(
    workflowIds: string[],
    folderId: string | null
  ): Promise<{ assignments: WorkflowAssignment[] }> {
    return this.request('/assignments/bulk', {
      method: 'POST',
      body: JSON.stringify({ workflowIds, folderId }),
    });
  }

  reconcile(candidateWorkflowIds: string[]): Promise<ReconcileResult> {
    return this.request<ReconcileResult>('/assignments/reconcile', {
      method: 'POST',
      body: JSON.stringify({ candidateWorkflowIds }),
    });
  }

  createPin(input: CreatePinInput): Promise<PinnedItem> {
    return this.request<PinnedItem>('/pins', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  deletePin(pinId: string): Promise<{ deletedId: string }> {
    return this.request(`/pins/${encodeURIComponent(pinId)}`, {
      method: 'DELETE',
    });
  }

  createSmartGroup(
    input: Partial<CreateSmartGroupInput> & { name: string; rule: SmartGroupRule }
  ): Promise<SmartGroup> {
    return this.request<SmartGroup>('/smart-groups', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  updateSmartGroup(id: string, input: UpdateSmartGroupInput): Promise<SmartGroup> {
    return this.request<SmartGroup>(`/smart-groups/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  }

  deleteSmartGroup(id: string): Promise<{ deletedId: string }> {
    return this.request(`/smart-groups/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }
}
