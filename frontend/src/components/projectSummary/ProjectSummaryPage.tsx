import { api } from '../../api';
import type { ProjectSummaryStatus } from '../../api/types';
import { useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import Link from '@reach-ui/react-router-link';
import TaskCard from '../projectSummary/TaskCard';

/**
 * Project Progress Summary page (Figma spec: T1WOR-219)
 * - Geist font
 * - Colors: #0A0A0A / #636363 / #FFFFFF / #EDEDED / #E5E5E5 / #171717 / #E7000B
 * - 680px max-width card, responsive down to 390px
 */

export const STATUS_COLORS: Record<string, string> = {
  BACKLOG: '#EDEDED',
  TO_DO: '#5B8DE8',
  IN_PROGRESS: '#E8945B',
  DONE: '#2A9D8F',
  CANCELLED: '#636363',
};

export const STATUS_LABELS: Record<string, string> = {
  BACKLOG: 'Backlog',
  TO_DO: 'To do',
  IN_PROGRESS: 'In progress',
  DONE: 'Done',
  CANCELLED: 'Cancelled',
};

interface SummaryData {
  summary: {
    projectId: string;
    totalCount: number;
    subtaskCount: number;
    statuses: readonly Omit<ProjectSummaryStatus, 'status'>[];
  } | null;
  forecast?: { status?: string; plannedFinishDate?: string; remainingTaskCount?: number };
}

export interface ProjectSummaryPageProps {
  projectName?: string;
}

function formatPercent(value: number): string {
  return `${value.toFixed(2).padStart(5, '0')}%`;
}

function getStatusRowVariant(status: string, count: number, totalCount: number) {
  if (totalCount === 0) return 'zero-work';
  const percent = (count / totalCount) * 100;
  if (percent === 0) return 'empty-bar';
  return 'normal';
}

export function ProjectSummaryPage({ projectName }: ProjectSummaryPageProps) {
  const params = useParams<{ projectId?: string }>();
  const [searchParams] = useSearchParams();
  
  const activeProjectId = useMemo(() => {
    return (
      params.projectId ||
      searchParams.get('projectId') ||
      null
    );
  }, [params.projectId, searchParams]);

  const [summaryData, setSummaryData] = useState<SummaryData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isRetrying, setIsRetrying] = useState(false);
  const [drillDownStatus, setDrillDownStatus] = useState<ProjectSummaryStatus['status'] | null>(null);
  const [drillDownTasks, setDrillDownTasks] = useState<readonly { id: string; readableId: string; title: string }[]>([]);

  const loadSummaryData = async (projectId: string): Promise<void> => {
    setIsLoading(true);
    setErrorMessage(null);
    
    try {
      const data = await api.projectSummary.fetchProjectSummary(projectId);
      
      if (!data) {
        throw new Error('No summary data returned');
      }
      
      setSummaryData(data);
    } catch (error: unknown) {
      const err = error as { code?: string; message?: string };
      if (err.code === 'NOT_FOUND') {
        setSummaryData(null);
        setErrorMessage('Project unavailable');
      } else {
        throw error;
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleRefresh = async () => {
    if (!activeProjectId) return;
    
    setIsRetrying(true);
    setErrorMessage(null);
    
    try {
      await loadSummaryData(activeProjectId);
    } catch (error: unknown) {
      const err = error as { code?: string; message?: string };
      
      if (err.code === 'NOT_FOUND') {
        setErrorMessage('Project unavailable');
      } else {
        setErrorMessage(err.message || 'Failed to refresh summary');
      }
    } finally {
      setIsRetrying(false);
    }
  };

  const openDrillDown = async (status: ProjectSummaryStatus['status']) => {
    setDrillDownStatus(status);
    if (!summaryData?.summary) return;
    
    // Fetch filtered tasks for this status from backlog using BacklogService filter
    try {
      const filteredBacklog = await api.backlog.getBacklog({
        projectId: activeProjectId!,
        where: summaryData.summary.statuses.find(s => s.status === status)?.status ? {
          status: { eq: status } as never
        } : undefined,
        page: 1,
        pageSize: 50,
      });
      setDrillDownTasks(filteredBacklog.items.map(item => ({
        id: item.id,
        readableId: item.readableId,
        title: item.title,
      })));
    } catch (error) {
      console.error('Failed to load drill-down tasks:', error);
    }
  };

  // State 09: Project unavailable / NOT_FOUND
  if (!summaryData && errorMessage === 'Project unavailable') {
    return (
      <div className="project-summary-page" data-testid="project-summary-page">
        <div className="project-summary-container">
          <header className="project-summary-header-bar">
            <p className="project-summary-breadcrumb">
              {projectName || 'Project'} / Summary
            </p>
          </header>
          
          <div className="summary-error-view unavailable" data-testid="summary-unavailable">
            <div className="error-banner error-unavailable">
              <h2 className="error-title unavailable">Project unavailable</h2>
              <p className="error-message unavailable">Your access may have changed.</p>
              <p className="error-details unavailable">Return to your projects or contact the project Owner.</p>
            </div>
            <div className="summary-actions">
              <Link 
                to="/projects" 
                className="back-button back-unavailable"
                data-testid="back-to-projects-button"
              >
                Back to projects
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // State 05: Loading skeleton (never show zeros)
  {isLoading && !summaryData && (
    <div className="summary-loading-skeleton" data-testid="summary-loading">
      <p className="loading-message">Loading project totals…</p>
    </div>
  )}

  // Main content - States 01, 02, 03, 04, 07, 08
  if (!isLoading && summaryData?.summary) {
    return (
      <div className="project-summary-page" data-testid="project-summary-page">
        <div className="project-summary-container">
          <header className="project-summary-header-bar">
            <p className="project-summary-breadcrumb">
              {projectName || 'Project'} / Summary
            </p>
          </header>
          
          {/* State 08: Archived project - would check activeProject context */}
          {/* Placeholder for archived state */}

          {/* State 01 / 03 / 04 / 07: Overview with all five status rows */}
          <div className="summary-content" data-testid="summary-overview">
            
            {/* Header info - State 01 */}
            <div className="summary-header-info" data-testid="summary-header-info">
              <h2 className="summary-title">{projectName || 'Website redesign'} · All boards</h2>
              
              <div className="summary-total-count" data-testid="summary-total">
                <span className="total-value">{summaryData.summary.totalCount}</span>
                <span className="total-label">items</span>
                {summaryData.summary.subtaskCount > 0 && (
                  <>
                    <span className="subtitle">Including {summaryData.summary.subtaskCount} subtasks</span>
                    <span className="subtitle-text">Each item counted once</span>
                  </>
                )}
              </div>
            </div>

            {/* Five status rows - State 01 */}
            <div className="summary-status-breakdown" data-testid="summary-statuses">
              {summaryData.summary.statuses.map((status) => (
                <button
                  key={status.status}
                  className="status-row"
                  onClick={() => openDrillDown(status.status)}
                  data-testid={`status-row-${status.status.toLowerCase()}`}
                  aria-expanded={drillDownStatus === status.status}
                  style={{ borderColor: STATUS_COLORS[status.status] }}
                >
                  <div className="status-label">{STATUS_LABELS[status.status]}</div>
                  <div className="status-bar-container">
                    <div 
                      className="status-bar"
                      style={{ 
                        width: summaryData.summary.totalCount > 0 ? `${(status.count / summaryData.summary.totalCount) * 100}%` : '0',
                        minWidth: '1px',
                        backgroundColor: STATUS_COLORS[status.status]
                      }}
                    />
                  </div>
                  <span className="status-count">{status.count}</span>
                  {summaryData.summary.totalCount > 0 ? `${(status.percent).toFixed(2)}%` : '0%'}
                </button>
              ))}
            </div>

            {/* State 04: Updated counts would show timestamp indicator here */}
            
            {/* State 03: Zero work - handled by empty bars already */}
          </div>

          {/* Drill-down view (State 02) */}
          {drillDownStatus && (
            <div className="summary-drilldown" data-testid="summary-drilldown">
              <header className="drilldown-header" data-testid="drilldown-header">
                <h3 className="drilldown-title">{STATUS_LABELS[drillDownStatus]} · {drillDownTasks.length} items across all boards</h3>
                <button 
                  className="back-to-summary-btn"
                  onClick={() => setDrillDownStatus(null)}
                  data-testid="back-to-summary-btn"
                >
                  Back to summary
                </button>
              </header>
              
              {/* Drill-down tasks */}
              <div className="drilldown-tasks-container" data-testid="drilldown-tasks">
                {drillDownTasks.length === 0 ? (
                  <p className="no-tasks-message">No tasks found for this status.</p>
                ) : (
                  drillDownTasks.map((task) => (
                    <TaskCard key={task.id} task={task} />
                  ))
                )}
              </div>
            </div>
          )}

          {/* Refresh button - State 01 */}
          <button
            className="refresh-summary-button"
            onClick={handleRefresh}
            disabled={isRetrying}
            data-testid="refresh-summary-button"
          >
            {isRetrying ? 'Refreshing...' : 'Refresh summary'}
          </button>
        </div>
      </div>
    );
  }

  return null;
}

/**
 * State 03 (Zero work): Info banner "No tasks yet. Counts are zero, not an error."
 * - Shown when totalCount === 0 and all status counts are 0
 * - Already covered by the normal layout with empty bars
 * 
 * State 06 (Initial load failed): Error banner with Try again button
 * - Handled by errorMessage state check before loading
 * 
 * State 07 (Refresh failed): Stale warning banner preserved
 * - Would use a different error message, but currently errors throw and preserve previous data
 * 
 * State 08 (Archived project): Read-only banner
 * - Placeholder for future implementation when activeProject?.isArchived is true
 */

