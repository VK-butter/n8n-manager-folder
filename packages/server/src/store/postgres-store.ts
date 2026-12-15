import type {
  BulkAssignInput,
  CreateFolderInput,
  CreatePinInput,
  CreateSmartGroupInput,
  DeleteFolderResult,
  ManagedFolder,
  PinnedItem,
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
      501,
      `PostgresFolderStore (${this.schema}) is reserved for post-PoC implementation; use STORAGE_DRIVER=sqlite`
    );
  }

  async init(): Promise<void> {
    if (!this.connectionString) {
      throw new StoreError('INVALID_CONFIG', 500, 'DATABASE_URL is required for postgres driver');
    }
    this.notImplemented();
  }

  async close(): Promise<void> {}
  listFolders(): Promise<ManagedFolder[]> { return this.notImplemented(); }
  createFolder(_input: CreateFolderInput): Promise<ManagedFolder> { return this.notImplemented(); }
  updateFolder(_id: string, _input: UpdateFolderInput): Promise<ManagedFolder> { return this.notImplemented(); }
  deleteFolder(_id: string): Promise<DeleteFolderResult> { return this.notImplemented(); }
  listAssignments(): Promise<WorkflowAssignment[]> { return this.notImplemented(); }
  assignWorkflow(_workflowId: string, _folderId: string | null): Promise<WorkflowAssignment | null> { return this.notImplemented(); }
  bulkAssignWorkflows(_input: BulkAssignInput): Promise<WorkflowAssignment[]> { return this.notImplemented(); }
  removeMissingWorkflows(_workflowIds: string[]): Promise<string[]> { return this.notImplemented(); }
  listPins(_userId: string): Promise<PinnedItem[]> { return this.notImplemented(); }
  createPin(_userId: string, _input: CreatePinInput): Promise<PinnedItem> { return this.notImplemented(); }
  deletePin(_userId: string, _pinId: string): Promise<boolean> { return this.notImplemented(); }
  reorderPins(_userId: string, _orderedIds: string[]): Promise<PinnedItem[]> { return this.notImplemented(); }
  listSmartGroups(): Promise<SmartGroup[]> { return this.notImplemented(); }
  createSmartGroup(_input: CreateSmartGroupInput): Promise<SmartGroup> { return this.notImplemented(); }
  updateSmartGroup(_id: string, _input: UpdateSmartGroupInput): Promise<SmartGroup> { return this.notImplemented(); }
  deleteSmartGroup(_id: string): Promise<boolean> { return this.notImplemented(); }
}
