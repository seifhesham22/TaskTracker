import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, AuthError } from '../api';
import type { ProjectSummary } from '../api/services/AuthService';
import { routes } from '../app/routes';
import { AuthProvider } from '../auth/AuthContext';
import { defaultTokenStorage } from '../auth/TokenStorage';
import { ActiveProjectStorage } from '../context/activeProjectContextDef';
import { ColumnCategory } from '../domain/models';

function renderApp(initialPath = '/projects') {
  const router = createMemoryRouter(routes, { initialEntries: [initialPath] });
  return render(
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>,
  );
}

describe('[US-6] Frontend web - Member project list', () => {
  const mockUser = { id: 'u-member-1', email: 'mina@local.test' };

  const productLaunchProject: ProjectSummary = {
    id: 'p-prod-1',
    key: 'PROD',
    name: 'Product launch',
    description: null,
    role: 'WRITER',
    boards: [{ id: 'b-prod-1', name: 'Launch Board' }],
  };

  const websiteRedesignProject: ProjectSummary = {
    id: 'p-web-1',
    key: 'WEB',
    name: 'Website redesign',
    description: null,
    role: 'OWNER',
    boards: [{ id: 'b-web-1', name: 'Sprint 4' }],
  };

  const readerProject: ProjectSummary = {
    id: 'p-read-1',
    key: 'READ',
    name: 'Compliance audit',
    description: null,
    role: 'READER',
    boards: [{ id: 'b-read-1', name: 'Audit Board' }],
  };

  beforeEach(() => {
    cleanup();
    ActiveProjectStorage.clear();
    defaultTokenStorage.setToken('valid-member-token');
    vi.restoreAllMocks();
    vi.spyOn(api.auth, 'me').mockResolvedValue(mockUser);
  });

  it('State 03: announces Loading your projects… with skeleton and does not flash empty state while loading', async () => {
    let resolveProjects!: (projects: readonly ProjectSummary[]) => void;
    vi.spyOn(api.auth, 'getProjects').mockImplementation(
      () =>
        new Promise((resolve) => {
          // Small delay to simulate network request start before callback is available
          setTimeout(() => {
            resolveProjects = resolve;
          }, 50);
        }),
    );

    renderApp('/projects');

    const loadingState = await screen.findByTestId('projects-loading-state');
    expect(loadingState).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('Loading your projects…')).toBeInTheDocument();
    expect(screen.queryByTestId('projects-empty-state')).not.toBeInTheDocument();

    // Wait for the resolve callback to be registered before calling it
    await new Promise(resolve => setTimeout(resolve, 100));
    resolveProjects([productLaunchProject]);

    expect(await screen.findByText('Product launch')).toBeInTheDocument();
    expect(screen.queryByTestId('projects-loading-state')).not.toBeInTheDocument();
  });

  it('State 01: lists only permitted member projects with role labels, owner-gated workload link, Refresh projects and Create project buttons', async () => {
    vi.spyOn(api.auth, 'getProjects').mockResolvedValueOnce([
      productLaunchProject,
      websiteRedesignProject,
      readerProject,
    ]);

    renderApp('/projects');

    expect(await screen.findByText('Product launch')).toBeInTheDocument();
    expect(screen.getByText('Website redesign')).toBeInTheDocument();
    expect(screen.getByText('Compliance audit')).toBeInTheDocument();

    expect(screen.getByText('Writer · Private project')).toBeInTheDocument();
    expect(screen.getByText('Owner · Private project')).toBeInTheDocument();
    expect(screen.getByText('Reader · Private project')).toBeInTheDocument();

    expect(screen.getByTestId('refresh-projects-btn')).toHaveTextContent('Refresh projects');
    expect(screen.getByTestId('create-project-btn')).toHaveTextContent('Create project');

    // Workload shortcut only visible for Owner projects
    expect(screen.getByTestId('project-workload-link-p-web-1')).toBeInTheDocument();
    expect(screen.queryByTestId('project-workload-link-p-prod-1')).not.toBeInTheDocument();
    expect(screen.queryByTestId('project-workload-link-p-read-1')).not.toBeInTheDocument();
  });

  it('State 04: shows empty membership guidance only after a successful empty result', async () => {
    vi.spyOn(api.auth, 'getProjects').mockResolvedValueOnce([]);

    renderApp('/projects');

    expect(
      await screen.findByText('No projects yet. Ask a project Owner to add you, or create a project.'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('create-project-btn')).toHaveTextContent('Create project');
  });

  it('State 05: distinguishes initial request failure from empty list and recovers on Try again', async () => {
    const getProjectsSpy = vi
      .spyOn(api.auth, 'getProjects')
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce([websiteRedesignProject]);

    renderApp('/projects');

    const errorPanel = await screen.findByTestId('projects-error-state');
    expect(errorPanel).toHaveAttribute('role', 'alert');
    expect(
      screen.getByText('Couldn’t load your projects. Check your connection and try again.'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('projects-empty-state')).not.toBeInTheDocument();

    const retryBtn = screen.getByTestId('projects-retry-btn');
    expect(retryBtn).toHaveTextContent('Try again');
    fireEvent.click(retryBtn);

    expect(await screen.findByText('Website redesign')).toBeInTheDocument();
    expect(getProjectsSpy).toHaveBeenCalledTimes(2);
  });

  it('State 06: keeps previously loaded projects on failed refresh with warning banner, then updates authoritatively and drops revoked project on retry', async () => {
    const getProjectsSpy = vi
      .spyOn(api.auth, 'getProjects')
      .mockResolvedValueOnce([productLaunchProject, websiteRedesignProject])
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce([websiteRedesignProject]);

    ActiveProjectStorage.saveActiveState('p-prod-1', 'b-prod-1', 'Product launch');

    renderApp('/projects');

    expect(await screen.findByText('Product launch')).toBeInTheDocument();
    expect(screen.getByText('Website redesign')).toBeInTheDocument();

    // Refresh fails
    fireEvent.click(screen.getByTestId('refresh-projects-btn'));

    const refreshError = await screen.findByTestId('projects-refresh-error');
    expect(refreshError).toHaveAttribute('role', 'alert');
    expect(refreshError).toHaveTextContent('Couldn’t refresh. Showing your last loaded projects.');

    // Previously loaded projects remain usable
    expect(screen.getByText('Product launch')).toBeInTheDocument();
    expect(screen.getByText('Website redesign')).toBeInTheDocument();

    // Retry refresh succeeds and reflects revoked membership for p-prod-1
    fireEvent.click(screen.getByTestId('projects-refresh-retry-btn'));

    await waitFor(() => {
      expect(screen.queryByText('Product launch')).not.toBeInTheDocument();
    });
    expect(screen.getByText('Website redesign')).toBeInTheDocument();
    expect(screen.queryByTestId('projects-refresh-error')).not.toBeInTheDocument();
    expect(ActiveProjectStorage.loadSavedProjectId()).toBeNull();
    expect(getProjectsSpy).toHaveBeenCalledTimes(3);
  });

  it('State 07 -> State 02: selecting Open project checks access first (hiding private details), then opens project workspace with board, backlog, and Back to projects', async () => {
    let resolveWorkspaceProjects!: (projects: readonly ProjectSummary[]) => void;
    const getProjectsSpy = vi
      .spyOn(api.auth, 'getProjects')
      .mockResolvedValueOnce([websiteRedesignProject])
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveWorkspaceProjects = resolve;
          }),
      )
      .mockResolvedValueOnce([websiteRedesignProject]);

    vi.spyOn(api.board, 'getBoardWithTasks').mockResolvedValue({
      board: {
        id: 'b-web-1',
        projectId: 'p-web-1',
        projectName: 'Website redesign',
        name: 'Sprint 4',
        columns: [{ id: 'c-1', name: 'To do', category: ColumnCategory.ToDo, position: '1' }],
      },
      tasks: [],
    });

    renderApp('/projects');

    const openProjectBtn = await screen.findByTestId('open-project-btn-p-web-1');
    fireEvent.click(openProjectBtn);

    // State 07: Checking access before showing private workspace content
    const checkingCard = await screen.findByTestId('workspace-checking');
    expect(checkingCard).toHaveTextContent('Checking access');
    expect(checkingCard).toHaveTextContent('Please wait…');
    expect(checkingCard).toHaveTextContent('Opening your workspace…');
    expect(screen.getByTestId('workspace-back-to-projects-btn')).toBeDisabled();
    expect(screen.queryByText('Sprint 4')).not.toBeInTheDocument();

    // Resolve access check
    resolveWorkspaceProjects([websiteRedesignProject]);

    // State 02: Workspace opened
    expect(await screen.findByRole('heading', { level: 1, name: 'Website redesign' })).toBeInTheDocument();
    expect(screen.getByText('Workspace · Owner')).toBeInTheDocument();
    expect(screen.getByTestId('workspace-opened-banner')).toHaveTextContent('Project opened');
    expect(screen.getByText('Sprint 4')).toBeInTheDocument();
    expect(screen.getByText('Board · Website redesign')).toBeInTheDocument();
    expect(screen.getByTestId('workspace-open-board-b-web-1')).toHaveTextContent('Open board');
    expect(screen.getByText('Project backlog')).toBeInTheDocument();
    expect(screen.getByText('Work not yet assigned to a sprint')).toBeInTheDocument();
    expect(screen.getByTestId('workspace-open-backlog-btn')).toHaveTextContent('Open backlog');
    expect(screen.getByTestId('workspace-workload-link')).toBeInTheDocument();

    // Navigate back to projects
    fireEvent.click(screen.getByTestId('workspace-back-to-projects-btn'));
    expect(await screen.findByTestId('projects-list')).toBeInTheDocument();
    expect(getProjectsSpy).toHaveBeenCalledTimes(3);
  });

  it('State 08: opening a workspace whose membership was revoked or project deleted shows Project unavailable without disclosing details and clears stale active state', async () => {
    ActiveProjectStorage.saveActiveState('p-revoked-99', 'b-revoked-99', 'Secret Merger');
    vi.spyOn(api.auth, 'getProjects').mockResolvedValueOnce([websiteRedesignProject]);

    renderApp('/projects/p-revoked-99');

    const unavailable = await screen.findByTestId('workspace-unavailable');
    expect(unavailable).toHaveAttribute('role', 'alert');
    expect(screen.getByRole('heading', { level: 1, name: 'Project unavailable' })).toBeInTheDocument();
    expect(screen.getByText('Your access may have changed.')).toBeInTheDocument();
    expect(
      screen.getByText('Return to your projects. Contact an Owner if you need access.'),
    ).toBeInTheDocument();

    expect(screen.queryByText('Secret Merger')).not.toBeInTheDocument();
    expect(ActiveProjectStorage.loadSavedProjectId()).toBeNull();

    // Back to projects returns safely to permitted projects
    vi.spyOn(api.auth, 'getProjects').mockResolvedValueOnce([websiteRedesignProject]);
    fireEvent.click(screen.getByTestId('workspace-back-to-projects-btn'));
    expect(await screen.findByText('Website redesign')).toBeInTheDocument();
  });

  it('clears cached projects and shows session expired view if refresh returns AUTH_NOT_AUTHENTICATED', async () => {
    vi.spyOn(api.auth, 'getProjects')
      .mockResolvedValueOnce([websiteRedesignProject])
      .mockRejectedValueOnce(
        new AuthError('The current user is not authorized to access this resource.', 'AUTH_NOT_AUTHENTICATED'),
      );

    renderApp('/projects');

    expect(await screen.findByText('Website redesign')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('refresh-projects-btn'));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Your session has expired' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Website redesign')).not.toBeInTheDocument();
    expect(ActiveProjectStorage.loadSavedProjectId()).toBeNull();
  });
});
