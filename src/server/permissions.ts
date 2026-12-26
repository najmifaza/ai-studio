import type { ProjectRole } from '../db/schema.ts';

export function canViewProject(role: ProjectRole | null | undefined): boolean {
  return role === 'OWNER' || role === 'MEMBER' || role === 'VIEWER';
}

export function canEditTasks(role: ProjectRole | null | undefined): boolean {
  return role === 'OWNER' || role === 'MEMBER';
}

export function canCommentAndAttach(role: ProjectRole | null | undefined): boolean {
  return role === 'OWNER' || role === 'MEMBER';
}

export function canManageColumns(role: ProjectRole | null | undefined): boolean {
  return role === 'OWNER' || role === 'MEMBER';
}

export function canManageMembers(role: ProjectRole | null | undefined): boolean {
  return role === 'OWNER';
}

export function canManageProject(role: ProjectRole | null | undefined): boolean {
  return role === 'OWNER';
}

export function canRemoveOrDemoteOwner(params: {
  targetCurrentRole: ProjectRole;
  targetNextRole?: ProjectRole | null; // null means removal
  totalOwnersInProject: number;
}): boolean {
  const removingOrDemoting =
    params.targetNextRole === null ||
    params.targetNextRole === undefined ||
    params.targetNextRole !== 'OWNER';
  if (params.targetCurrentRole === 'OWNER' && removingOrDemoting) {
    return params.totalOwnersInProject > 1;
  }
  return true;
}

export function checkTaskVersionConflict(
  currentVersion: number,
  expectedVersion: number,
): boolean {
  return currentVersion !== expectedVersion;
}
