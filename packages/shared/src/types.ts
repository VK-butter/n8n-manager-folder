export interface ManagedFolder {
  id: string;
  name: string;
  parentId: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowAssignment {
  workflowId: string;
  folderId: string;
  assignedAt: string;
}

export type PinTargetType = 'folder' | 'workflow';

export interface PinnedItem {
  id: string;
  userId: string;
  targetType: PinTargetType;
  targetId: string;
  sortOrder: number;
  createdAt: string;
}

export type SmartGroupStatusFilter = 'any' | 'published' | 'draft' | 'archived';

export interface SmartGroupRule {
  status: SmartGroupStatusFilter;
  tagsAny?: string[];
  tagsAll?: string[];
  tagsNone?: string[];
  namePrefix?: string;
  nameContains?: string;
  nameRegex?: string;
}

export interface SmartGroup {
  id: string;
  name: string;
  icon: string | null;
  rule: SmartGroupRule;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  isBuiltin?: boolean;
}

export interface AuthenticatedUser {
  id: string;
  email?: string;
  role?: string;
}

export interface BootstrapResponse {
  user: AuthenticatedUser;
  folders: ManagedFolder[];
  assignments: WorkflowAssignment[];
  pins: PinnedItem[];
  smartGroups: SmartGroup[];
}

export interface DeleteFolderResult {
  deletedId: string;
  promotedFolderCount: number;
  promotedAssignmentCount: number;
}

export interface ReconcileResult {
  checkedCount: number;
  removedWorkflowIds: string[];
}

export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface WorkflowSummary {
  id: string;
  name: string;
  active: boolean;
  isArchived: boolean;
  versionId?: string;
  activeVersionId?: string | null;
  timezone?: string; // undefined when missing or "DEFAULT"
  checksum?: string;
  updatedAt: string;
  createdAt?: string;
  tags: Array<{ id: string; name: string }>;
}
