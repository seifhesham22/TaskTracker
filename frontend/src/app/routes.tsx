import type { RouteObject } from 'react-router';
import { ProtectedRoute } from '../auth/ProtectedRoute';
import { AppLayout } from '../layouts/AppLayout';
import { LoginPage } from '../pages/LoginPage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { NotificationInboxPage } from '../pages/NotificationInboxPage';
import { ProjectBacklogPage } from '../pages/ProjectBacklogPage';
import { ProjectBoardsPage } from '../pages/ProjectBoardsPage';
import { ProjectMembersPage } from '../pages/ProjectMembersPage';
import { ProjectTimelinePage } from '../pages/ProjectTimelinePage';
import { ProjectWorkloadPage } from '../pages/ProjectWorkloadPage';
import { ProjectWorkspacePage } from '../pages/ProjectWorkspacePage';
import { ProjectsPage } from '../pages/ProjectsPage';
import { RegisterPage } from '../pages/RegisterPage';
import { TasksPage } from '../pages/TasksPage';

export const routes: RouteObject[] = [
  {
    path: '/register',
    element: <RegisterPage />,
  },
  {
    path: '/login',
    element: <LoginPage />,
  },
  {
    element: <ProtectedRoute />,
    children: [
      {
        path: '/',
        element: <AppLayout />,
        children: [
          { index: true, element: <TasksPage /> },
          { path: 'notifications', element: <NotificationInboxPage /> },
          { path: 'projects', element: <ProjectsPage /> },
          { path: 'projects/:projectId', element: <ProjectWorkspacePage /> },
          { path: 'projects/:projectId/boards', element: <ProjectBoardsPage /> },
          { path: 'projects/:projectId/members', element: <ProjectMembersPage /> },
          { path: 'projects/:projectId/backlog', element: <ProjectBacklogPage /> },
          { path: 'projects/:projectId/timeline', element: <ProjectTimelinePage /> },
          { path: 'projects/:projectId/workload', element: <ProjectWorkloadPage /> },
          { path: 'backlog', element: <ProjectBacklogPage /> },
          { path: 'timeline', element: <ProjectTimelinePage /> },
          { path: 'workload', element: <ProjectWorkloadPage /> },
          { path: 'tasks', element: <TasksPage /> },
          { path: 'boards/:boardId', element: <TasksPage /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
];
