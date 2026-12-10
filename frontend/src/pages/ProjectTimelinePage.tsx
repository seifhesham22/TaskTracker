import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useAuth } from '../auth/useAuth';
import { ProjectAccessView } from '../components/access/ProjectAccessView';
import { GanttTaskDrillDownCard } from '../components/timeline/GanttTaskDrillDownCard';
import { GanttTimelineGrid } from '../components/timeline/GanttTimelineGrid';
import { GanttTimelineSkeleton } from '../components/timeline/GanttTimelineSkeleton';
import { GanttUndatedTasksView } from '../components/timeline/GanttUndatedTasksView';
import '../components/timeline/GanttTimeline.css';
import { useActiveProject } from '../context/activeProjectContextDef';
import {
  GANTT_TIMELINE_COPY,
  type GanttScale,
  GanttTimelineDomain,
} from '../domain/ganttTimeline';
import type { TaskItem } from '../domain/models';
import { useProjectSchedule } from '../hooks/useProjectSchedule';
import { useProjects } from '../hooks/useProjects';

type TimelineViewMode = 'timeline' | 'drilldown' | 'undated';

const COMPACT_BREAKPOINT_PX = 640;

export function ProjectTimelinePage() {
  const navigate = useNavigate();
  const params = useParams<{ projectId?: string }>();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const {
    activeProjectId: contextProjectId,
    activeBoardId,
    setActiveProject,
  } = useActiveProject();
  const { projects } = useProjects(user?.id);

  const activeProjectId = useMemo(() => {
    return (
      params.projectId ||
      searchParams.get('projectId') ||
      contextProjectId ||
      projects[0]?.id ||
      null
    );
  }, [params.projectId, searchParams, contextProjectId, projects]);

  const activeProject = useMemo(() => {
    if (!activeProjectId) return null;
    return projects.find((p) => p.id === activeProjectId) || null;
  }, [activeProjectId, projects]);

  useEffect(() => {
    if (activeProjectId) {
      const boardId =
        activeProject?.boards && activeProject.boards.length > 0
          ? activeProject.boards[0].id
          : activeBoardId || null;
      setActiveProject(activeProjectId, boardId, activeProject?.name || null);
    }
  }, [activeProjectId, activeProject, activeBoardId, setActiveProject]);

  const {
    data,
    isLoading,
    isRefreshing,
    error,
    accessState,
    refreshedBanner,
    reload,
    dismissRefreshedBanner,
  } = useProjectSchedule({
    projectId: activeProjectId,
    initialRefreshedBanner: searchParams.get('refreshed') === 'true',
  });

  const [scale, setScale] = useState<GanttScale>('days');
  const [windowStartOverride, setWindowStartOverride] = useState<{
    readonly projectId: string | null;
    readonly dateKey: string;
  } | null>(null);
  const [viewMode, setViewMode] = useState<TimelineViewMode>('timeline');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [isCompactViewport, setIsCompactViewport] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.innerWidth <= COMPACT_BREAKPOINT_PX
      : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleResize = () => {
      setIsCompactViewport(window.innerWidth <= COMPACT_BREAKPOINT_PX);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (viewMode === 'timeline') return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setViewMode('timeline');
        setSelectedTaskId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [viewMode]);

  const projectName = activeProject?.name || 'Project';
  const backToProjectUrl = useMemo(() => {
    if (activeProject?.boards && activeProject.boards.length > 0) {
      return `/boards/${activeProject.boards[0].id}`;
    }
    if (activeProjectId) {
      return `/tasks?projectId=${activeProjectId}`;
    }
    return '/projects';
  }, [activeProject, activeProjectId]);

  const todayKey = GanttTimelineDomain.getLocalTodayKey();

  const classified = useMemo(() => {
    return GanttTimelineDomain.classifyTasks(data?.tasks ?? []);
  }, [data]);

  const defaultWindowStart = useMemo(() => {
    return GanttTimelineDomain.computeInitialWindowStart(
      classified.datedTasks,
      todayKey
    );
  }, [classified.datedTasks, todayKey]);

  const windowStartKey =
    windowStartOverride?.projectId === activeProjectId
      ? windowStartOverride.dateKey
      : defaultWindowStart;

  const columnCount = useMemo(() => {
    if (scale === 'weeks') {
      return isCompactViewport ? 4 : 6;
    }
    return isCompactViewport ? 7 : 14;
  }, [scale, isCompactViewport]);

  const columns = useMemo(() => {
    return GanttTimelineDomain.buildTimelineColumns(
      windowStartKey,
      scale,
      columnCount,
      todayKey
    );
  }, [windowStartKey, scale, columnCount, todayKey]);

  const rows = useMemo(() => {
    return GanttTimelineDomain.buildTimelineRows(
      classified.datedTasks,
      data?.dependencies ?? [],
      windowStartKey,
      scale,
      columnCount
    );
  }, [
    classified.datedTasks,
    data?.dependencies,
    windowStartKey,
    scale,
    columnCount,
  ]);

  const arrows = useMemo(() => {
    return GanttTimelineDomain.buildDependencyArrows(
      rows,
      data?.dependencies ?? []
    );
  }, [rows, data?.dependencies]);

  const windowRangeLabel = useMemo(() => {
    return GanttTimelineDomain.formatWindowRangeLabel(columns);
  }, [columns]);

  const selectedTask = useMemo(() => {
    if (!selectedTaskId || !data) return null;
    return data.tasks.find((t) => t.id === selectedTaskId) ?? null;
  }, [selectedTaskId, data]);

  const selectedTaskPrerequisites = useMemo(() => {
    if (!selectedTask || !data) return [];
    return GanttTimelineDomain.getPrerequisitesForTask(
      selectedTask.id,
      data.tasks,
      data.dependencies
    );
  }, [selectedTask, data]);

  const handleShiftWindow = useCallback(
    (direction: -1 | 1) => {
      const nextKey = GanttTimelineDomain.shiftWindowStart(
        windowStartKey,
        scale,
        direction
      );
      setWindowStartOverride({ projectId: activeProjectId, dateKey: nextKey });
    },
    [windowStartKey, scale, activeProjectId]
  );

  const handleJumpToday = useCallback(() => {
    const target = GanttTimelineDomain.addDays(
      GanttTimelineDomain.getLocalTodayKey(),
      -1
    );
    setWindowStartOverride({ projectId: activeProjectId, dateKey: target });
  }, [activeProjectId]);

  const handleFocusTaskDate = useCallback(
    (dateKey: string) => {
      const target = GanttTimelineDomain.addDays(dateKey, -2);
      setWindowStartOverride({ projectId: activeProjectId, dateKey: target });
    },
    [activeProjectId]
  );

  const handleSelectTask = useCallback((taskId: string) => {
    setSelectedTaskId(taskId);
    setViewMode('drilldown');
  }, []);

  const handleBackToTimeline = useCallback(() => {
    setSelectedTaskId(null);
    setViewMode('timeline');
  }, []);

  const handleOpenTask = useCallback(
    (task: TaskItem) => {
      const query = new URLSearchParams({
        taskId: task.id,
        from: 'timeline',
      });
      if (activeProjectId) {
        query.set('projectId', activeProjectId);
      }

      if (task.boardId) {
        navigate(`/projects/${activeProjectId}/boards/${task.boardId}?${query.toString()}`);
        return;
      }
      navigate(`/projects/${activeProjectId}/tasks?${query.toString()}`);
    },
    [activeProjectId, navigate]
  );

  if (accessState !== 'permitted') {
    return (
      <div className="gantt-page" data-testid="project-timeline-page">
        <div className="gantt-card-container">
          <ProjectAccessView
            accessState={accessState}
            onRetry={() => reload(false)}
            onBackToProjects={() => navigate('/projects')}
            onLogin={() => navigate('/login')}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="gantt-page" data-testid="project-timeline-page">
      <div className="gantt-card-container">
        {/* State 06: Loading the timeline */}
        {isLoading && <GanttTimelineSkeleton projectName={projectName} />}

        {/* State 08: Initial Load Request Failed */}
        {!isLoading && error && !data && (
          <div
            className="gantt-state-container"
            data-testid="gantt-error-state"
          >
            <header className="gantt-card-header">
              <div className="gantt-header-titles">
                <h1 className="gantt-title">{GANTT_TIMELINE_COPY.title}</h1>
                <p className="gantt-subtitle">
                  {projectName} · Planned schedule
                </p>
              </div>
            </header>

            <div
              className="gantt-error-box"
              role="alert"
              data-testid="gantt-error-box"
            >
              {error}
            </div>

            <div className="gantt-error-actions">
              <button
                type="button"
                className="gantt-btn-primary"
                data-testid="gantt-retry-btn"
                onClick={() => reload(false)}
              >
                {GANTT_TIMELINE_COPY.tryAgain}
              </button>
              <button
                type="button"
                className="gantt-btn-secondary"
                data-testid="gantt-back-project-btn"
                onClick={() => navigate(backToProjectUrl)}
              >
                {GANTT_TIMELINE_COPY.backToProject}
              </button>
            </div>
          </div>
        )}

        {/* Main Content when schedule loaded */}
        {!isLoading && data && (
          <>
            {/* Refresh Error Banner preserving prior loaded state & dates */}
            {error && (
              <div
                className="gantt-error-banner"
                role="alert"
                data-testid="gantt-refresh-error-banner"
              >
                <span>{error}</span>
                <div className="gantt-error-actions">
                  <button
                    type="button"
                    className="gantt-btn-secondary gantt-btn-sm"
                    data-testid="gantt-refresh-retry-btn"
                    onClick={() => reload(true)}
                  >
                    {GANTT_TIMELINE_COPY.tryAgain}
                  </button>
                  <button
                    type="button"
                    className="gantt-btn-secondary gantt-btn-sm"
                    onClick={() => navigate(backToProjectUrl)}
                  >
                    {GANTT_TIMELINE_COPY.backToProject}
                  </button>
                </div>
              </div>
            )}

            {/* State 05: Saved schedule refreshed banner */}
            {refreshedBanner && !error && (
              <div
                className="gantt-status-banner"
                role="status"
                data-testid="gantt-refreshed-banner"
              >
                <span>{GANTT_TIMELINE_COPY.refreshedBanner}</span>
                <button
                  type="button"
                  className="gantt-status-dismiss"
                  onClick={dismissRefreshedBanner}
                  aria-label="Dismiss refreshed notice"
                >
                  ✕
                </button>
              </div>
            )}

            {/* State 03: Task Drill-Down */}
            {viewMode === 'drilldown' && selectedTask ? (
              <GanttTaskDrillDownCard
                projectName={projectName}
                task={selectedTask}
                prerequisites={selectedTaskPrerequisites}
                onSelectPrerequisite={handleSelectTask}
                onOpenTask={handleOpenTask}
                onBack={handleBackToTimeline}
              />
            ) : viewMode === 'undated' ? (
              /* State 04: Undated Tasks */
              <GanttUndatedTasksView
                projectName={projectName}
                tasks={classified.undatedTasks}
                onOpenTask={handleOpenTask}
                onBack={handleBackToTimeline}
              />
            ) : classified.datedTasks.length === 0 ? (
              /* State 07: No scheduled work */
              <div
                className="gantt-state-container"
                data-testid="gantt-empty-state"
              >
                <header className="gantt-card-header">
                  <div className="gantt-header-titles">
                    <h1 className="gantt-title">{GANTT_TIMELINE_COPY.title}</h1>
                    <p className="gantt-subtitle">
                      {projectName} · Planned schedule
                    </p>
                  </div>
                </header>

                <div
                  className="gantt-info-box"
                  data-testid="gantt-empty-scheduled-box"
                >
                  {GANTT_TIMELINE_COPY.emptyScheduled}
                </div>

                <div className="gantt-drilldown-actions">
                  <button
                    type="button"
                    className="gantt-btn-primary"
                    data-testid="gantt-view-tasks-btn"
                    onClick={() => navigate(backToProjectUrl)}
                  >
                    {GANTT_TIMELINE_COPY.viewTasks}
                  </button>
                  {classified.undatedTasks.length > 0 && (
                    <button
                      type="button"
                      className="gantt-btn-secondary"
                      data-testid="gantt-empty-undated-btn"
                      onClick={() => setViewMode('undated')}
                    >
                      {`View undated tasks (${classified.undatedTasks.length})`}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              /* State 01 / 02: Main Timeline View */
              <>
                <header className="gantt-card-header">
                  <div className="gantt-header-titles">
                    <h1 className="gantt-title">{GANTT_TIMELINE_COPY.title}</h1>
                    <p className="gantt-subtitle" data-testid="gantt-range-subtitle">
                      {projectName} · {windowRangeLabel}
                    </p>
                  </div>

                  <div
                    className="gantt-toolbar-actions"
                    role="group"
                    aria-label="Timeline range navigation"
                  >
                    <button
                      type="button"
                      className="gantt-btn-secondary"
                      data-testid="gantt-prev-week-btn"
                      onClick={() => handleShiftWindow(-1)}
                    >
                      {GANTT_TIMELINE_COPY.previousWeek}
                    </button>
                    <button
                      type="button"
                      className="gantt-btn-secondary"
                      data-testid="gantt-today-btn"
                      onClick={handleJumpToday}
                    >
                      {GANTT_TIMELINE_COPY.today}
                    </button>
                    <button
                      type="button"
                      className="gantt-btn-secondary"
                      data-testid="gantt-next-week-btn"
                      onClick={() => handleShiftWindow(1)}
                    >
                      {GANTT_TIMELINE_COPY.nextWeek}
                    </button>
                    <button
                      type="button"
                      className="gantt-btn-secondary"
                      data-testid="gantt-refresh-btn"
                      disabled={isRefreshing}
                      onClick={() => reload(true)}
                    >
                      {isRefreshing ? 'Refreshing…' : 'Refresh'}
                    </button>
                  </div>
                </header>

                <div className="gantt-controls-strip">
                  <p className="gantt-legend">{GANTT_TIMELINE_COPY.legend}</p>

                  <div className="gantt-scale-and-undated">
                    <label className="gantt-scale-control" htmlFor="gantt-scale-select">
                      <span>{GANTT_TIMELINE_COPY.scaleLabel}:</span>
                      <select
                        id="gantt-scale-select"
                        className="gantt-scale-select"
                        data-testid="gantt-scale-select"
                        value={scale}
                        onChange={(e) =>
                          setScale(e.target.value as GanttScale)
                        }
                      >
                        <option value="days">
                          {GANTT_TIMELINE_COPY.scaleDays}
                        </option>
                        <option value="weeks">
                          {GANTT_TIMELINE_COPY.scaleWeeks}
                        </option>
                      </select>
                    </label>

                    <button
                      type="button"
                      className="gantt-btn-secondary"
                      data-testid="gantt-undated-btn"
                      onClick={() => setViewMode('undated')}
                    >
                      {isCompactViewport
                        ? GANTT_TIMELINE_COPY.openUndatedTasks
                        : `View undated tasks (${classified.undatedTasks.length})`}
                    </button>
                  </div>
                </div>

                <GanttTimelineGrid
                  columns={columns}
                  rows={rows}
                  arrows={arrows}
                  scale={scale}
                  isCompactViewport={isCompactViewport}
                  selectedTaskId={selectedTaskId}
                  onSelectTask={handleSelectTask}
                  onFocusTaskDate={handleFocusTaskDate}
                />
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
