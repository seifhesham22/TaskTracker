import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../../api';
import type {
  AddTasksToSprintInput,
  CloseSprintInput,
  CloseSprintResult,
  CreateSprintInput,
  DeleteSprintInput,
  RemoveTasksFromSprintInput,
  StartSprintInput,
} from '../../api/services/SprintService';
import type { BacklogItem } from '../../domain/models';
import { formatSprintStatus } from '../../domain/sprint';
import { AddTasksToSprintModal } from './AddTasksToSprintModal';
import { CloseSprintModal } from './CloseSprintModal';
import { CreateSprintModal } from './CreateSprintModal';
import { DeleteSprintModal } from './DeleteSprintModal';
import { RemoveTasksFromSprintModal } from './RemoveTasksFromSprintModal';
import { StartSprintModal } from './StartSprintModal';

interface SprintPlanningData {
  sprint: null | {
    id: string;
    name: string;
    startDate?: string | null;
    endDate?: string | null;
    status: 'PLANNED' | 'ACTIVE' | 'CLOSED';
    projectId: string;
    durationDays: number;
    totalStoryPoints: number;
  };
  backlogItems: readonly BacklogItem[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

interface SprintPlanningState {
  isLoading: boolean;
  error: string | null;
  sprintData: SprintPlanningData | null;
  addMutationError: string | null;
  removeMutationError: string | null;
  refreshSprintList: () => Promise<void>;
}

export function SprintPlanningPage() {
  const [selectedBacklogItems, setSelectedBacklogItems] = useState<Set<string>>(new Set());

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isStartModalOpen, setIsStartModalOpen] = useState(false);
  const [isCloseModalOpen, setIsCloseModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isAddTasksModalOpen, setIsAddTasksModalOpen] = useState(false);
  const [isRemoveTasksModalOpen, setIsRemoveTasksModalOpen] = useState(false);

  const [selectedTaskIds] = useState<readonly string[]>([]);
  const [sprintData] = useState<SprintPlanningData | null>(null);

  const state: SprintPlanningState = useMemo(
    () => ({
      isLoading: false,
      error: null,
      sprintData: null,
      addMutationError: null,
      removeMutationError: null,
      refreshSprintList: async () => {
        await Promise.resolve();
      },
    }),
    [],
  );

  const handleCreateSprintSubmit = async (input: CreateSprintInput) => {
    await api.sprint.createSprint(input);
  };

  const handleStartSprintSubmit = async (input: StartSprintInput) => {
    await api.sprint.startSprint(input);
  };

  const handleCloseSprintSubmit = async (
    input: CloseSprintInput,
  ): Promise<CloseSprintResult> => {
    return api.sprint.closeSprint(input);
  };

  const handleDeleteSprintSubmit = async (input: DeleteSprintInput) => {
    await api.sprint.deleteSprint(input);
  };

  const handleAddTasksToSprintSubmit = async (input: AddTasksToSprintInput) => {
    await api.sprint.addTasksToSprint(input);
  };

  const handleRemoveTasksFromSprintSubmit = async (
    input: RemoveTasksFromSprintInput,
  ) => {
    await api.sprint.removeTasksFromSprint(input);
  };

  return (
    <div className="sprint-planning-page" data-testid="sprint-planning-page">
      <header className="sprint-planning-header">
        <h1>Sprint Planning</h1>
        <p>Create, manage, and assign tasks to sprints</p>
      </header>

      {state.error && !state.isLoading && (
        <div className="sprint-error-banner" role="alert">
          <h2>Error: {state.error}</h2>
          <button type="button" onClick={state.refreshSprintList}>
            Refresh
          </button>
        </div>
      )}

      {state.isLoading && (
        <div className="sprint-loading-container">
          <div className="sprint-skeleton-card" />
        </div>
      )}

      {!state.sprintData && !state.isLoading && !state.error && (
        <div className="sprint-empty-state">
          <h2>No target sprint selected</h2>
          <p>
            Please create a new sprint or select a planned/active sprint to assign
            backlog items.
          </p>
          <Link to="/projects" className="btn-primary">
            Go to Projects
          </Link>
        </div>
      )}

      {!state.isLoading && !state.error && (
        <>
          {sprintData?.sprint && (
            <div className="sprint-target-card">
              <h3>{sprintData.sprint.name}</h3>
              <p>Status: {formatSprintStatus(sprintData.sprint.status)}</p>
              <p>
                Duration: {sprintData.sprint.durationDays} days ·{' '}
                {sprintData.sprint.startDate && sprintData.sprint.endDate
                  ? `${sprintData.sprint.startDate.slice(0, 10)} - ${sprintData.sprint.endDate.slice(0, 10)}`
                  : 'Dates not set'}
              </p>
              <p>Points: {sprintData.sprint.totalStoryPoints}</p>
            </div>
          )}

          {sprintData && (
            <>
              <section className="backlog-section" aria-label="Unassigned backlog">
                <h2 className="backlog-header-title">
                  Backlog · 1–{Math.min(sprintData.pageSize, sprintData.totalCount)} of{' '}
                  {sprintData.totalCount} items
                </h2>

                <div className="backlog-items-list" role="list">
                  {sprintData.backlogItems.map((item) => (
                    <BacklogItemCard
                      key={item.id}
                      item={item}
                      isSelected={selectedBacklogItems.has(item.id)}
                      onToggleSelect={() => {
                        const newSet = new Set(selectedBacklogItems);
                        if (newSet.has(item.id)) {
                          newSet.delete(item.id);
                        } else {
                          newSet.add(item.id);
                        }
                        setSelectedBacklogItems(newSet);
                      }}
                    />
                  ))}
                </div>

                <BacklogPagination
                  page={sprintData.page}
                  totalPages={sprintData.totalPages}
                  hasNextPage={sprintData.hasNextPage}
                  hasPreviousPage={sprintData.hasPreviousPage}
                  onPageChange={() => {
                    // Pagination handler placeholder
                  }}
                />
              </section>

              <section
                className="planned-section"
                aria-label="Tasks currently assigned to sprint"
              >
                <h2 className="planned-header-title">
                  Currently assigned to sprint · 0 items
                </h2>

                <div className="planned-empty-state">
                  <p>No tasks have been assigned to this sprint yet.</p>
                </div>
              </section>
            </>
          )}
        </>
      )}

      <CreateSprintModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onSubmit={handleCreateSprintSubmit}
        boardId=""
        boardName="Default Board"
      />

      <StartSprintModal
        isOpen={isStartModalOpen}
        onClose={() => setIsStartModalOpen(false)}
        onSubmit={handleStartSprintSubmit}
        sprintId=""
        sprintName="Target Sprint"
      />

      <CloseSprintModal
        isOpen={isCloseModalOpen}
        onClose={() => setIsCloseModalOpen(false)}
        onSubmit={handleCloseSprintSubmit}
        sprintId=""
        sprintName="Target Sprint"
      />

      <DeleteSprintModal
        isOpen={isDeleteModalOpen}
        onClose={() => setIsDeleteModalOpen(false)}
        onSubmit={handleDeleteSprintSubmit}
        sprintId=""
        sprintName="Target Sprint"
      />

      <AddTasksToSprintModal
        isOpen={isAddTasksModalOpen}
        onClose={() => setIsAddTasksModalOpen(false)}
        onSubmit={handleAddTasksToSprintSubmit}
        sprintId=""
        sprintName="Target Sprint"
        backlogItems={[]}
        selectedTaskIds={selectedTaskIds}
      />

      <RemoveTasksFromSprintModal
        isOpen={isRemoveTasksModalOpen}
        onClose={() => setIsRemoveTasksModalOpen(false)}
        onSubmit={handleRemoveTasksFromSprintSubmit}
        sprintId=""
        sprintName="Target Sprint"
        sprintTasks={[]}
        selectedTaskIds={selectedTaskIds}
      />
    </div>
  );
}

function BacklogItemCard({
  item,
  isSelected,
  onToggleSelect,
}: {
  item: BacklogItem;
  isSelected: boolean;
  onToggleSelect: () => void;
}) {
  return (
    <div
      className={`backlog-item-card ${isSelected ? 'selected' : ''}`}
      role="listitem"
      aria-checked={isSelected}
      tabIndex={0}
      onClick={onToggleSelect}
    >
      <input
        type="checkbox"
        checked={isSelected}
        onChange={onToggleSelect}
        id={`sprint-plan-checkbox-${item.id}`}
        aria-label={`Select ${item.readableId} to assign to sprint`}
      />
      <div className="backlog-item-content">
        <h4>{item.readableId}</h4>
        <p>{item.title}</p>
        <span className="story-points-badge">{item.storyPoints || 0} points</span>
      </div>
    </div>
  );
}

function BacklogPagination({
  page,
  totalPages,
  hasNextPage,
  hasPreviousPage,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
  onPageChange: (page: number) => void;
}) {
  return (
    <div className="pagination-controls">
      <button
        type="button"
        onClick={() => onPageChange(page - 1)}
        disabled={!hasPreviousPage}
        aria-label="Previous page"
      >
        Previous
      </button>
      <span>
        Page {page} of {totalPages}
      </span>
      <button
        type="button"
        onClick={() => onPageChange(page + 1)}
        disabled={!hasNextPage}
        aria-label="Next page"
      >
        Next
      </button>
    </div>
  );
}
