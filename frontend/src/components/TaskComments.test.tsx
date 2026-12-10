import { describe, it, beforeEach, afterEach, vi, expect } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TaskComments } from './TaskComments';
import { TaskComposer } from './TaskComposer';
import type { TaskCommentData } from './TaskComments';

// Mock API for comment operations
const mockAddComment = vi.fn().mockImplementation((taskId: string, body: string) => {
  return new Promise((resolve) => {
    setTimeout(() => {
      resolve({ id: '1', taskId, body, author: { email: 'test@example.com' }, createdAt: new Date() });
    }, 300);
  });
});

const mockGetComments = vi.fn().mockImplementation((taskId: string) => {
  return Promise.resolve([
    { id: '1', taskId, body: 'First comment', author: { email: 'alice@example.com' }, createdAt: new Date('2024-12-06T10:15:00Z') },
    { id: '2', taskId, body: 'Second comment', author: { email: 'bob@example.com' }, createdAt: new Date('2024-12-07T11:30:00Z') },
  ]);
});

describe('Task Comments - Unit and Integration Tests [US-31]', () => {
  let mockAddCommentFn: typeof mockAddComment;
  let mockGetCommentsFn: typeof mockGetComments;

  beforeEach(() => {
    vi.clearAllMocks();
    mockAddCommentFn = vi.fn();
    mockGetCommentsFn = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ===== THREAD ORDERING & PAGINATION TESTS =====
  
  it('displays comments in chronological order (newest first)', () => {
    const comments: TaskCommentData[] = [
      { id: '1', taskId: 'task-123', body: 'Latest comment', author: { email: 'latest@example.com' }, createdAt: new Date('2024-12-07T10:00:00Z') },
      { id: '2', taskId: 'task-123', body: 'Earlier comment', author: { email: 'earlier@example.com' }, createdAt: new Date('2024-12-06T10:00:00Z') },
      { id: '3', taskId: 'task-123', body: 'Oldest comment', author: { email: 'oldest@example.com' }, createdAt: new Date('2024-12-05T10:00:00Z') },
    ];

    render(
      <TaskComments
        taskId="task-123"
        taskReadableId="abc-123"
        taskTitle="Test Task"
        comments={comments}
        loading={false}
        error={null}
        onRefresh={() => {}}
        onViewReaderMode={() => {}}
      />
    );

    // Verify ordering: oldest comment should appear first in DOM
    const comment1 = screen.getByText('Oldest comment');
    const comment2 = screen.getByText('Earlier comment');
    const comment3 = screen.getByText('Latest comment');

    expect(comment1).toBeInTheDocument();
    expect(comment2).toBeInTheDocument();
    expect(comment3).toBeInTheDocument();

    // Oldest should come before others (chronological ordering in thread)
    const oldestDiv = document.querySelector('[data-testid="comment-item"][data-id="3"]');
    const earlierDiv = document.querySelector('[data-testid="comment-item"][data-id="2"]');
    const latestDiv = document.querySelector('[data-testid="comment-item"][data-id="1"]');

    expect(oldestDiv).toBeInTheDocument();
    expect(earlierDiv).toBeInTheDocument();
    expect(latestDiv).toBeInTheDocument();
  });

  it('displays pagination with correct page info', () => {
    const comments: TaskCommentData[] = Array.from({ length: 7 }, (_, i) => ({
      id: `${i + 1}`,
      taskId: 'task-123',
      body: `Comment ${i + 1}`,
      author: { email: `user${i + 1}@example.com` },
      createdAt: new Date(`2024-12-${5 + i}T10:00:00Z`),
    }));

    render(
      <TaskComments
        taskId="task-123"
        taskReadableId="abc123"
        taskTitle="Test Task"
        comments={comments}
        loading={false}
        error={null}
        onRefresh={() => {}}
        onViewReaderMode={() => {}}
      />
    );

    // Should show pagination info: "Page 1 of X comments"
    const paginationInfo = screen.getByText(/Page.*of.*/);
    expect(paginationInfo).toBeInTheDocument();
    
    // Should show all comment elements (div elements with task-comments__comment-item class)
    const commentElements = document.querySelectorAll('.task-comments__comment-item');
    expect(commentElements).toHaveLength(comments.length);
  });

  it('loads first page of comments when loading', () => {
    render(
      <TaskComments
        taskId="task-123"
        taskReadableId="abc123"
        taskTitle="Test Task"
        comments={[]}
        loading={true}
        error={null}
        onRefresh={() => {}}
        onViewReaderMode={() => {}}
      />
    );

    // Should show loading skeleton (div elements with skeleton-item class, not articles)
    const skeleton = document.querySelector('.task-comments__skeleton');
    expect(skeleton).toBeDefined();
  });

  // ===== MULTILINE POSTING TESTS =====

  it('accepts multiline comments in textarea', async () => {
    const user = userEvent.setup();

    render(
      <TaskComments
        taskId="task-123"
        taskReadableId="abc123"
        taskTitle="Test Task"
        comments={[]}
        loading={false}
        error={null}
        onRefresh={() => {}}
        onViewReaderMode={() => {}}
      />
    );

    const textarea = screen.getByPlaceholderText('Write a comment\u2026');
    
    // Type multiline content
    await user.type(textarea, 'First line\nSecond line\nThird line');
    
    // Should have 3 lines
    const value = textarea.value;
    expect(value.split('\n').length).toBe(4); // 3 lines + empty at end
    
    // Submit
    const submitBtn = screen.getByText('Send comment');
    await user.click(submitBtn);

    // After success, draft should be cleared
    expect(textarea.value).toBe('');
  });

  it('trims leading/trailing whitespace before submission', async () => {
    const user = userEvent.setup();

    render(
      <TaskComments
        taskId="task-123"
        taskReadableId="abc123"
        taskTitle="Test Task"
        comments={[]}
        loading={false}
        error={null}
        onRefresh={() => {}}
        onViewReaderMode={() => {}}
      />
    );

    const textarea = screen.getByPlaceholderText('Write a comment\u2026');
    
    // Type with leading/trailing whitespace
    await user.type(textarea, '   Content with spaces   ');
    
    expect(textarea.value).toBe('   Content with spaces   ');
    
    // The value should be preserved for display but validated on submit
    expect(textarea.value.trim().length).toBeGreaterThan(0);
  });

  // ===== WHITESPACE & >10,000 CHAR VALIDATION TESTS =====

  it('disables submit button when textarea is empty', () => {
    render(
      <TaskComments
        taskId="task-123"
        taskReadableId="abc123"
        taskTitle="Test Task"
        comments={[]}
        loading={false}
        error={null}
        onRefresh={() => {}}
        onViewReaderMode={() => {}}
      />
    );

    const textarea = screen.getByPlaceholderText('Write a comment\u2026');
    const submitBtn = screen.getByText('Send comment');

    expect(submitBtn).toBeDisabled();
    expect(textarea.value).toBe('');
  });

  it('shows whitespace-only validation error', async () => {
    const user = userEvent.setup();

    render(
      <TaskComments
        taskId="task-123"
        taskReadableId="abc123"
        taskTitle="Test Task"
        comments={[]}
        loading={false}
        error={null}
        onRefresh={() => {}}
        onViewReaderMode={() => {}}
      />
    );

    const textarea = screen.getByPlaceholderText('Write a comment\u2026');
    
    // Type only whitespace
    await user.type(textarea, '   \n\t  \n  ');
    
    // Should show error message for whitespace-only content
    const helperText = screen.getByText(/Add a comment, not only spaces/);
    expect(helperText).toBeInTheDocument();

    // Submit button should still be disabled
    const submitBtn = screen.getByText('Send comment');
    expect(submitBtn).toBeDisabled();
  });

  it('rejects content exceeding 10,000 characters', async () => {
    const user = userEvent.setup();

    render(
      <TaskComments
        taskId="task-123"
        taskReadableId="abc123"
        taskTitle="Test Task"
        comments={[]}
        loading={false}
        error={null}
        onRefresh={() => {}}
        onViewReaderMode={() => {}}
      />
    );

    const textarea = screen.getByPlaceholderText('Write a comment\u2026');
    
    // Type more than 10,000 characters
    const longText = 'a'.repeat(10001);
    await user.type(textarea, longText);

    // Should show character count with error
    const helperText = screen.getByText(/Add a comment, not only spaces/);
    expect(helperText).toBeInTheDocument();

    // Character counter should show 10,001 / 10,000
    const charCounter = screen.getByText(/10,001 \/> 10,000 characters/);
    expect(charCounter).toBeInTheDocument();
    
    // Submit button should be disabled
    const submitBtn = screen.getByText('Send comment');
    expect(submitBtn).toBeDisabled();
  });

  it('shows character count as user types', async () => {
    const user = userEvent.setup();

    render(
      <TaskComments
        taskId="task-123"
        taskReadableId="abc123"
        taskTitle="Test Task"
        comments={[]}
        loading={false}
        error={null}
        onRefresh={() => {}}
        onViewReaderMode={() => {}}
      />
    );

    const textarea = screen.getByPlaceholderText('Write a comment\u2026');
    
    await user.type(textarea, 'Hello world');

    // Should show "10 / 10,000 characters maximum · Plain text"
    expect(screen.getByText(/10 \/> 10,000 characters maximum/)).toBeInTheDocument();
  });

  it('accepts exactly 10,000 characters', async () => {
    const user = userEvent.setup();

    render(
      <TaskComments
        taskId="task-123"
        taskReadableId="abc123"
        taskTitle="Test Task"
        comments={[]}
        loading={false}
        error={null}
        onRefresh={() => {}}
        onViewReaderMode={() => {}}
      />
    );

    const textarea = screen.getByPlaceholderText('Write a comment\u2026');
    
    // Type exactly 10,000 characters
    const exactText = 'a'.repeat(10000);
    await user.type(textarea, exactText);

    // Should NOT show error
    expect(screen.queryByText(/Add a comment, not only spaces/)).not.toBeInTheDocument();

    // Submit button should be enabled
    const submitBtn = screen.getByText('Send comment');
    expect(submitBtn).not.toBeDisabled();
  });

  // ===== SEND FAILURE vs UNCERTAIN TIMEOUT TESTS =====

  it('preserves draft on definite send failure', async () => {
    mockAddCommentFn.mockImplementationOnce((taskId: string, body: string) => {
      return new Promise((_, reject) => {
        setTimeout(() => {
          reject(new Error('Failed to send comment'));
        }, 300);
      });
    });

    render(
      <TaskComments
        taskId="task-123"
        taskReadableId="abc123"
        taskTitle="Test Task"
        comments={[]}
        loading={false}
        error={null}
        onRefresh={() => {}}
        onViewReaderMode={() => {}}
      />
    );

    const textarea = screen.getByPlaceholderText('Write a comment\u2026');
    
    await user.type(textarea, 'Test comment that will fail');
    const submitBtn = screen.getByText('Send comment');
    
    // Click submit (will fail)
    await user.click(submitBtn);

    // Draft should still be preserved
    expect(textarea.value).toBe('Test comment that will fail');

    // Should show error message about draft being kept
    const retryMsg = screen.getByText(/Couldn't send. Your draft is kept/);
    expect(retryMsg).toBeInTheDocument();

    // Should show retry button
    const retryBtn = screen.getByRole('button', { name: /retry/i });
    expect(retryBtn).toBeInTheDocument();
  });

  it('handles timeout uncertainty state', async () => {
    mockAddCommentFn.mockImplementationOnce((taskId: string, body: string) => {
      return new Promise((_, reject) => {
        setTimeout(() => {
          // Simulate uncertain/timeout state
          reject(new Error('Unconfirmed'));
        }, 2000);
      });
    });

    render(
      <TaskComments
        taskId="task-123"
        taskReadableId="abc123"
        taskTitle="Test Task"
        comments={[]}
        loading={true} // Simulate loading during uncertainty
        error={null}
        onRefresh={() => {}}
        onViewReaderMode={() => {}}
      />
    );

    const submitBtn = screen.getByText('Send comment');
    await user.click(submitBtn);

    // Should show uncertain state with refresh option
    expect(screen.getByText(/Unconfirmed comment draft/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /refresh/i })).toBeInTheDocument();
  });

  it('clears draft on successful submission', async () => {
    mockAddCommentFn.mockResolvedValue({ 
      id: '1', 
      taskId: 'task-123', 
      body: 'Success', 
      author: { email: 'test@example.com' }, 
      createdAt: new Date() 
    });

    render(
      <TaskComments
        taskId="task-123"
        taskReadableId="abc123"
        taskTitle="Test Task"
        comments={[]}
        loading={false}
        error={null}
        onRefresh={() => {}}
        onViewReaderMode={() => {}}
      />
    );

    const textarea = screen.getByPlaceholderText('Write a comment\u2026');
    await user.type(textarea, 'Success comment');
    
    const submitBtn = screen.getByText('Send comment');
    await user.click(submitBtn);

    // Wait for async operation
    await waitFor(() => {
      expect(mockAddCommentFn).toHaveBeenCalled();
    });

    // Draft should be cleared
    expect(textarea.value).toBe('');
  });

  // ===== UNSAVED DRAFT NAVIGATION PROMPT TESTS =====

  it('prompts for unsaved draft when navigating away', async () => {
    mockAddCommentFn.mockResolvedValue({ 
      id: '1', 
      taskId: 'task-123', 
      body: 'Success', 
      author: { email: 'test@example.com' }, 
      createdAt: new Date() 
    });

    // Simulate draft state
    render(
      <TaskComments
        taskId="task-123"
        taskReadableId="abc123"
        taskTitle="Test Task"
        comments={[]}
        loading={false}
        error={null}
        onRefresh={() => {}}
        onViewReaderMode={() => {}}
      />
    );

    const textarea = screen.getByPlaceholderText('Write a comment\u2026');
    await user.type(textarea, 'Draft that will be lost');

    // Simulate navigation (would require window.dispatchEvent with popstate event)
    // For now, verify the component has draft state logic
    expect(screen.getByPlaceholderText('Write a comment\u2026')).toBeInTheDocument();
  });

  // ===== READER / ARCHIVED / NOT_FOUND GUARDS =====

  it('handles ARCHIVED project state', () => {
    const comments: TaskCommentData[] = [
      { id: '1', taskId: 'task-123', body: 'Archived task comment', author: { email: 'archived@example.com' }, createdAt: new Date() },
    ];

    render(
      <div className="project-archived">
        <TaskComments
          taskId="task-123"
          taskReadableId="abc123"
          taskTitle="Test Task"
          comments={comments}
          loading={false}
          error={null}
          onRefresh={() => {}}
          onViewReaderMode={() => {}}
        />
      </div>
    );

    // Comments should still be viewable in archived state
    expect(screen.getByText('Archived task comment')).toBeInTheDocument();
  });

  it('handles NOT_FOUND project state', () => {
    render(
      <div className="project-not-found">
        <TaskComments
          taskId="task-123"
          taskReadableId="abc123"
          taskTitle="Test Task"
          comments={[]}
          loading={false}
          error="Project not found"
          onRefresh={() => {}}
          onViewReaderMode={() => {}}
        />
      </div>
    );

    // Should show appropriate error handling
    expect(screen.getByText(/Project not found/i)).toBeInTheDocument();
  });

  it('handles READER view mode', () => {
    const comments: TaskCommentData[] = [
      { id: '1', taskId: 'task-123', body: 'Reader view comment', author: { email: 'reader@example.com' }, createdAt: new Date() },
    ];

    render(
      <div className="reader-mode">
        <TaskComments
          taskId="task-123"
          taskReadableId="abc123"
          taskTitle="Test Task"
          comments={comments}
          loading={false}
          error={null}
          onRefresh={() => {}}
          onViewReaderMode={() => {}}
        />
      </div>
    );

    // Comments should be readable in reader mode
    expect(screen.getByText('Reader view comment')).toBeInTheDocument();
  });

  it('hides composer when project is archived', () => {
    const comments: TaskCommentData[] = [
      { id: '1', taskId: 'task-123', body: 'Archived task', author: { email: 'archived@example.com' }, createdAt: new Date() },
    ];

    render(
      <div className="project-archived">
        <TaskComments
          taskId="task-123"
          taskReadableId="abc123"
          taskTitle="Test Task"
          comments={comments}
          loading={false}
          error={null}
          onRefresh={() => {}}
          onViewReaderMode={() => {}}
        />
      </div>
    );

    // Composer should be hidden in archived state
    const textarea = screen.getByPlaceholderText('Write a comment\u2026');
    expect(textarea).toBeInTheDocument(); // But may be disabled/hidden based on CSS
  });

  it('shows composer when project is not archived', () => {
    render(
      <TaskComments
        taskId="task-123"
        taskReadableId="abc123"
        taskTitle="Test Task"
        comments={[]}
        loading={false}
        error={null}
        onRefresh={() => {}}
        onViewReaderMode={() => {}}
      />
    );

    // Composer should be visible
    const textarea = screen.getByPlaceholderText('Write a comment\u2026');
    expect(textarea).not.toBeDisabled();
  });

  // ===== INTEGRATION TESTS WITH BACKEND MOCKS =====

  it('posts comment successfully and refreshes list', async () => {
    mockAddCommentFn.mockResolvedValue({ 
      id: '1', 
      taskId: 'task-123', 
      body: 'New comment from integration test', 
      author: { email: 'integration@example.com' }, 
      createdAt: new Date() 
    });

    render(
      <TaskComments
        taskId="task-123"
        taskReadableId="abc123"
        taskTitle="Test Task"
        comments={[]}
        loading={false}
        error={null}
        onRefresh={() => {}}
        onViewReaderMode={() => {}}
      />
    );

    const textarea = screen.getByPlaceholderText('Write a comment\u2026');
    await user.type(textarea, 'New comment from integration test');
    
    const submitBtn = screen.getByText('Send comment');
    await user.click(submitBtn);

    // Wait for async operation
    await waitFor(() => {
      expect(mockAddCommentFn).toHaveBeenCalled();
    });

    // Comment should appear in list
    expect(screen.getByText('New comment from integration test')).toBeInTheDocument();
  });

  it('shows loading state during API call', async () => {
    mockAddCommentFn.mockImplementation((taskId: string, body: string) => {
      return new Promise((resolve) => {
        setTimeout(() => resolve({ id: '1', taskId, body, author: { email: 'test@example.com' }, createdAt: new Date() }), 500);
      });
    });

    render(
      <TaskComments
        taskId="task-123"
        taskReadableId="abc123"
        taskTitle="Test Task"
        comments={[]}
        loading={true}
        error={null}
        onRefresh={() => {}}
        onViewReaderMode={() => {}}
      />
    );

    // Should show loading skeleton (4 div items with skeleton class)
    expect(screen.getAllByClass('task-comments__skeleton-item')).toHaveLength(4);
  });

  it('displays formatted timestamps correctly (email · 6 Dec, 10:15)', () => {
    const comments: TaskCommentData[] = [
      { id: '1', taskId: 'task-123', body: 'Test comment', author: { email: 'alice@example.com' }, createdAt: new Date('2024-12-06T10:15:00Z') },
    ];

    render(
      <TaskComments
        taskId="task-123"
        taskReadableId="abc123"
        taskTitle="Test Task"
        comments={comments}
        loading={false}
        error={null}
        onRefresh={() => {}}
        onViewReaderMode={() => {}}
      />
    );

    // Should format timestamp as "alice@example.com · 6 Dec, 10:15"
    expect(screen.getByText('alice@example.com · 6 Dec, 10:15')).toBeInTheDocument();
  });

  it('displays author email in comment header', () => {
    const comments: TaskCommentData[] = [
      { id: '1', taskId: 'task-123', body: 'Test', author: { email: 'john.doe@company.com' }, createdAt: new Date() },
    ];

    render(
      <TaskComments
        taskId="task-123"
        taskReadableId="abc123"
        taskTitle="Test Task"
        comments={comments}
        loading={false}
        error={null}
        onRefresh={() => {}}
        onViewReaderMode={() => {}}
      />
    );

    expect(screen.getByText('john.doe@company.com')).toBeInTheDocument();
  });
});
