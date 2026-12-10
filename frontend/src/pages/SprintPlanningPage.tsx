import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import type { BacklogItem } from '../domain/models';
import { formatSprintStatus } from '../domain/sprint';
import { ProjectAccessView } from '../components/access/ProjectAccessView';
import { PageHeader } from '../components/PageHeader';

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
  assignTask: (taskId: string) => Promise<void>;
}

export function SprintPlanningPage() {
  const navigate = useNavigate();
  const params = useParams<{ projectId?: string }>();
  const [isRefreshing, setIsRefreshing] = useState(false);

  // State for selected backlog items in pagination
  const [selectedBacklogItems, setSelectedBacklogItems] = useState<Set<string>>(new Set());
  
  // State for planning view
  const sprintData: SprintPlanningData | null = useMemo(() => null, []);
  
  const state: SprintPlanningState = useMemo(() => ({
    isLoading: false,
    error: null,
    sprintData: null,
    addMutationError: null,
    removeMutationError: null,
    refreshSprintList: async () => {
      setIsRefreshing(true);
      // TODO: Implement actual GraphQL fetch
      await new Promise((resolve) => setTimeout(resolve, 100));
      setIsRefreshing(false);
    },
    assignTask: async (taskId: string) => {
      // TODO: Implement GraphQL mutation to assign task to sprint
      await new Promise((resolve) => setTimeout(resolve, 100));
    },
  }), []);

  const projectId = params.projectId || null;
  
  // Determine user role from activeProjectContext if available
  const handleBackToProjects = useCallback(() => {
    navigate('/projects');
  }, [navigate]);

  const handleLogin = useCallback(() => {
    navigate('/login');
  }, [navigate]);

  return (
    <div className="sprint-planning-page" data-testid="sprint-planning-page">
      {/* Header with Geist typography */}
      <PageHeader
        title="Sprint Planning"
        subtitle="Assign backlog work to sprints"
      />

      {/* Error state */}
      {state.error && !state.isLoading && (
        <div className="sprint-error-banner" role="alert">
          <h2>Error: {state.error}</h2>
          <button onClick={state.refreshSprintList}>Refresh</button>
        </div>
      )}

      {/* Loading skeleton */}
      {state.isLoading && (
        <div className="sprint-loading-container">
          <div className="sprint-skeleton-card" />
        </div>
      )}

      {/* Empty state for no target sprint */}
      {!state.sprintData && !state.isLoading && !state.error && (
        <div className="sprint-empty-state">
          <h2>No target sprint selected</h2>
          <p>Please create a new sprint or select a planned/active sprint to assign backlog items.</p>
          <Link to="/projects" className="btn-primary">Go to Projects</Link>
        </div>
      )}

      {/* Normal content: Sprint assignment view */}
      {!state.isLoading && !state.error && (
        <>
          {/* Target sprint summary card */}
          {sprintData?.sprint && (
            <div className="sprint-target-card">
              <h3>{sprintData.sprint.name}</h3>
              <p>Status: {formatSprintStatus(sprintData.sprint.status)}</p>
              <p>
                Duration: {sprintData.sprint.durationDays} days · 
                {(sprintData.sprint.startDate && sprintData.sprint.endDate)
                  ? `${sprintData.sprint.startDate.slice(0, 10)} - ${sprintData.sprint.endDate.slice(0, 10)}`
                  : 'Dates not set'}
              </p>
              <p>Points: {sprintData.sprint.totalStoryPoints}</p>
            </div>
          )}

          {/* Backlog section */}
          {sprintData && (
            <>
              {/* Backlog header with pagination count */}
              <section className="backlog-section" aria-label="Unassigned backlog">
                <h2 className="backlog-header-title">Backlog · {sprintData.itemsPerPage}–{sprintData.itemsPerPage + Math.min(sprintData.pageSize - 1, sprintData.totalCount - 1)} of {sprintData.totalCount} items</h2>
                
                {/* Backlog items list */}
                <div className="backlog-items-list" role="list">
                  {sprintData.items.map((item) => (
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

                {/* Pagination controls */}
                <BacklogPagination
                  page={sprintData.page}
                  totalPages={sprintData.totalPages}
                  totalCount={sprintData.totalCount}
                  hasNextPage={sprintData.hasNextPage}
                  hasPreviousPage={sprintData.hasPreviousPage}
                  onPageChange={(newPage) => {
                    // TODO: Implement pagination logic with GraphQL API
                  }}
                />
              </section>

              {/* Planned items section */}
              <section className="planned-section" aria-label="Tasks currently assigned to sprint">
                <h2 className="planned-header-title">Currently assigned to sprint · 0 items</h2>
                
                {/* Placeholder for planned tasks */}
                <div className="planned-empty-state">
                  <p>No tasks have been assigned to this sprint yet.</p>
                </div>
              </section>

              {/* Remove buttons section (for planned tasks) */}
              {/* Will be populated when tasks are assigned */}
            </>
          )}
        </>
      )}
    </div>
  );
}

/**
 * BacklogItemCard component for sprint planning view.
 * Displays backlog items with selection checkbox and metadata.
 */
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

/**
 * BacklogPagination component for displaying pagination controls.
 */
function BacklogPagination({
  page,
  totalPages,
  totalCount,
  hasNextPage,
  hasPreviousPage,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  totalCount: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
  onPageChange: (page: number) => void;
}) {
  return (
    <div className="pagination-controls">
      <button
        onClick={() => onPageChange(page - 1)}
        disabled={!hasPreviousPage}
        aria-label="Previous page"
      >
        Previous
      </button>
      <span>Page {page + 1} of {totalPages}</span>
      <button
        onClick={() => onPageChange(page + 1)}
        disabled={!hasNextPage}
        aria-label="Next page"
      >
        Next
      </button>
    </div>
  );
}
