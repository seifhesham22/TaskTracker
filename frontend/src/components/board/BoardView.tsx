import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  ColumnCategory,
  type BlockedTaskStartFailure,
  type BoardDetails,
  type CreateTaskInput,
  type TaskDependencyRef,
  type TaskItem,
  type TaskPriority,
  type UpdateTaskInput,
} from '../../domain/models';
import type { ProjectAccessState } from '../../domain/projectAccess';
import { ProjectAccessView } from '../access/ProjectAccessView';
import { BoardColumn } from './BoardColumn';
import { BoardFilterBar } from './BoardFilterBar';
import { BoardHeader } from './BoardHeader';
import { BlockedTaskStartModal } from './BlockedTaskStartModal';
import { CreateTaskForm } from './CreateTaskForm';
import {
  ParentTaskDetailsModal,
  type BlockedIncompleteSubtasksInfo,
} from './ParentTaskDetailsModal';
import { CreateSubtaskModal } from './CreateSubtaskModal';
import { EditTaskModal } from './EditTaskModal';
import { TaskAssigneeModal } from './TaskAssigneeModal';
import { TaskDependenciesModal } from './TaskDependenciesModal';
import { TaskScheduleModal } from './TaskScheduleModal';
import './BoardView.css';

export interface BoardViewProps {
  readonly board: BoardDetails | null;
  readonly tasks: readonly TaskItem[];
  readonly isLoading: boolean;
  readonly error: string | null;
  readonly isNotFound: boolean;
  readonly accessState?: ProjectAccessState;
  readonly onBackToProjects?: () => void;
  readonly onLogin?: () => void;
  readonly isCreatingTask: boolean;
  readonly createTaskError?: string | null;
  readonly savingTaskIds?: ReadonlySet<string>;
  readonly moveError?: string | null;
  readonly moveRevertedBanner?: string | null;
  readonly incompleteSubtasksError?: BlockedIncompleteSubtasksInfo | null;
  readonly blockedStartError?: BlockedTaskStartFailure | null;
  readonly createdBanner?: string | null;
  readonly backToBoardsUrl?: string | null;
  readonly initialSelectedTaskId?: string | null;
  readonly onClearMoveError?: () => void;
  readonly onClearIncompleteSubtasksError?: () => void;
  readonly onClearBlockedStartError?: () => void;
  readonly onRecheckBlockers?: (taskId: string) => Promise<readonly TaskDependencyRef[]>;
  readonly onStartBlockedTask?: (taskId: string, targetColumnId?: string) => Promise<boolean>;
  readonly onReload?: () => void;
  readonly onCreateTask: (input: CreateTaskInput) => Promise<boolean>;
  readonly onCreateSubtask?: (parentTask: TaskItem, title: string) => Promise<boolean>;
  readonly onMoveTask?: (taskId: string, targetColumnId: string, detailTask?: TaskItem) => Promise<boolean>;
  readonly onLoadDetailTasks?: (signal: AbortSignal) => Promise<readonly TaskItem[]>;
  readonly onUpdateTask?: (input: UpdateTaskInput) => Promise<TaskItem>;
  readonly onAddDependency?: (blockingTaskId: string, blockedTaskId: string) => Promise<boolean>;
  readonly onSearchTasks?: (query: string) => Promise<TaskItem[]>;
  readonly onAssignTask?: (taskId: string, userId: string) => Promise<boolean>;
  readonly onUnassignTask?: (taskId: string, userId: string) => Promise<boolean>;

