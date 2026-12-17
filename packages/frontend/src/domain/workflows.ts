export interface N8nTag {
  id: string;
  name: string;
}

export interface WorkflowSummary {
  id: string;
  name: string;
  active: boolean;
  isArchived: boolean;
  versionId?: string;
  activeVersionId?: string | null;
  timezone?: string; // undefined when missing or "DEFAULT"
  availableInMCP?: boolean;
  checksum?: string;
  updatedAt: string;
  createdAt?: string;
  tags: N8nTag[];
}
