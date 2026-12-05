/**
 * Formatting helpers and Figma-aligned UI copy for [US-6] Member project list.
 */

export const PROJECT_LIST_COPY = {
  title: 'Your projects',
  subtitle: 'Projects you belong to',
  loading: 'Loading your projects…',
  refreshing: 'Refreshing…',
  empty: 'No projects yet. Ask a project Owner to add you, or create a project.',
  initialLoadFailed: 'Couldn’t load your projects. Check your connection and try again.',
  refreshFailed: 'Couldn’t refresh. Showing your last loaded projects.',
  workspaceOpenedBanner: 'Project opened',
  backlogCardTitle: 'Project backlog',
  backlogCardSubtitle: 'Work not yet assigned to a sprint',
  checkingTitle: 'Checking access',
  checkingSubtitle: 'Please wait…',
  checkingStatus: 'Opening your workspace…',
  unavailableTitle: 'Project unavailable',
  unavailableSubtitle: 'Your access may have changed.',
  unavailableGuidance: 'Return to your projects. Contact an Owner if you need access.',
} as const;

export class ProjectListFormatter {
  public static formatRoleName(role?: string | null): string | null {
    if (!role) return null;
    const trimmed = role.trim();
    if (!trimmed) return null;
    return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
  }

  public static formatProjectAccessLabel(role?: string | null): string {
    const formatted = ProjectListFormatter.formatRoleName(role);
    return formatted ? `${formatted} · Private project` : 'Private project';
  }

  public static formatWorkspaceRoleSubtitle(role?: string | null): string {
    const formatted = ProjectListFormatter.formatRoleName(role);
    return formatted ? `Workspace · ${formatted}` : 'Workspace';
  }
}
