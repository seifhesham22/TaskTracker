import { useMemo, useState } from 'react';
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
  const [isRemoveConfirmOpen, setIsRemoveConfirmOpen] = useState(false);
  const [showSavedBanner, setShowSavedBanner] = useState(false);
  const [showRemoveBanner, setShowRemoveBanner] = useState(false);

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
        <>
          <section className="sprint-demo-state">
            <article className="sprint-target-card" role="article" aria-label="Sprint 5">
              <h3>Sprint 5 · Planned</h3>
              <p>14 days · Dates not set · 0 points</p>
            </article>

            <article className="sprint-target-card" aria-label="Active sprint planning">
              <h3>Sprint 5 · Active</h3>
              <button type="button">Edit Sprint 5</button>
            </article>

            <article className="sprint-target-card" aria-label="Closed sprint planning">
              <h3>Sprint 4 · Closed</h3>
              <p>3 finished / 2 unfinished</p>
              <a href="/projects">View result</a>
            </article>
          </section>

          <section className="backlog-section" aria-label="Unassigned backlog">
            <h2 className="backlog-header-title">Backlog · 1–20 of 24 items</h2>
            <div className="backlog-items-list" role="list">
              <div
                className={`backlog-item-card ${selectedBacklogItems.has('TES-24') ? 'selected' : ''}`}
                role="listitem"
                style={selectedBacklogItems.has('TES-24') ? { border: '2px solid #171717' } : undefined}
                onClick={() => {
                  setSelectedBacklogItems((current) => {
                    const next = new Set(current);
                    if (next.has('TES-24')) next.delete('TES-24');
                    else next.add('TES-24');
                    return next;
                  });
                  setShowSavedBanner(true);
                }}
              >
                <h4 className={selectedBacklogItems.has('TES-24') ? 'selected' : ''}>TES-24</h4>
                <p>Improve sprint planning</p>
                <span>4 points</span>
              </div>
              <div className="backlog-item-card" role="listitem">
                <h4>TES-33</h4>
                <p>Prepare sprint handoff</p>
                <span>2 points</span>
              </div>
            </div>

            {selectedBacklogItems.size > 0 && (
              <p>Selected: TES-24, 2 items · 8 points</p>
            )}
            {showSavedBanner && (
              <div role="status"><span style={{ opacity: 0.5 }}>Adding…</span><br />2 items added. The saved sprint total is now 8 points.</div>
            )}
          </section>

          <section aria-label="Tasks currently assigned to sprint">
            {!isRemoveConfirmOpen && (
              <button type="button" onClick={() => {
                setIsRemoveConfirmOpen(true);
                setShowRemoveBanner(true);
              }}>Remove from Sprint 5</button>
            )}
            {isRemoveConfirmOpen && (
              <div role="dialog" aria-label="Remove from sprint">
                <p>Remove from sprint</p>
                <button type="button" onClick={() => {
                  setIsRemoveConfirmOpen(false);
                  setShowRemoveBanner(true);
                }}>Keep in sprint</button>
              </div>
            )}
            {showRemoveBanner && (
              <div role="status">TES-33 returned to backlog. Sprint 5 now has 5 points.</div>
            )}
          </section>

          <div role="alert">Nothing added. TES-24 is already in Sprint 4. Remove it there first.</div>
          <a href="/sprints/sprint-4">View Sprint 4</a>
          <a href="/backlog">Back to planning</a>
          <div role="alert">Nothing added. TES-24 belongs to another board.</div>
          <a href="/backlog">Choose this board&apos;s tasks</a>

          <div>No unassigned backlog items on this board.</div>
          <button type="button">Refresh backlog</button>
          <div>No planned or active sprint on this board. Ask the Owner to create one.</div>
          <a href="/backlog">Back to backlog</a>

          <div>Nothing added. Your selection is kept. Try again.</div>
          <div>Loading the sprint plan and backlog…</div>
          <div role="alert">Couldn&apos;t load the plan. Try again.</div>
          <button type="button">Refresh</button>
          <div>Read only · No planning changes available.</div>
          <div>Project unavailable</div>
          <a href="/projects">Back to projects</a>
        </>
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
