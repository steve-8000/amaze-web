import type { EmptyProjectDescriptor, WorkspaceDescriptor } from "@/stores/session-store";
import { projectDisplayNameFromProjectId } from "@/utils/project-display-name";

export interface WorkspaceStructureHostPlacement {
  serverId: string;
  iconWorkingDir: string;
  canCreateWorktree: boolean;
  /**
   * Whether this host can create a NEW workspace for the project at all —
   * true for git projects (worktree isolation) and, when the host supports
   * the `workspaceMultiplicity` feature, for directory projects too (local
   * isolation). Falls back to `canCreateWorktree` when absent.
   */
  canCreateWorkspace?: boolean;
}

export interface WorkspaceStructureProject {
  projectKey: string;
  projectName: string;
  projectKind: WorkspaceDescriptor["projectKind"];
  iconWorkingDir: string;
  hosts: WorkspaceStructureHostPlacement[];
  workspaceKeys: string[];
}

export interface WorkspaceStructure {
  projects: WorkspaceStructureProject[];
}

function compareWorkspaceStructureItems(
  left: { workspaceId: string; workspaceName: string },
  right: { workspaceId: string; workspaceName: string },
): number {
  const nameDelta = left.workspaceName.localeCompare(right.workspaceName, undefined, {
    numeric: true,
    sensitivity: "base",
  });
  if (nameDelta !== 0) {
    return nameDelta;
  }

  return left.workspaceId.localeCompare(right.workspaceId, undefined, {
    sensitivity: "base",
  });
}

function compareWorkspaceStructureProjects(
  left: WorkspaceStructureProject,
  right: WorkspaceStructureProject,
): number {
  return left.projectName.localeCompare(right.projectName, undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

function canCreateWorktreeForProjectKind(projectKind: WorkspaceDescriptor["projectKind"]): boolean {
  return projectKind === "git";
}

interface WorkspaceStructureSession {
  serverId: string;
  workspaces: Iterable<WorkspaceDescriptor>;
  emptyProjects?: Iterable<EmptyProjectDescriptor>;
  /** server_info.features.workspaceMultiplicity for this host. */
  supportsWorkspaceMultiplicity?: boolean;
}

export function buildWorkspaceStructureProjects(input: {
  sessions: WorkspaceStructureSession[];
}): WorkspaceStructureProject[] {
  const byProject = new Map<
    string,
    {
      projectKey: string;
      projectName: string;
      projectKind: WorkspaceDescriptor["projectKind"];
      iconWorkingDir: string;
      hosts: Map<string, WorkspaceStructureHostPlacement>;
      workspaces: Array<{ workspaceId: string; workspaceName: string; workspaceKey: string }>;
    }
  >();

  for (const session of input.sessions) {
    for (const emptyProject of session.emptyProjects ?? []) {
      const projectKey = emptyProject.projectId;
      const canCreateWorktree = canCreateWorktreeForProjectKind(emptyProject.projectKind);
      const placement = {
        serverId: session.serverId,
        iconWorkingDir: emptyProject.projectRootPath,
        canCreateWorktree,
        canCreateWorkspace: canCreateWorktree || session.supportsWorkspaceMultiplicity === true,
      };
      const existing = byProject.get(projectKey);

      if (!existing) {
        byProject.set(projectKey, {
          projectKey,
          projectName:
            emptyProject.projectCustomName ??
            emptyProject.projectDisplayName ??
            projectDisplayNameFromProjectId(projectKey),
          projectKind: emptyProject.projectKind,
          iconWorkingDir: emptyProject.projectRootPath,
          hosts: new Map([[session.serverId, placement]]),
          workspaces: [],
        });
        continue;
      }

      existing.hosts.set(session.serverId, placement);
    }

    for (const workspace of session.workspaces) {
      const projectKey = workspace.project?.projectKey ?? workspace.projectId;
      const existing = byProject.get(projectKey);

      if (!existing) {
        byProject.set(projectKey, {
          projectKey,
          projectName:
            workspace.projectCustomName ??
            workspace.projectDisplayName ??
            projectDisplayNameFromProjectId(projectKey),
          projectKind: workspace.projectKind,
          iconWorkingDir: workspace.projectRootPath,
          hosts: new Map([
            [
              session.serverId,
              {
                serverId: session.serverId,
                iconWorkingDir: workspace.projectRootPath,
                canCreateWorktree: canCreateWorktreeForProjectKind(workspace.projectKind),
                canCreateWorkspace:
                  canCreateWorktreeForProjectKind(workspace.projectKind) ||
                  session.supportsWorkspaceMultiplicity === true,
              },
            ],
          ]),
          workspaces: [
            {
              workspaceId: workspace.id,
              workspaceName: workspace.name,
              workspaceKey: `${session.serverId}:${workspace.id}`,
            },
          ],
        });
        continue;
      }

      existing.hosts.set(session.serverId, {
        serverId: session.serverId,
        iconWorkingDir: workspace.projectRootPath,
        canCreateWorktree: canCreateWorktreeForProjectKind(workspace.projectKind),
        canCreateWorkspace:
          canCreateWorktreeForProjectKind(workspace.projectKind) ||
          session.supportsWorkspaceMultiplicity === true,
      });
      existing.workspaces.push({
        workspaceId: workspace.id,
        workspaceName: workspace.name,
        workspaceKey: `${session.serverId}:${workspace.id}`,
      });
    }
  }

  const projects: WorkspaceStructureProject[] = [];
  for (const raw of byProject.values()) {
    const sortedWorkspaces = [...raw.workspaces].sort(compareWorkspaceStructureItems);
    projects.push({
      projectKey: raw.projectKey,
      projectName: raw.projectName,
      projectKind: raw.projectKind,
      iconWorkingDir: raw.iconWorkingDir,
      hosts: Array.from(raw.hosts.values()),
      workspaceKeys: sortedWorkspaces.map((w) => w.workspaceKey),
    });
  }

  projects.sort(compareWorkspaceStructureProjects);
  return projects;
}