  // Search and filter props [US-36]
  readonly search?: string;
  readonly statusFilter?: ColumnCategory | null;
  readonly priorityFilter?: TaskPriority | 'NONE' | null;
  readonly assigneeFilter?: string | 'UNASSIGNED' | null;
  readonly assigneeName?: string | null;
  readonly isFilterLoading?: boolean;
  readonly filterError?: string | null;
  readonly totalPermittedCount?: number;
  readonly hasActiveFilters?: boolean;
  readonly activeFilterCount?: number;
  readonly onSearchChange?: (term: string) => void;
  readonly onApplyFilters?: (
    status: ColumnCategory | null,
    priority: TaskPriority | 'NONE' | null,
    assigneeId: string | 'UNASSIGNED' | null,
    assigneeName?: string | null
  ) => void;
  readonly onClearAllFilters?: () => void;
  readonly onRemoveFilter?: (kind: 'search' | 'status' | 'priority' | 'assignee') => void;
  readonly onRetryFilter?: () => void;
}

export function BoardView({
  board,
  tasks,
  isLoading,
  error,
  isNotFound,
  accessState,
  onBackToProjects,
  onLogin,
  isCreatingTask,
  createTaskError,
  savingTaskIds,
  moveError,
  moveRevertedBanner,
  incompleteSubtasksError,
  blockedStartError,
  createdBanner,
  backToBoardsUrl,
  initialSelectedTaskId,
  onClearMoveError,
  onClearIncompleteSubtasksError,
  onClearBlockedStartError,
  onRecheckBlockers,
  onStartBlockedTask,
  onReload,
  onCreateTask,
  onCreateSubtask,
  onMoveTask,
  onLoadDetailTasks,
  onUpdateTask,
  onAddDependency,
  onSearchTasks,
  onAssignTask,
  onUnassignTask,

  // Search and filter props [US-36]
  search,
  statusFilter,
  priorityFilter,
  assigneeFilter,
  assigneeName,
  isFilterLoading,
  filterError,
  totalPermittedCount,
  hasActiveFilters,
  activeFilterCount,
  onSearchChange,
  onApplyFilters,
  onClearAllFilters,
  onRemoveFilter,
  onRetryFilter,
}: BoardViewProps) {
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [selectedColumnId, setSelectedColumnId] = useState<string | undefined>(undefined);

  // Single unified task details & subtasks modal state
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [dismissedInitialTaskId, setDismissedInitialTaskId] = useState<string | null>(null);
  const [parentTaskForSubtask, setParentTaskForSubtask] = useState<TaskItem | null>(null);
  const [showSubtaskCreatedBanner, setShowSubtaskCreatedBanner] = useState(false);

  const [selectedTaskForEdit, setSelectedTaskForEdit] = useState<TaskItem | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [justUpdatedTaskId, setJustUpdatedTaskId] = useState<string | null>(null);

  // Task dependencies modal state
  const [selectedTaskForDependencies, setSelectedTaskForDependencies] = useState<TaskItem | null>(null);
  const [isDependenciesModalOpen, setIsDependenciesModalOpen] = useState(false);

  // Task assignee modal state
  const [selectedTaskForAssignee, setSelectedTaskForAssignee] = useState<TaskItem | null>(null);
  const [isAssigneeModalOpen, setIsAssigneeModalOpen] = useState(false);

  // Task schedule modal state [US-19]
  const [selectedTaskForSchedule, setSelectedTaskForSchedule] = useState<TaskItem | null>(null);
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);

  const [canScrollRight, setCanScrollRight] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const autoTargetId =
    initialSelectedTaskId && dismissedInitialTaskId !== initialSelectedTaskId
      ? initialSelectedTaskId
      : null;
  const activeTargetId =
    selectedTaskId || autoTargetId || incompleteSubtasksError?.taskId || null;
  const activeTask = useMemo(() => {
    if (!activeTargetId) return null;
    return tasks.find((t) => t.id === activeTargetId) ?? null;
  }, [activeTargetId, tasks]);

  const detailsOpen =
    Boolean(activeTask) &&
    !parentTaskForSubtask &&
    !isEditModalOpen &&
    !isScheduleModalOpen;
  const detailBoardId = detailsOpen && hasActiveFilters && onLoadDetailTasks &&
    (!accessState || accessState === 'permitted') ? board?.id : undefined;
  const [detailSnapshot, setDetailSnapshot] = useState<{
    boardId: string;
    taskId: string | null;
    tasks: readonly TaskItem[] | null;
  } | null>(null);
  const [detailRetry, setDetailRetry] = useState(0);
  const detailSnapshotMatches = detailSnapshot?.boardId === detailBoardId &&
    detailSnapshot?.taskId === activeTargetId;
  const detailTasks = detailBoardId
    ? (detailSnapshotMatches ? detailSnapshot?.tasks ?? [] : [])
    : tasks;

  // Refresh the independent details data when a board action changes the visible tasks.
  useEffect(() => {
    if (!detailBoardId || !onLoadDetailTasks) return;
    const request = new AbortController();
    void onLoadDetailTasks(request.signal).then(
      (loadedTasks) => {
        if (!request.signal.aborted) {
          setDetailSnapshot({ boardId: detailBoardId, taskId: activeTargetId, tasks: loadedTasks });
        }
      },
      () => {
        if (!request.signal.aborted) {
          setDetailSnapshot({ boardId: detailBoardId, taskId: activeTargetId, tasks: null });
        }
      }
    );
    return () => request.abort();
  }, [detailBoardId, activeTargetId, onLoadDetailTasks, tasks, detailRetry]);

  const activeDependenciesTask = useMemo(() => {
    if (!selectedTaskForDependencies) return null;
    return tasks.find((t) => t.id === selectedTaskForDependencies.id) ?? selectedTaskForDependencies;
  }, [selectedTaskForDependencies, tasks]);

  const activeAssigneeTask = useMemo(() => {
    if (!selectedTaskForAssignee) return null;
    return tasks.find((t) => t.id === selectedTaskForAssignee.id) ?? selectedTaskForAssignee;
  }, [selectedTaskForAssignee, tasks]);

  const activeScheduleTask = useMemo(() => {
    if (!selectedTaskForSchedule) return null;
    return tasks.find((t) => t.id === selectedTaskForSchedule.id) ?? selectedTaskForSchedule;
  }, [selectedTaskForSchedule, tasks]);

  const updateScrollState = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const hasMore = el.scrollWidth - el.clientWidth - el.scrollLeft > 2;
    setCanScrollRight(hasMore);
  }, []);

  const columnsWithTasks = useMemo(() => {
    if (!board?.columns || board.columns.length === 0) {
      return [];
    }

    const sortedColumns = [...board.columns].sort((a, b) =>
      a.position < b.position ? -1 : a.position > b.position ? 1 : 0
    );

    return sortedColumns.map((col) => {
      const colTasks = tasks.filter(
        (t) => t.columnId === col.id || (!t.columnId && t.status === col.category)
      );
      return {
        column: col,
        tasks: colTasks,
      };
    });
  }, [board, tasks]);

  useEffect(() => {
    updateScrollState();
    window.addEventListener('resize', updateScrollState);
    return () => window.removeEventListener('resize', updateScrollState);
  }, [columnsWithTasks, updateScrollState]);

  if (accessState && accessState !== 'permitted') {
    return (
      <ProjectAccessView
        accessState={accessState}
        onRetry={onReload}
        onBackToProjects={onBackToProjects}
        onLogin={onLogin}
      />
    );
  }

  if (isLoading) {
    return (
      <div className="board-view__skeleton" role="status" aria-busy="true" aria-label="Loading tasks">
        <div className="skeleton-head">
          <i />
          <i />
        </div>
        <div className="skeleton-columns">
          <div><i /><b /><b /><b /></div>
          <div><i /><b /><b /></div>
          <div><i /><b /><b /></div>
          <div><i /><b /></div>
        </div>
      </div>
    );
  }

  if (isNotFound) {
    return (
      <div className="board-view__state-box" role="alert" data-testid="board-not-found">
        <div className="state-content">
          <img src="/assets/f5a1e.svg" alt="" width="48" height="48" />
          <h4>Board not found</h4>
          <p>This board doesn't exist or was deleted. Check the link, or go back to your boards.</p>
          <a href="/boards" className="button button-dark">
            <img src="/assets/6c970.svg" alt="" width="16" height="16" />
            Go to boards
          </a>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="board-view__state-box board-view__state-box--error" role="alert" data-testid="board-error">
        <div className="state-content">
          <img src="/assets/871e4.svg" alt="" width="48" height="48" />
          <h4>Couldn't load this board</h4>
          <span className="visually-hidden">Failed to load board</span>
          <p>Something went wrong while loading the tasks. Check your connection and try again.</p>
          {onReload && (
            <button
              type="button"
              className="button button-outline"
              onClick={onReload}
            >
              <img src="/assets/5dbe0.svg" alt="" width="16" height="16" />
              Try again
            </button>
          )}
        </div>
      </div>
    );
  }

  const selectedColumn = board?.columns?.find((c) => c.id === selectedColumnId);

  const handleOpenTaskDetails = (task: TaskItem) => {
    setDetailSnapshot(null);
    setDismissedInitialTaskId(initialSelectedTaskId || null);
    setSelectedTaskId(task.id);
    setShowSubtaskCreatedBanner(false);
  };

  const handleEditTask = (task: TaskItem) => {
    setSelectedTaskForEdit(task);
    setIsEditModalOpen(true);
  };

  const handleOpenAddSubtask = () => {
    if (activeTask) {
      setParentTaskForSubtask(activeTask);
    }
  };

  const handleSubtaskSubmit = async (parentTask: TaskItem, title: string): Promise<boolean> => {
    if (!onCreateSubtask) return false;
    const success = await onCreateSubtask(parentTask, title);
    if (success) {
      setShowSubtaskCreatedBanner(true);
      return true;
    }
    return false;
  };

  return (
    <div className="board-view" data-testid="board-view">
      <BoardHeader
        projectName={board?.projectName}
        boardName={board?.name}
        taskCount={tasks.length}
        onOpenCreateTask={() => {
          setSelectedColumnId(undefined);
          setIsCreateModalOpen(true);
        }}
      />

      {onSearchChange && (
        <BoardFilterBar
          boardName={board?.name}
          search={search ?? ''}
          statusFilter={statusFilter ?? null}
          priorityFilter={priorityFilter ?? null}
          assigneeFilter={assigneeFilter ?? null}
          assigneeName={assigneeName ?? null}
          isFilterLoading={isFilterLoading ?? false}
          filterError={filterError ?? null}
          totalPermittedCount={totalPermittedCount ?? tasks.length}
          matchingCount={tasks.length}
          hasActiveFilters={hasActiveFilters ?? false}
          activeFilterCount={activeFilterCount ?? 0}
          members={board?.members ?? []}
          onSearchChange={onSearchChange}
          onApplyFilters={onApplyFilters ?? (() => { })}
          onClearAll={onClearAllFilters ?? (() => { })}
          onRemoveFilter={onRemoveFilter ?? (() => { })}
          onRetry={onRetryFilter ?? (() => { })}
        />
      )}

      {createdBanner && (
        <div
          className="board-alert board-alert--created"
          role="status"
          data-testid="board-created-banner"
        >
          <span>{createdBanner}</span>
        </div>
      )}

      {moveError && (
        <div className="board-alert board-alert--error" role="alert" data-testid="board-move-error">
          <img src="/assets/871e4.svg" alt="" width="16" height="16" />
          <span>{moveError}</span>
          {onClearMoveError && (
            <button
              type="button"
              className="board-alert__close"
              aria-label="Dismiss error"
              onClick={onClearMoveError}
            >
              ✕
            </button>
          )}
        </div>
      )}

      <div className="board-columns-wrapper">
        <div
          ref={scrollContainerRef}
          className="board-columns"
          role="region"
          aria-label="Task board columns"
          onScroll={updateScrollState}
        >
          {columnsWithTasks.map(({ column, tasks: colTasks }) => (
            <BoardColumn
              key={column.id}
              column={column}
              tasks={colTasks}
              allTasks={tasks}
              members={board?.members}
              savingTaskIds={savingTaskIds}
              onDropTask={onMoveTask}
              onSelect={handleOpenTaskDetails}
              onSelectTask={handleOpenTaskDetails}
              onEditTask={handleEditTask}
              onAddTask={(colId) => {
                setSelectedColumnId(colId);
                setIsCreateModalOpen(true);
              }}
            />
          ))}
        </div>
        {canScrollRight && <div className="board-columns-fade" aria-hidden="true" />}
      </div>

      {backToBoardsUrl && (
        <div className="board-back-actions">
          <Link
            to={backToBoardsUrl}
            className="board-back-btn"
            data-testid="back-to-boards-btn"
          >
            Back to boards
          </Link>
        </div>
      )}

      {board && (
        <CreateTaskForm
          boardId={board.id}
          boardName={board.name}
          columnId={selectedColumnId}
          columnName={selectedColumn?.name || board?.columns?.[0]?.name || 'Backlog'}
          members={board?.members ?? []}
          isOpen={isCreateModalOpen}
          isSubmitting={isCreatingTask}
          serverError={createTaskError}
          onClose={() => {
            setIsCreateModalOpen(false);
            setSelectedColumnId(undefined);
          }}
          onSubmit={onCreateTask}
        />
      )}

      {/* Unified Task Details & Subtasks Modal */}
      <ParentTaskDetailsModal
        task={activeTask}
        allTasks={detailTasks}
        subtasksLoading={Boolean(detailBoardId && !detailSnapshotMatches)}
        subtasksUnavailable={Boolean(detailBoardId && detailSnapshotMatches && !detailSnapshot?.tasks)}
        onRetrySubtasks={() => {
          setDetailSnapshot(null);
          setDetailRetry((attempt) => attempt + 1);
        }}
        projectName={board?.projectName || board?.name}
        isOpen={detailsOpen}
        showSuccessBanner={showSubtaskCreatedBanner}
        justUpdated={Boolean(justUpdatedTaskId && activeTask && justUpdatedTaskId === activeTask.id)}
        blockedError={
          incompleteSubtasksError && activeTask && incompleteSubtasksError.taskId === activeTask.id
            ? incompleteSubtasksError
            : null
        }
        onClose={() => {
          setSelectedTaskId(null);
          setDismissedInitialTaskId(initialSelectedTaskId || null);
          setDetailSnapshot(null);
          setShowSubtaskCreatedBanner(false);
          setJustUpdatedTaskId(null);
          if (onClearIncompleteSubtasksError) {
            onClearIncompleteSubtasksError();
          }
        }}
        onMarkComplete={async (taskId) => {
          const doneCol = board?.columns.find((c) => c.category === ColumnCategory.Done);
          if (!doneCol || !onMoveTask) return false;
          return await onMoveTask(taskId, doneCol.id);
        }}
        onMoveSubtask={onMoveTask && ((taskId, columnId) =>
          onMoveTask(taskId, columnId, detailTasks.find((t) => t.id === taskId)))}
        onMoveTask={onMoveTask}
        onAddSubtask={handleOpenAddSubtask}
        onEdit={() => {
          if (activeTask) {
            setSelectedTaskForEdit(activeTask);
            setIsEditModalOpen(true);
          }
        }}
        onManageSchedule={() => {
          if (activeTask) {
            setSelectedTaskForSchedule(activeTask);
            setIsScheduleModalOpen(true);
          }
        }}
        onManageDependencies={() => {
          if (activeTask) {
            setSelectedTaskForDependencies(activeTask);
            setIsDependenciesModalOpen(true);
          }
        }}
        onChangeAssignee={() => {
          if (activeTask) {
            setSelectedTaskForAssignee(activeTask);
            setIsAssigneeModalOpen(true);
          }
        }}
        onClearBlockedError={onClearIncompleteSubtasksError}
        columns={board?.columns ?? []}
        members={board?.members}
        userRole={board?.userRole}
      />

      <TaskDependenciesModal
        task={activeDependenciesTask}
        allTasks={tasks}
        projectName={board?.projectName || board?.name}
        isOpen={isDependenciesModalOpen}
        onClose={() => {
          setIsDependenciesModalOpen(false);
          setSelectedTaskForDependencies(null);
        }}
        onAddDependency={async (blockingTaskId, blockedTaskId) => {
          if (!onAddDependency) return false;
          return await onAddDependency(blockingTaskId, blockedTaskId);
        }}
        onSearchTasks={onSearchTasks}
      />

      <CreateSubtaskModal
        parentTask={parentTaskForSubtask}
        projectName={board?.projectName || board?.name}
        isOpen={Boolean(parentTaskForSubtask)}
        onClose={() => setParentTaskForSubtask(null)}
        onSubmit={handleSubtaskSubmit}
      />

      {selectedTaskForEdit && (
        <EditTaskModal
          task={selectedTaskForEdit}
          projectName={board?.projectName || board?.name}
          isOpen={isEditModalOpen}
          userRole={board?.userRole}
          onClose={() => {
            setIsEditModalOpen(false);
            setSelectedTaskForEdit(null);
          }}
          onSubmit={async (input) => {
            if (!onUpdateTask) return false;
            return await onUpdateTask(input);
          }}
          onSuccess={(updatedTask) => {
            setSelectedTaskForEdit(null);
            setSelectedTaskId(updatedTask.id);
            setJustUpdatedTaskId(updatedTask.id);
            setIsEditModalOpen(false);
          }}
          onChangeAssignee={(taskToAssign) => {
            setSelectedTaskForAssignee(taskToAssign);
            setIsAssigneeModalOpen(true);
          }}
        />
      )}

      {activeScheduleTask && (
        <TaskScheduleModal
          task={activeScheduleTask}
          projectName={board?.projectName || board?.name}
          boardName={board?.name}
          userRole={board?.userRole}
          isOpen={isScheduleModalOpen}
          onClose={() => {
            setIsScheduleModalOpen(false);
            setSelectedTaskForSchedule(null);
          }}
          onSubmit={async (input) => {
            if (!onUpdateTask) return false;
            return await onUpdateTask(input);
          }}
          onSuccess={(updatedTask) => {
            setSelectedTaskForSchedule(updatedTask);
            setSelectedTaskId(updatedTask.id);
            setJustUpdatedTaskId(updatedTask.id);
          }}
        />
      )}

      <TaskAssigneeModal
        task={activeAssigneeTask}
        members={board?.members}
        projectName={board?.projectName || board?.name}
        userRole={board?.userRole}
        isOpen={isAssigneeModalOpen}
        initialPickerMode={true}
        onClose={() => {
          setIsAssigneeModalOpen(false);
          setSelectedTaskForAssignee(null);
        }}
        onAssign={async (taskId, userId) => {
          if (!onAssignTask) return false;
          return await onAssignTask(taskId, userId);
        }}
        onUnassign={async (taskId, userId) => {
          if (!onUnassignTask) return false;
          return await onUnassignTask(taskId, userId);
        }}
      />

      <BlockedTaskStartModal
        failure={blockedStartError || null}
        isOpen={Boolean(blockedStartError)}
        allTasks={tasks}
        rollbackBanner={moveRevertedBanner}
        onClose={() => {
          if (onClearBlockedStartError) {
            onClearBlockedStartError();
          }
        }}
        onRecheck={async (taskId) => {
          if (onRecheckBlockers) {
            return await onRecheckBlockers(taskId);
          }
          return [];
        }}
        onStartTask={async (taskId, targetColumnId) => {
          if (onStartBlockedTask) {
            return await onStartBlockedTask(taskId, targetColumnId);
          }
          if (onMoveTask && targetColumnId) {
            return await onMoveTask(taskId, targetColumnId);
          }
          return false;
        }}
      />
    </div>
  );
}
