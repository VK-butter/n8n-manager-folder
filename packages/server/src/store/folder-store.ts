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

export type StoreErrorCode =
  | 'STORE_NOT_INITIALIZED'
  | 'FOLDER_NOT_FOUND'
  | 'PARENT_NOT_FOUND'
  | 'CYCLE_DETECTED'
  | 'MAX_DEPTH_EXCEEDED'
  | 'SMART_GROUP_NOT_FOUND'
  | 'INVALID_CONFIG'
  | 'POSTGRES_NOT_IMPLEMENTED';

export class StoreError extends Error {
  constructor(
    public readonly code: StoreErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'StoreError';
  }
}

export interface FolderStore {
  init(): Promise<void>;
  close(): Promise<void>;

  listFolders(): Promise<ManagedFolder[]>;
  createFolder(input: CreateFolderInput): Promise<ManagedFolder>;
  updateFolder(id: string, input: UpdateFolderInput): Promise<ManagedFolder>;
  reorderFolders(input: ReorderFoldersInput): Promise<ManagedFolder[]>;
  deleteFolder(id: string, deletedBy: string): Promise<DeleteFolderResult>;
  listDeletedFolders(): Promise<DeletedFolder[]>;
  restoreFolder(id: string): Promise<ManagedFolder>;

  listAssignments(): Promise<WorkflowAssignment[]>;
  assignWorkflow(workflowId: string, folderId: string | null): Promise<WorkflowAssignment | null>;
  bulkAssignWorkflows(input: BulkAssignInput): Promise<WorkflowAssignment[]>;
  removeMissingWorkflows(workflowIds: string[]): Promise<string[]>;

  listPins(userId: string): Promise<PinnedItem[]>;
  createPin(userId: string, input: CreatePinInput): Promise<PinnedItem>;
  deletePin(userId: string, pinId: string): Promise<boolean>;
  reorderPins(userId: string, orderedIds: string[]): Promise<PinnedItem[]>;

  listSmartGroups(): Promise<SmartGroup[]>;
  createSmartGroup(input: CreateSmartGroupInput): Promise<SmartGroup>;
  updateSmartGroup(id: string, input: UpdateSmartGroupInput): Promise<SmartGroup>;
  deleteSmartGroup(id: string): Promise<boolean>;
}
