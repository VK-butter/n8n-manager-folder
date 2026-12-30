import type { PinTargetType, SmartGroupRule } from './schemas.js';

export interface ManagedFolder {
  id: string;
  name: string;
  parentId: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

/** A Managed Folder in the trash. */
export interface DeletedFolder {
  id: string;
  name: string;
  parentId: string | null; // where it was; that folder may be gone too
  deletedAt: string;
  expiresAt: string; // from then on it cannot be restored
  deletedBy: string; // e-mail of the n8n account, or its id when it has none
}

export interface WorkflowAssignment {
  workflowId: string;
  folderId: string;
  assignedAt: string;
}

export interface PinnedItem {
  id: string;
  userId: string;
  targetType: PinTargetType;
  targetId: string;
  sortOrder: number;
  createdAt: string;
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
  deletedFolders: DeletedFolder[];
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
