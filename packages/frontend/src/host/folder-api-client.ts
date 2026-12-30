import type {
  BootstrapResponse,
  CreateFolderInput,
  CreatePinInput,
  CreateSmartGroupInput,
  DeleteFolderResult,
  ManagedFolder,
  PinnedItem,
  ReconcileResult,
  ReorderFoldersInput,
  SmartGroup,
  UpdateFolderInput,
  UpdateSmartGroupInput,
  WorkflowAssignment,
} from '@n8n-fm/shared';
import type { FolderServicePort } from '../domain/command-hub-controller.js';
import { requestJson } from './http.js';

export class FolderApiClient implements FolderServicePort {
  private readonly base = '/_folder-manager/api/v1';

  private request<T>(path: string, init: RequestInit = {}): Promise<T> {
    return requestJson<T>(`${this.base}${path}`, init, 'Folder Service error');
  }

  bootstrap(): Promise<BootstrapResponse> {
    return this.request<BootstrapResponse>('/bootstrap');
  }

  createFolder(input: CreateFolderInput): Promise<ManagedFolder> {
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

  reorderFolders(input: ReorderFoldersInput): Promise<ManagedFolder[]> {
    return this.request<ManagedFolder[]>('/folders/reorder', {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  }

  deleteFolder(id: string): Promise<DeleteFolderResult> {
    return this.request<DeleteFolderResult>(`/folders/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  restoreFolder(id: string): Promise<ManagedFolder> {
    return this.request<ManagedFolder>(`/folders/${encodeURIComponent(id)}/restore`, {
      method: 'POST',
    });
  }

  assignWorkflow(
    workflowId: string,
    folderId: string | null,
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
    folderId: string | null,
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

  createSmartGroup(input: CreateSmartGroupInput): Promise<SmartGroup> {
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
