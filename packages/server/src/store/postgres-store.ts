import type {
  BulkAssignInput,
  CreateFolderInput,
  CreatePinInput,
  CreateSmartGroupInput,
  DeletedFolder,
  DeleteFolderResult,
  ManagedFolder,
  PinnedItem,
  ReorderFoldersInput,
  SmartGroup,
  UpdateFolderInput,
  UpdateSmartGroupInput,
  WorkflowAssignment,
} from '@n8n-fm/shared';
import { StoreError, type FolderStore } from './folder-store.js';

/**
 * PostgreSQL adapter boundary targeting the isolated `n8n_folder_manager` schema
 * (ADR-0003). Full driver wiring (`pg`) and integration tests are tracked as post-PoC work
 * on Wayfinder Map #1.
 */
export class PostgresFolderStore implements FolderStore {
  constructor(
    private readonly connectionString: string,
    private readonly schema = 'n8n_folder_manager'
  ) {}

  private notImplemented(): never {
    throw new StoreError(
      'POSTGRES_NOT_IMPLEMENTED',
      `PostgresFolderStore (${this.schema}) is reserved for post-PoC implementation; use STORAGE_DRIVER=sqlite`
    );
  }

  async init(): Promise<void> {
    if (!this.connectionString) {
      throw new StoreError('INVALID_CONFIG', 'DATABASE_URL is required for postgres driver');
    }
    this.notImplemented();
  }

  async close(): Promise<void> {}
  async listFolders(): Promise<ManagedFolder[]> { return this.notImplemented(); }
  async createFolder(_input: CreateFolderInput): Promise<ManagedFolder> { return this.notImplemented(); }
  async updateFolder(_id: string, _input: UpdateFolderInput): Promise<ManagedFolder> { return this.notImplemented(); }
  async reorderFolders(_input: ReorderFoldersInput): Promise<ManagedFolder[]> { return this.notImplemented(); }
  async deleteFolder(_id: string, _deletedBy: string): Promise<DeleteFolderResult> { return this.notImplemented(); }
  async listDeletedFolders(): Promise<DeletedFolder[]> { return this.notImplemented(); }
  async restoreFolder(_id: string): Promise<ManagedFolder> { return this.notImplemented(); }
  async listAssignments(): Promise<WorkflowAssignment[]> { return this.notImplemented(); }
  async assignWorkflow(_workflowId: string, _folderId: string | null): Promise<WorkflowAssignment | null> { return this.notImplemented(); }
  async bulkAssignWorkflows(_input: BulkAssignInput): Promise<WorkflowAssignment[]> { return this.notImplemented(); }
  async removeMissingWorkflows(_workflowIds: string[]): Promise<string[]> { return this.notImplemented(); }
  async listPins(_userId: string): Promise<PinnedItem[]> { return this.notImplemented(); }
  async createPin(_userId: string, _input: CreatePinInput): Promise<PinnedItem> { return this.notImplemented(); }
  async deletePin(_userId: string, _pinId: string): Promise<boolean> { return this.notImplemented(); }
  async reorderPins(_userId: string, _orderedIds: string[]): Promise<PinnedItem[]> { return this.notImplemented(); }
  async listSmartGroups(): Promise<SmartGroup[]> { return this.notImplemented(); }
  async createSmartGroup(_input: CreateSmartGroupInput): Promise<SmartGroup> { return this.notImplemented(); }
  async updateSmartGroup(_id: string, _input: UpdateSmartGroupInput): Promise<SmartGroup> { return this.notImplemented(); }
  async deleteSmartGroup(_id: string): Promise<boolean> { return this.notImplemented(); }
}
