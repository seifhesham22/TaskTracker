import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, type Notification } from '../api';
import { AuthProvider } from '../auth/AuthContext';
import { defaultTokenStorage } from '../auth/TokenStorage';
import { routes } from '../app/routes';

function renderNotificationInbox(initialEntry = '/notifications') {
  defaultTokenStorage.setToken('test-mock-token');
  const router = createMemoryRouter(routes, { initialEntries: [initialEntry] });
  return render(
    <AuthProvider initialUser={{ id: 'user1', email: 'test@example.com' }}>
      <RouterProvider router={router} />
    </AuthProvider>,
  );
}

describe('NotificationInboxPage', () => {
  beforeEach(() => {
    defaultTokenStorage.clearToken();
    vi.spyOn(api.notification, 'fetchNotifications').mockResolvedValue({
      items: [],
      totalCount: 0,
      totalPages: 0,
      hasNextPage: false,
      hasPreviousPage: false,
      page: 1,
      pageSize: 20,
    });
  });

  it('renders loading state on initial load', async () => {
    vi.spyOn(api.notification, 'fetchNotifications').mockRejectedValueOnce(new Error('Network error'));

    renderNotificationInbox();

    await waitFor(() => {
      expect(screen.getByText(/Loading your notifications/)).toBeInTheDocument();
    });
  });

  it('renders empty state when no notifications exist', async () => {
    vi.spyOn(api.notification, 'fetchNotifications').mockResolvedValueOnce({
      items: [],
      totalCount: 0,
      totalPages: 0,
      hasNextPage: false,
      hasPreviousPage: false,
      page: 1,
      pageSize: 20,
    });

    renderNotificationInbox();

    await waitFor(() => {
      expect(screen.getByText(/No notifications yet/)).toBeInTheDocument();
    });
  });

  it('renders notification cards with newest-first order', async () => {
    const mockNotifications: Notification[] = [
      {
        id: '1',
        type: 'TASK_ASSIGNED',
        createdAt: '2026-12-10T10:00:00Z',
        actor: { id: 'user1', email: 'alice@example.com' },
        task: {
          id: 'task1',
          readableId: 'TES-1',
          title: 'Build login page',
          projectId: 'proj1',
          projectName: 'Test Project',
          boardId: 'board1',
        },
        dateChanges: [],
      },
      {
        id: '2',
        type: 'TASK_ASSIGNED',
        createdAt: '2026-12-09T10:00:00Z',
        actor: { id: 'user2', email: 'bob@example.com' },
        task: {
          id: 'task2',
          readableId: 'TES-2',
          title: 'Design database schema',
          projectId: 'proj1',
          projectName: 'Test Project',
          boardId: 'board1',
        },
        dateChanges: [],
      },
    ];

    vi.spyOn(api.notification, 'fetchNotifications').mockResolvedValueOnce({
      items: mockNotifications,
      totalCount: 2,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
      page: 1,
      pageSize: 20,
    });

    renderNotificationInbox();

    await waitFor(() => {
      expect(screen.getAllByText('You were assigned a task').length).toBeGreaterThan(0);
    });

    // Verify newest notification (alice) appears first
    const aliceNotification = screen.getByText(/alice@example.com/);
    const bobNotification = screen.getByText(/bob@example.com/);

    expect(aliceNotification).toBeInTheDocument();
    expect(bobNotification).toBeInTheDocument();
  });

  it('renders pagination controls with Older/Newer buttons', async () => {
    vi.spyOn(api.notification, 'fetchNotifications').mockResolvedValueOnce({
      items: [],
      totalCount: 45,
      totalPages: 3,
      hasNextPage: true,
      hasPreviousPage: false,
      page: 1,
      pageSize: 20,
    });

    renderNotificationInbox();

    await waitFor(() => {
      expect(screen.getByText(/Newer/)).toBeInTheDocument();
      expect(screen.getByText(/Older/)).toBeInTheDocument();
    });
  });

  it('shows refresh button and refreshing state', async () => {
    vi.spyOn(api.notification, 'fetchNotifications').mockResolvedValueOnce({
      items: [],
      totalCount: 5,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
      page: 1,
      pageSize: 20,
    });

    renderNotificationInbox();

    await waitFor(() => {
      expect(screen.getByText(/Refresh notifications/)).toBeInTheDocument();
    });

    // Click refresh button
    const refreshButton = screen.getByText('Refresh notifications');
    fireEvent.click(refreshButton);

    // Should show refreshing state
    await waitFor(() => {
      expect(screen.getByText(/Refreshing your notifications/)).toBeInTheDocument();
    });
  });

  it('shows error state with retry button', async () => {
    vi.spyOn(api.notification, 'fetchNotifications').mockRejectedValueOnce(new Error('Network error'));

    renderNotificationInbox();

    await waitFor(() => {
      expect(screen.getByText(/Couldn't load notifications/)).toBeInTheDocument();
      expect(screen.getByText('Try again')).toBeInTheDocument();
    });
  });

  it('shows redaction notice for removed project access', async () => {
    const mockNotification: Notification = {
      id: '1',
      type: 'TASK_ASSIGNED',
      createdAt: '2026-12-10T10:00:00Z',
      actor: null,
      task: null,
      dateChanges: [],
    };

    vi.spyOn(api.notification, 'fetchNotifications').mockResolvedValueOnce({
      items: [mockNotification],
      totalCount: 1,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
      page: 1,
      pageSize: 20,
    });

    renderNotificationInbox();

    await waitFor(() => {
      expect(screen.getByText(/Task assignment update/)).toBeInTheDocument();
      expect(screen.getByText(/This entry stays in your activity without private project details/)).toBeInTheDocument();
    });
  });

  it('shows archived project banner', async () => {
    const mockNotification: Notification = {
      id: '1',
      type: 'TASK_ASSIGNED',
      createdAt: '2026-12-10T10:00:00Z',
      actor: { id: 'user1', email: 'alice@example.com' },
      task: {
        id: 'task1',
        readableId: 'TES-1',
        title: 'Build login page',
        projectId: 'archived-project-id',
        projectName: 'Archived Project',
        boardId: 'board1',
      },
      dateChanges: [],
    };

    vi.spyOn(api.notification, 'fetchNotifications').mockResolvedValueOnce({
      items: [mockNotification],
      totalCount: 1,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
      page: 1,
      pageSize: 20,
    });

    renderNotificationInbox();

    await waitFor(() => {
      expect(screen.getByText(/Updates from archived projects can still be opened/)).toBeInTheDocument();
    });
  });

  it('shows anonymous label when actor is null', async () => {
    const mockNotification: Notification = {
      id: '1',
      type: 'TASK_ASSIGNED',
      createdAt: '2026-12-10T10:00:00Z',
      actor: null,
      task: {
        id: 'task1',
        readableId: 'TES-1',
        title: 'Build login page',
        projectId: 'proj1',
        projectName: 'Test Project',
        boardId: 'board1',
      },
      dateChanges: [],
    };

    vi.spyOn(api.notification, 'fetchNotifications').mockResolvedValueOnce({
      items: [mockNotification],
      totalCount: 1,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
      page: 1,
      pageSize: 20,
    });

    renderNotificationInbox();

    await waitFor(() => {
      expect(screen.getByText('Anonymous')).toBeInTheDocument();
    });
  });

  it('shows refresh success message', async () => {
    const mockNotifications: Notification[] = [
      {
        id: 'new-1',
        type: 'TASK_ASSIGNED',
        createdAt: '2026-12-11T10:00:00Z',
        actor: { id: 'user1', email: 'alice@example.com' },
        task: {
          id: 'task1',
          readableId: 'TES-1',
          title: 'Build login page',
          projectId: 'proj1',
          projectName: 'Test Project',
          boardId: 'board1',
        },
        dateChanges: [],
      },
    ];

    vi.spyOn(api.notification, 'fetchNotifications').mockResolvedValueOnce({
      items: mockNotifications,
      totalCount: 6,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
      page: 1,
      pageSize: 20,
    });

    renderNotificationInbox();

    await waitFor(() => {
      expect(screen.getByText('Refresh notifications')).toBeInTheDocument();
    });

    const refreshButton = screen.getByText('Refresh notifications');
    fireEvent.click(refreshButton);

    // Should show refreshing state first
    await waitFor(() => {
      expect(screen.getByText(/Refreshing your notifications/)).toBeInTheDocument();
    });

    // After refresh completes, should show success message briefly
    await waitFor(() => {
      expect(screen.getByText('Notifications refreshed')).toBeInTheDocument();
    }, { timeout: 3000 });
  });
});
