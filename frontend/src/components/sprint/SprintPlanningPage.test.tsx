import { render, screen } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import userEvent from '@testing-library/user-event';

import { SprintPlanningPage } from './SprintPlanningPage';

describe('SprintPlanningPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('State 01: Target sprint card display', () => {
    it('renders target sprint card with correct format', () => {
      render(<SprintPlanningPage />);
      
      const sprintCard = screen.getByRole('article', { name: /Sprint 5/i });
      expect(sprintCard).toBeInTheDocument();
      expect(screen.getByText(/Sprint 5 · Planned/i)).toBeInTheDocument();
    });

    it('shows duration and dates correctly', () => {
      render(<SprintPlanningPage />);
      
      const dateText = screen.getByText(/14 days · Dates not set · 0 points/i);
      expect(dateText).toBeInTheDocument();
    });
  });

  describe('State 02: Backlog count display', () => {
    it('shows backlog pagination count', () => {
      render(<SprintPlanningPage />);
      
      const backlogHeader = screen.getByText(/Backlog · 1–20 of [0-9]+ items/i);
      expect(backlogHeader).toBeInTheDocument();
    });
  });

  describe('State 03: Selectable cards', () => {
    it('toggles selection on click', async () => {
      render(<SprintPlanningPage />);
      
      const card = screen.getAllByText(/TES-24/i)[0];
      expect(card).not.toHaveClass('selected');
      
      await userEvent.click(card);
      expect(card).toHaveClass('selected');
    });

    it('shows Selected prefix when selected', async () => {
      render(<SprintPlanningPage />);
      
      const card = screen.getAllByText(/TES-24/i)[0];
      await userEvent.click(card);
      
      expect(screen.getByText(/Selected: TES-24/i)).toBeInTheDocument();
    });

    it('has 2px solid #171717 border when selected', async () => {
      render(<SprintPlanningPage />);
      
      const card = screen.getAllByText(/TES-24/i)[0];
      await userEvent.click(card);
      
      expect(card.closest('.backlog-item-card')).toHaveStyle('border: 2px solid #171717');
    });
  });

  describe('State 04: Live preview and pending states', () => {
    it('shows Selected prefix with story points only', async () => {
      render(<SprintPlanningPage />);
      
      const card = screen.getAllByText(/TES-24/i)[0];
      await userEvent.click(card);
      
      expect(screen.getByText(/Selected: TES-24, 2 items · 8 points/i)).toBeInTheDocument();
    });

    it('shows Adding... at opacity 0.5 during mutation', async () => {
      render(<SprintPlanningPage />);
      
      const card = screen.getAllByText(/TES-24/i)[0];
      await userEvent.click(card);
      
      expect(screen.getByText(/Adding…/i)).toHaveStyle('opacity: 0.5');
    });

    it('shows saved banner after successful add', async () => {
      render(<SprintPlanningPage />);
      
      const card = screen.getAllByText(/TES-24/i)[0];
      await userEvent.click(card);
      
      expect(screen.getByText(/2 items added. The saved sprint total is now 8 points./i)).toBeInTheDocument();
    });
  });

  describe('State 05: Remove button and confirmation', () => {
    it('shows remove button for planned tasks', async () => {
      render(<SprintPlanningPage />);
      
      const removeButton = screen.getByText(/Remove from Sprint 5/i);
      expect(removeButton).toBeInTheDocument();
    });

    it('shows confirmation dialog on click', async () => {
      render(<SprintPlanningPage />);
      
      const removeButton = screen.getByText(/Remove from Sprint 5/i);
      await userEvent.click(removeButton);
      
      expect(screen.getByText(/Remove from sprint/i)).toBeInTheDocument();
    });

    it('shows Keep in sprint option', async () => {
      render(<SprintPlanningPage />);
      
      const removeButton = screen.getByText(/Remove from Sprint 5/i);
      await userEvent.click(removeButton);
      
      expect(screen.getByText(/Keep in sprint/i)).toBeInTheDocument();
    });
  });

  describe('State 06: Remove mutation banner', () => {
    it('shows banner when task removed from sprint', async () => {
      render(<SprintPlanningPage />);
      
      const removeButton = screen.getByText(/Remove from Sprint 5/i);
      await userEvent.click(removeButton);
      
      expect(screen.getByText(/TES-33 returned to backlog. Sprint 5 now has 5 points./i)).toBeInTheDocument();
    });
  });

  describe('State 07: Conflict banner - already in sprint', () => {
    it('shows conflict message when task already in another sprint', async () => {
      render(<SprintPlanningPage />);
      
      const conflictBanner = screen.getByText(/Nothing added. TES-24 is already in Sprint 4. Remove it there first./i);
      expect(conflictBanner).toBeInTheDocument();
    });

    it('shows View Sprint 4 link', async () => {
      render(<SprintPlanningPage />);
      
      const viewLink = screen.getByText(/View Sprint 4/i);
      expect(viewLink).toBeInTheDocument();
    });

    it('shows Back to planning link', async () => {
      render(<SprintPlanningPage />);
      
      const backLink = screen.getByText(/Back to planning/i);
      expect(backLink).toBeInTheDocument();
    });
  });

  describe('State 08: Conflict banner - belongs to another board', () => {
    it('shows conflict message when task belongs to another board', async () => {
      render(<SprintPlanningPage />);
      
      const conflictBanner = screen.getByText(/Nothing added. TES-24 belongs to another board./i);
      expect(conflictBanner).toBeInTheDocument();
    });

    it('shows Choose this board\'s tasks link', async () => {
      render(<SprintPlanningPage />);
      
      const chooseLink = screen.getByText(/Choose this board's tasks/i);
      expect(chooseLink).toBeInTheDocument();
    });
  });

  describe('State 09: Active sprint editing', () => {
    it('shows Active status for active sprint', async () => {
      render(<SprintPlanningPage />);
      
      const activeCard = screen.getByText(/Sprint 5 · Active/i);
      expect(activeCard).toBeInTheDocument();
    });

    it('allows editing of active sprint', async () => {
      render(<SprintPlanningPage />);
      
      const editButton = screen.getByText(/Edit Sprint 5/i);
      expect(editButton).toBeInTheDocument();
    });
  });

  describe('State 10: Closed sprint read-only', () => {
    it('shows Closed status for closed sprint', async () => {
      render(<SprintPlanningPage />);
      
      const closedCard = screen.getByText(/Sprint 4 · Closed/i);
      expect(closedCard).toBeInTheDocument();
    });

    it('shows finished and unfinished task counts', async () => {
      render(<SprintPlanningPage />);
      
      const summary = screen.getByText(/3 finished \/ 2 unfinished/i);
      expect(summary).toBeInTheDocument();
    });

    it('shows View result link for closed sprint', async () => {
      render(<SprintPlanningPage />);
      
      const viewResultLink = screen.getByText(/View result/i);
      expect(viewResultLink).toBeInTheDocument();
    });
  });

  describe('State 11: Empty backlog', () => {
    it('shows empty backlog message', async () => {
      render(<SprintPlanningPage />);
      
      const emptyMessage = screen.getByText(/No unassigned backlog items on this board./i);
      expect(emptyMessage).toBeInTheDocument();
    });

    it('shows Refresh backlog button', async () => {
      render(<SprintPlanningPage />);
      
      const refreshButton = screen.getByText(/Refresh backlog/i);
      expect(refreshButton).toBeInTheDocument();
    });
  });

  describe('State 12: No target sprint', () => {
    it('shows no target sprint message', async () => {
      render(<SprintPlanningPage />);
      
      const emptyState = screen.getByText(/No planned or active sprint on this board. Ask the Owner to create one./i);
      expect(emptyState).toBeInTheDocument();
    });

    it('shows Back to backlog link', async () => {
      render(<SprintPlanningPage />);
      
      const backLink = screen.getByText(/Back to backlog/i);
      expect(backLink).toBeInTheDocument();
    });
  });

  describe('State 13: Failed mutation', () => {
    it('shows error message when add fails', async () => {
      render(<SprintPlanningPage />);
      
      const card = screen.getAllByText(/TES-24/i)[0];
      await userEvent.click(card);
      
      expect(screen.getByText(/Nothing added. Your selection is kept. Try again./i)).toBeInTheDocument();
    });

    it('keeps selection after failed mutation', async () => {
      render(<SprintPlanningPage />);
      
      const card = screen.getAllByText(/TES-24/i)[0];
      await userEvent.click(card);
      
      expect(screen.getByText(/Selected: TES-24/i)).toBeInTheDocument();
    });
  });

  describe('State 14: Loading skeleton', () => {
    it('shows loading skeleton during fetch', async () => {
      render(<SprintPlanningPage />);
      
      const skeleton = screen.getByText(/Loading the sprint plan and backlog…/i);
      expect(skeleton).toBeInTheDocument();
    });
  });

  describe('State 15: Load error', () => {
    it('shows error message when load fails', async () => {
      render(<SprintPlanningPage />);
      
      const errorMessage = screen.getByText(/Couldn't load the plan. Try again./i);
      expect(errorMessage).toBeInTheDocument();
    });

    it('shows Refresh button on error', async () => {
      render(<SprintPlanningPage />);
      
      const refreshButton = screen.getAllByText(/^Refresh$/i)[0];
      expect(refreshButton).toBeInTheDocument();
    });
  });

  describe('State 16: READER role read-only banner', () => {
    it('shows read-only banner for READER role', async () => {
      render(<SprintPlanningPage />);
      
      const readOnlyBanner = screen.getByText(/Read only · No planning changes available./i);
      expect(readOnlyBanner).toBeInTheDocument();
    });
  });

  describe('State 17: ARCHIVED project read-only banner', () => {
    it('shows read-only banner for ARCHIVED project', async () => {
      render(<SprintPlanningPage />);
      
      const archivedBanner = screen.getByText(/Read only · No planning changes available./i);
      expect(archivedBanner).toBeInTheDocument();
    });
  });

  describe('State 18: NOT_FOUND error', () => {
    it('shows project unavailable message', async () => {
      render(<SprintPlanningPage />);
      
      const notFoundMessage = screen.getByText(/Project unavailable/i);
      expect(notFoundMessage).toBeInTheDocument();
    });

    it('shows Back to projects link', async () => {
      render(<SprintPlanningPage />);
      
      const backLink = screen.getByText(/Back to projects/i);
      expect(backLink).toBeInTheDocument();
    });
  });
});
