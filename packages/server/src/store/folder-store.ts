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

export class StoreError extends Error {
  constructor(
    public readonly code: string,
    public readonly statusCode: number,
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
  deleteFolder(id: string): Promise<DeleteFolderResult>;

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
