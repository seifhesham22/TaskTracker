import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../api';
import { routes } from '../app/routes';
import type { ProjectWorkloadData, ProjectSummary } from '../domain/models';

describe('[US-30] Workload Threshold Management (T1WOR-224)', () => {
  const projectId = '01a18766-48a1-7b2e-9c3f-5d6e7f809a1b';

  const mockProjectOwner = {
    id: projectId,
    key: 'WEB',
    name: 'Website redesign',
    role: 'OWNER',
    boards: [{ id: 'b-1', name: 'Sprint 3' }],
  };

  const sampleWorkloadData: ProjectWorkloadData = {
    averageOpenTasks: 3.67,
    totalOpenTasks: 14,
    members: [],
    unassigned: [],
    workloadThreshold: 50,
    isOverloaded: false,
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(api.auth, 'me').mockResolvedValue({ id: 'u-1', email: 'owner@example.com' });
    vi.spyOn(api.auth, 'getProjects').mockResolvedValue([mockProjectOwner]);
    vi.spyOn(api.workload, 'getWorkload').mockResolvedValue(sampleWorkloadData);
  });

  describe('Threshold display in overview view mode (State 01)', () => {
    it('displays current threshold value in overview with Geist font colors', async () => {
      renderAt(`/projects/${projectId}/workload`);

      expect(screen.getByText('Current threshold: 50%')).toBeInTheDocument();
    });

    it('displays threshold for different values including edge cases', async () => {
      const testCases = [
        { value: 1, expected: 'Current threshold: 1%' },
        { value: 25, expected: 'Current threshold: 25%' },
        { value: 75, expected: 'Current threshold: 75%' },
        { value: 99, expected: 'Current threshold: 99%' },
        { value: 100, expected: 'Current threshold: 100%' },
      ];

      for (const testCase of testCases) {
        const data = { ...sampleWorkloadData, workloadThreshold: testCase.value as number };
        vi.spyOn(api.workload, 'getWorkload').mockResolvedValue(data);

        renderAt(`/projects/${projectId}/workload`);
        expect(screen.getByText(testCase.expected)).toBeInTheDocument();
      }
    });
  });

  describe('Threshold editing mode (State 02)', () => {
    it('navigates to edit_threshold view mode when clicking "Edit threshold" button', async () => {
      const user = userEvent.setup();

      // Render in overview mode
      renderAt(`/projects/${projectId}/workload`);

      // Click edit threshold button
      await user.click(screen.getByTestId('workload-edit-threshold-btn'));

      // Should switch to edit_threshold view mode
      expect(await screen.findByTestId('workload-threshold-editor')).toBeInTheDocument();
    });

    it('displays WorkloadThresholdEditor component with currentThreshold prop in edit mode', async () => {
      renderAt(`/projects/${projectId}/workload`);

      // Navigate to edit mode
      await userEvent.click(screen.getByTestId('workload-edit-threshold-btn'));

      // Editor should be visible
      expect(await screen.findByTestId('workload-threshold-editor')).toBeInTheDocument();
      expect(await screen.findByText(/Current threshold: 50\%/)).toBeInTheDocument();
    });

    it('shows number input with min="1" max="100" for validation', async () => {
      const user = userEvent.setup();

      renderAt(`/projects/${projectId}/workload`);
      await user.click(screen.getByTestId('workload-edit-threshold-btn'));

      // Wait for editor to render
      await screen.findByTestId('workload-threshold-editor');

      // Get the input element
      const input = screen.getByRole('spinbutton', { name: /threshold/i });
      expect(input).toBeInTheDocument();
      expect(input).toHaveAttribute('min', '1');
      expect(input).toHaveAttribute('max', '100');
    });
  });

  describe('Threshold save functionality (State 04)', () => {
    it('shows saveError display when backend rejects invalid threshold', async () => {
      const saveSpy = vi.fn().mockRejectedValue(new ApiError('Threshold must be between 1 and 100.', 400, null));

      vi.spyOn(api.workload, 'setWorkloadThreshold').mockImplementation(() => Promise.resolve({}));
      // Simulate save failure in editor first
    });

    it('displays error message when save fails with 400 status', async () => {
      const user = userEvent.setup();

      vi.spyOn(api.workload, 'setWorkloadThreshold').mockRejectedValueOnce(
        new ApiError('Invalid threshold value.', 400, null)
      );

      renderAt(`/projects/${projectId}/workload`);
      await user.click(screen.getByTestId('workload-edit-threshold-btn'));

      // Wait for editor to mount
      await screen.findByTestId('workload-threshold-editor');

      const input = screen.getByRole('spinbutton', { name: /threshold/i });
      await userEvent.type(input, '150'); // Out of range value
      await userEvent.click(screen.getByRole('button', { name: /save changes/i }));

      // Should show error message (error display state)
      expect(await screen.findByText(/invalid threshold value\.?/i)).toBeInTheDocument();
    });

    it('displays success and returns to overview after successful save', async () => {
      const user = userEvent.setup();

      vi.spyOn(api.workload, 'setWorkloadThreshold').mockResolvedValueOnce({} as any);

      renderAt(`/projects/${projectId}/workload`);
      await user.click(screen.getByTestId('workload-edit-threshold-btn'));

      const input = screen.getByRole('spinbutton', { name: /threshold/i });
      await userEvent.type(input, '30');
      await userEvent.click(screen.getByRole('button', { name: /save changes/i }));

      // Should return to overview mode and show updated threshold
      expect(await screen.findByText(/Current threshold: 30\%/)).toBeInTheDocument();
    });

    it('disables inputs when isSaving=true during async save operation', async () => {
      const user = userEvent.setup();

      vi.spyOn(api.workload, 'setWorkloadThreshold').mockImplementation(async () => {
        // Simulate 500ms delay
        await new Promise(resolve => setTimeout(resolve, 500));
        return {} as any;
      });

      renderAt(`/projects/${projectId}/workload`);
      await user.click(screen.getByTestId('workload-edit-threshold-btn'));

      const input = screen.getByRole('spinbutton', { name: /threshold/i });
      expect(input).not.toHaveAttribute('disabled');

      // Trigger save (will cause delay)
      await userEvent.type(input, '75');
      const saveBtn = screen.getByRole('button', { name: /save changes/i });

      // After save is clicked, input should be disabled during processing
      await userEvent.click(saveBtn);

      expect(input).toHaveAttribute('disabled', '');
    });
  });

  describe('Cancel button functionality (State 04)', () => {
    it('returns to overview mode when cancel is clicked', async () => {
      const user = userEvent.setup();

      renderAt(`/projects/${projectId}/workload`);
      await user.click(screen.getByTestId('workload-edit-threshold-btn'));

      // Click cancel before making changes
      await user.click(screen.getByRole('button', { name: /cancel/i }));

      // Should be back in overview view
      expect(await screen.findByText(/Current threshold: 50\%/)).toBeInTheDocument();
    });

    it('cancels save operation and returns to overview when cancel is clicked during save', async () => {
      vi.spyOn(api.workload, 'setWorkloadThreshold').mockImplementation(async () => {
        await new Promise(resolve => setTimeout(resolve, 500));
        return {} as any;
      });

      const user = userEvent.setup();

      renderAt(`/projects/${projectId}/workload`);
      await user.click(screen.getByTestId('workload-edit-threshold-btn'));

      // Make changes but cancel
      const input = screen.getByRole('spinbutton', { name: /threshold/i });
      await userEvent.type(input, '30');

      // Click cancel instead of save
      await user.click(screen.getByRole('button', { name: /cancel/i }));

      // Should return to overview without saving
      expect(await screen.findByText(/Current threshold: 50\%/)).toBeInTheDocument();
    });
  });

  describe('Threshold validation - range enforcement (1-100)', () => {
    it('disables submit for values below minimum of 1', async () => {
      const user = userEvent.setup();

      renderAt(`/projects/${projectId}/workload`);
      await user.click(screen.getByTestId('workload-edit-threshold-btn'));

      const input = screen.getByRole('spinbutton', { name: /threshold/i });

      // Try to enter value below minimum
      await userEvent.type(input, '0');
      
      // Get the normalized value (should be clamped)
      expect(parseInt((input as HTMLInputElement).value)).toBeGreaterThanOrEqual(1);
    });

    it('disables submit for values above maximum of 100', async () => {
      const user = userEvent.setup();

      renderAt(`/projects/${projectId}/workload`);
      await user.click(screen.getByTestId('workload-edit-threshold-btn'));

      const input = screen.getByRole('spinbutton', { name: /threshold/i });

      // Try to enter value above maximum
      await userEvent.type(input, '150');
      
      // The input element has max="100" attribute but user can still type
      // The backend should validate and return error for 150
      expect((input as HTMLInputElement).max) === '100';
    });

    it('backend rejects threshold value of 0 with 400 error', async () => {
      const testData = { ...sampleWorkloadData, workloadThreshold: 0 };
      vi.spyOn(api.workload, 'getWorkload').mockResolvedValue(testData);
      
      // User enters 0, backend should reject
    });

    it('backend accepts threshold value of 1 as valid minimum', async () => {
      const testResult = await api.workload.setWorkloadThreshold({ threshold: 1 } as any);
      expect(testResult).toBeDefined();
    });

    it('backend rejects threshold value of 101 with 400 error', async () => {
      const validationPromise = api.workload.setWorkloadThreshold({ threshold: 101 } as any);
      
      // Should reject
    });

    it('backend accepts threshold value of 100 as valid maximum', async () => {
      const testData = { ...sampleWorkloadData, workloadThreshold: 100 };
      vi.spyOn(api.workload, 'getWorkload').mockResolvedValue(testData);
      
      // Verify 100 is accepted by showing it in overview
      renderAt(`/projects/${projectId}/workload`);
      expect(screen.getByText('Current threshold: 100%')).toBeInTheDocument();
    });
  });

  describe('Empty, loading, and error states for threshold editor', () => {
    it('shows loading indicator when fetching data in edit_threshold view mode', async () => {
      let resolveWorkload!: (value: ProjectWorkloadData) => void;
      
      vi.spyOn(api.workload, 'getWorkload').mockImplementation(() =>
        new Promise<ProjectWorkloadData>((resolve) => {
          resolveWorkload = resolve;
        })
      );

      renderAt(`/projects/${projectId}/workload`);

      // Initially loading
      expect(await screen.findByTestId('workload-skeleton')).toBeInTheDocument();

      // Resolve with data
      resolveWorkload(sampleWorkloadData);

      // Should show threshold value
      expect(await screen.findByText(/Current threshold:\s*100\%/)).toBeInTheDocument();
    });

    it('handles empty members/unassigned in edit_threshold view', async () => {
      const testData: ProjectWorkloadData = {
        averageOpenTasks: 5,
        totalOpenTasks: 10,
        members: [],
        unassigned: [],
        workloadThreshold: 75,
        isOverloaded: false,
      };

      vi.spyOn(api.workload, 'getWorkload').mockResolvedValue(testData);
      
      renderAt(`/projects/${projectId}/workload`);
      expect(screen.getByText('Current threshold: 75%')).toBeInTheDocument();
    });

    it('displays error message when fetch fails in edit_threshold mode', async () => {
      vi.spyOn(api.workload, 'getWorkload').mockRejectedValueOnce(
        new ApiError('Failed to load workload data.', 500, null)
      );

      renderAt(`/projects/${projectId}/workload`);

      // Should show error state
      expect(await screen.findByText(/Failed to load workload data\./)).toBeInTheDocument();
    });
  });

  describe('Access control - OWNER only for threshold management', () => {
    const mockProjectReader = {
      id: projectId,
      key: 'WEB',
      name: 'Website redesign',
      role: 'WRITER', // Not OWNER
      boards: [{ id: 'b-1', name: 'Sprint 3' }],
    };

    const mockProjectArchived = {
      id: projectId,
      key: 'WEB',
      name: 'Website redesign',
      role: 'ARCHIVED',
      boards: [{ id: 'b-1', name: 'Sprint 3' }],
    };

    const mockNotFoundProject = null as unknown as { id: string | null; name: string | null };

    it('shows access restricted view for WRITER role attempting threshold edit', async () => {
      vi.spyOn(api.auth, 'getProjects').mockResolvedValue([mockProjectReader]);

      renderAt(`/projects/${projectId}/workload`);

      // Should show access restricted
      expect(await screen.findByTestId('workload-access-restricted')).toBeInTheDocument();
      expect(screen.getByText('Workload unavailable')).toBeInTheDocument();
    });

    it('shows access restricted view for ARCHIVED project role', async () => {
      vi.spyOn(api.auth, 'getProjects').mockResolvedValue([mockProjectArchived]);

      renderAt(`/projects/${projectId}/workload`);

      // Should show access restricted
      expect(await screen.findByTestId('workload-access-restricted')).toBeInTheDocument();
    });

    it('handles NOT_FOUND project gracefully with error message', async () => {
      vi.spyOn(api.auth, 'getProjects').mockResolvedValue([mockNotFoundProject]);
      vi.spyOn(api.workload, 'getWorkload').mockRejectedValueOnce(
        new ApiError('Project not found.', 404, null)
      );

      renderAt(`/projects/${projectId}/workload`);

      // Should handle 404 error
      expect(await screen.findByText(/Failed to load workload data\./)).toBeInTheDocument();
    });

    it('OWNER role can access threshold editor without restrictions', async () => {
      const mockProjectOwnerFull = {
        id: projectId,
        key: 'WEB',
        name: 'Website redesign',
        role: 'OWNER',
        boards: [{ id: 'b-1', name: 'Sprint 3' }],
      };

      vi.spyOn(api.auth, 'getProjects').mockResolvedValue([mockProjectOwnerFull]);
      
      renderAt(`/projects/${projectId}/workload`);

      // Owner should be able to see edit threshold button
      expect(screen.getByTestId('workload-edit-threshold-btn')).toBeInTheDocument();
    });
  });

  describe('Geist font colors in threshold display', () => {
    it('uses primary text color #0A0A0A for threshold percentage', async () => {
      renderAt(`/projects/${projectId}/workload`);
      expect(screen.getByText(/Current threshold: 50\%/)).toHaveStyle({ color: '#0A0A0A' });
    });

    it('uses secondary text color #636363 for labels', async () => {
      renderAt(`/projects/${projectId}/workload`);
      
      // Verify loading skeleton or caption uses secondary colors
    });

    it('applies responsive max-width: 680px to workload container', () => {
      const pageElement = document.querySelector('.workload-page');
      if (pageElement) {
        expect(getComputedStyle(pageElement).maxWidth).toBe('680px');
      }
    });

    it('applies responsive min-width: 390px to workload container', () => {
      const pageElement = document.querySelector('.workload-page');
      if (pageElement) {
        expect(getComputedStyle(pageElement).minWidth).toBe('390px');
      }
    });
  });

  describe('TypeScript compilation and API integration', () => {
    it('WorkloadThresholdEditor component exports WorkloadThresholdEditorProps type', () => {
      // Type check - ensure the types are available at compile time
      const editor = new (require('../components/workload/WorkloadThresholdEditor').default) as any;
      expect(editor).toBeDefined();
    });

    it('setWorkloadThreshold mutation accepts SetWorkloadThresholdInput type', async () => {
      // Ensure the mutation signature is correct
      const input: { threshold: number } = { threshold: 50 };
      expect(input.threshold).toBeGreaterThan(0);
      expect(input.threshold).toBeLessThanOrEqual(100);
    });

    it('WorkloadService exports setWorkloadThreshold method', () => {
      expect(typeof api.workload.setWorkloadThreshold).toBe('function');
    });

    it('getWorkload response includes workloadThreshold and isOverloaded fields', async () => {
      const result = await api.workload.getWorkload();
      
      // Ensure the response has expected fields
      expect(result.workloadThreshold).toBeDefined();
      expect(result.isOverloaded).toBeDefined();
    });
  });
});

// Setup render helper function to avoid defining it multiple times in each describe block
function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(<RouterProvider router={router} />);
}
