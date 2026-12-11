import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NotificationCard } from '../components/NotificationCard'
import type { NotificationTask } from '../api'
import type { NotificationUser } from '../api/types'

// Mock onOpenTask and onOpenPrerequisite handlers
const mockOnOpenTask = vi.fn()
const mockOnOpenPrerequisite = vi.fn()

describe('NotificationCard', () => {
  // Test data for notification events matching backend GraphQL contract
  const createMockEvent = (
    eventType: string,
    actor?: NotificationUser | null,
    task?: NotificationTask | null,
  ) => ({
    eventType,
    createdAt: '2024-01-15T10:30:00Z',
    eventTitle: undefined as string | undefined,
    body: undefined as string | undefined,
    actor: actor || null,
    task: task || null,
  })

  describe('TASK_ASSIGNED (State 01)', () => {
    it('renders assignment notification with assignedTo text', () => {
      const mockActor = {
        id: 'user-123',
        email: 'john@example.com',
      }
      const mockTask = {
        id: 'task-456',
        readableId: 'TASK-456',
        title: 'Fix login bug',
        projectId: 'project-1',
        projectName: 'Project Alpha',
        boardId: 'board-1',
      }
      const event = createMockEvent('TASK_ASSIGNED', mockActor, mockTask)

      render(
        <NotificationCard
          event={event}
          onOpenTask={mockOnOpenTask}
          onOpenPrerequisite={mockOnOpenPrerequisite}
        />
      )

      expect(screen.getByText('Assigned to')).toBeInTheDocument()
      expect(screen.getByText('@john@example.com')).toBeInTheDocument()
      expect(screen.getByText('Fix login bug in Project Alpha')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /mark as done/i })).toBeInTheDocument()
    })
  })

  describe('TASK_UNASSIGNED (State 02)', () => {
    it('renders unassigned notification with removedFrom text', () => {
      const mockActor = {
        id: 'user-123',
        email: 'john@example.com',
      }
      const mockTask = {
        id: 'task-456',
        readableId: 'TASK-456',
        title: 'Fix login bug',
        projectId: 'project-1',
        projectName: 'Project Alpha',
        boardId: 'board-1',
      }
      const event = createMockEvent('TASK_UNASSIGNED', mockActor, mockTask)

      render(
        <NotificationCard
          event={event}
          onOpenTask={mockOnOpenTask}
          onOpenPrerequisite={mockOnOpenPrerequisite}
        />
      )

      expect(screen.getByText('Removed from')).toBeInTheDocument()
      expect(screen.getByText('@john@example.com')).toBeInTheDocument()
      expect(screen.getByText('Fix login bug in Project Alpha')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /mark as done/i })).toBeInTheDocument()
    })
  })

  describe('BLOCKING_TASK_DONE (State 03)', () => {
    it('renders completed blocking task notification with View Task button', () => {
      const mockActor = {
        id: 'user-123',
        email: 'john@example.com',
      }
      const mockTask = {
        id: 'task-789',
        readableId: 'TASK-789',
        title: 'Implement login feature',
        projectId: 'project-2',
        projectName: 'Project Beta',
        boardId: 'board-1',
      }
      const event = createMockEvent('BLOCKING_TASK_DONE', mockActor, mockTask)

      render(
        <NotificationCard
          event={event}
          onOpenTask={mockOnOpenTask}
          onOpenPrerequisite={mockOnOpenPrerequisite}
        />
      )

      expect(screen.getByText(/completed/i)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /view task/i })).toBeInTheDocument()
    })
  })

  describe('BLOCKING_TASK_COMPLETED (State 04) - with helper banner', () => {
    it('renders completed blocking task notification with "Other prerequisites may still block your work." banner', () => {
      const mockActor = {
        id: 'user-123',
        email: 'john@example.com',
      }
      // Task that was blocked but now unblocked (still has other blockers)
      const mockTask = {
        id: 'task-890',
        readableId: 'TASK-890',
        title: 'Implement auth service',
        projectId: 'project-3',
        projectName: 'Project Gamma',
        boardId: 'board-1',
      }
      const event = createMockEvent('BLOCKING_TASK_COMPLETED', mockActor, mockTask)

      render(
        <NotificationCard
          event={event}
          onOpenTask={mockOnOpenTask}
          onOpenPrerequisite={mockOnOpenPrerequisite}
        />
      )

      expect(screen.getByText(/completed/i)).toBeInTheDocument()
      expect(screen.getByText('Other prerequisites may still block your work.')).toBeInTheDocument()
    })
  })

  describe('BLOCKING_TASK_COMPLETED (State 04) - no helper banner when only blocker', () => {
    it('renders completed blocking task notification without helper banner when this is the only blocker', () => {
      const mockActor = {
        id: 'user-123',
        email: 'john@example.com',
      }
      // Task that was the only blocker and is now unblocked
      const mockTask = {
        id: 'task-901',
        readableId: 'TASK-901',
        title: 'Setup database',
        projectId: 'project-4',
        projectName: 'Project Delta',
        boardId: 'board-1',
      }
      const event = createMockEvent('BLOCKING_TASK_COMPLETED', mockActor, mockTask)

      render(
        <NotificationCard
          event={event}
          onOpenTask={mockOnOpenTask}
          onOpenPrerequisite={mockOnOpenPrerequisite}
        />
      )

      expect(screen.getByText(/completed/i)).toBeInTheDocument()
      // No helper banner - this was the only blocker
      expect(screen.queryByText('Other prerequisites may still block your work.')).not.toBeInTheDocument()
    })
  })

  describe('BLOCKING_TASK_REOPENED (State 05)', () => {
    it('renders reopened blocking task notification', () => {
      const mockActor = {
        id: 'user-123',
        email: 'john@example.com',
      }
      const mockTask = {
        id: 'task-902',
        readableId: 'TASK-902',
        title: 'Configure Redis cache',
        projectId: 'project-5',
        projectName: 'Project Epsilon',
        boardId: 'board-1',
      }
      const event = createMockEvent('BLOCKING_TASK_REOPENED', mockActor, mockTask)

      render(
        <NotificationCard
          event={event}
          onOpenTask={mockOnOpenTask}
          onOpenPrerequisite={mockOnOpenPrerequisite}
        />
      )

      expect(screen.getByText(/unblocked/i)).toBeInTheDocument()
    })
  })

  describe('Separate sequential TASK_ASSIGNED events (States 01-06)', () => {
    it('renders first assignment notification correctly', () => {
      const mockActor = {
        id: 'user-123',
        email: 'john@example.com',
      }
      const mockTask = {
        id: 'task-903',
        readableId: 'TASK-903',
        title: 'Review PR #456',
        projectId: 'project-6',
        projectName: 'Project Zeta',
        boardId: 'board-1',
      }
      const event = createMockEvent('TASK_ASSIGNED', mockActor, mockTask)

      render(
        <NotificationCard
          event={event}
          onOpenTask={mockOnOpenTask}
          onOpenPrerequisite={mockOnOpenPrerequisite}
        />
      )

      expect(screen.getByText('Assigned to')).toBeInTheDocument()
    })

    it('renders second assignment notification (same task, different actor) correctly', () => {
      const mockActor2 = {
        id: 'user-456',
        email: 'jane@example.com',
      }
      const mockTask = {
        id: 'task-456',
        readableId: 'TASK-456',
        title: 'Fix login bug',
        projectId: 'project-1',
        projectName: 'Project Alpha',
        boardId: 'board-1',
      }
      const event2 = createMockEvent('TASK_ASSIGNED', mockActor2, mockTask)

      render(
        <NotificationCard
          event={event2}
          onOpenTask={mockOnOpenTask}
          onOpenPrerequisite={mockOnOpenPrerequisite}
        />
      )

      expect(screen.getByText('Assigned to')).toBeInTheDocument()
      expect(screen.getByText('@jane@example.com')).toBeInTheDocument()
    })
  })

  describe('Missing actor scenario (State 07)', () => {
    it('renders "Anonymous" label when actor is null', () => {
      const mockTask = {
        id: 'task-904',
        readableId: 'TASK-904',
        title: 'Migrate legacy data',
        projectId: 'project-7',
        projectName: 'Project Eta',
        boardId: 'board-1',
      }
      const event = createMockEvent('TASK_ASSIGNED', null, mockTask)

      render(
        <NotificationCard
          event={event}
          onOpenTask={mockOnOpenTask}
          onOpenPrerequisite={mockOnOpenPrerequisite}
        />
      )

      expect(screen.getByText('Anonymous')).toBeInTheDocument()
    })
  })

  describe('Prerequisite task navigation handler (State 08)', () => {
    it('renders with "View Task" action button when onOpenPrerequisite is provided', () => {
      const mockActor = {
        id: 'user-123',
        email: 'john@example.com',
      }
      const mockTask = {
        id: 'task-905',
        readableId: 'TASK-905',
        title: 'Update documentation',
        projectId: 'project-8',
        projectName: 'Project Theta',
        boardId: 'board-1',
      }
      const event = createMockEvent('TASK_ASSIGNED', mockActor, mockTask)

      render(
        <NotificationCard
          event={event}
          onOpenTask={mockOnOpenTask}
          onOpenPrerequisite={mockOnOpenPrerequisite}
        />
      )

      expect(screen.getByRole('button')).toBeInTheDocument()
    })

    it('calls onOpenPrerequisite when action button is clicked', () => {
      const mockActor = {
        id: 'user-123',
        email: 'john@example.com',
      }
      const mockTask = {
        id: 'task-906',
        readableId: 'TASK-906',
        title: 'Code review checklist',
        projectId: 'project-9',
        projectName: 'Project Iota',
        boardId: 'board-1',
      }
      const event = createMockEvent('TASK_ASSIGNED', mockActor, mockTask)

      render(
        <NotificationCard
          event={event}
          onOpenTask={mockOnOpenTask}
          onOpenPrerequisite={mockOnOpenPrerequisite}
        />
      )

      const button = screen.getByRole('button')
      expect(button).toBeInTheDocument()

      userEvent.click(button)
      expect(mockOnOpenPrerequisite).toHaveBeenCalledWith('task-906')
    })
  })

  describe('Access-removed redaction (State 09)', () => {
    it('renders with task: null when access has been removed', () => {
      const mockActor = {
        id: 'user-123',
        email: 'john@example.com',
      }
      // Task is null because user no longer has access
      const event = createMockEvent('TASK_ASSIGNED', mockActor, null)

      render(
        <NotificationCard
          event={event}
          onOpenTask={mockOnOpenTask}
          onOpenPrerequisite={mockOnOpenPrerequisite}
        />
      )

      // The notification should still render but without task details that can be opened
      expect(screen.getByText('Assigned to')).toBeInTheDocument()
    })
  })

  describe('Archived project notifications (State 12)', () => {
    it('renders archived project banner when read-only notification from archived project', () => {
      const mockActor = {
        id: 'user-123',
        email: 'john@example.com',
      }
      const mockTask = {
        id: 'task-907',
        readableId: 'TASK-907',
        title: 'Archive cleanup task',
        projectId: 'archived-project-1', // Starts with 'archived' prefix
        projectName: 'Archived Project Omega',
        boardId: 'board-1',
      }
      const event = createMockEvent('TASK_ASSIGNED', mockActor, mockTask)

      render(
        <NotificationCard
          event={event}
          onOpenTask={mockOnOpenTask}
          onOpenPrerequisite={mockOnOpenPrerequisite}
        />
      )

      expect(screen.getByText(/updates from archived projects/i)).toBeInTheDocument()
    })
  })

  describe('Date Change events', () => {
    it('renders TASK_DATES_CHANGED notification correctly', () => {
      const mockActor = {
        id: 'user-123',
        email: 'john@example.com',
      }
      const mockTask = {
        id: 'task-908',
        readableId: 'TASK-908',
        title: 'Refactor authentication module',
        projectId: 'project-10',
        projectName: 'Project Kappa',
        boardId: 'board-1',
      }
      const event = createMockEvent('TASK_DATES_CHANGED', mockActor, mockTask)

      render(
        <NotificationCard
          event={event}
          onOpenTask={mockOnOpenTask}
          onOpenPrerequisite={mockOnOpenPrerequisite}
        />
      )

      expect(screen.getByText(/dates changed/i)).toBeInTheDocument()
    })
  })
})
