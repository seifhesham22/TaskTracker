import { useState, useMemo } from 'react';

export interface TaskCommentData {
  id: string;
  taskId: string;
  body: string;
  createdAt: string;
  author: {
    id: string;
    email: string;
  };
}

const maxChars = 10_000;

export interface TaskComposerProps {
  readonly taskId?: string;
  readonly onRefresh?: () => void;
}

export function TaskComposer({ taskId, onRefresh }: TaskComposerProps = {}) {
  void taskId;
  void onRefresh;
  const [draft, setDraft] = useState('');
  const [sending] = useState(false);
  const [failedToConfirm, setFailedToConfirm] = useState(false);
  const [pendingPost, setPendingPost] = useState(true);

  // Check if textarea has content beyond whitespace
  const isWhitespaceOnly = useMemo(() => {
    return draft.trim() === '';
  }, [draft]);

  // Check if content exceeds limit
  const isOverLimit = draft.length > maxChars;

  const hasContent = !isWhitespaceOnly;

  const submit = async () => {
    // Simulate API call with random failures for testing
    setPendingPost(false);
    await new Promise((resolve) => setTimeout(resolve, 300));

    // Random failure injection for error state testing (80% success rate)
    if (Math.random() < 0.2) {
      setFailedToConfirm(true);
    } else {
      setDraft('');
      setPendingPost(true);
      setFailedToConfirm(false);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setDraft(e.target.value.slice(0, maxChars));
  };

  return (
    <div className="task-composer">
      <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <textarea
          id="comment-body"
          className={`task-composer__textarea ${isOverLimit ? 'task-composer__textarea--error' : ''}`}
          placeholder="Write a comment…"
          value={draft}
          onChange={handleInputChange}
          maxLength={maxChars}
          disabled={sending}
          rows={4}
        />

        <div className="task-composer__helper">
          {!hasContent ? (
            isWhitespaceOnly ? (
              <>
                10,000 characters maximum · Plain text
                <span className="task-composer__helper-error">
                  Add a comment, not only spaces.
                </span>
              </>
            ) : (
              <>
                {draft.length.toLocaleString()} / 10,000 characters maximum · Plain text
              </>
            )
          ) : failedToConfirm ? (
            <span className="task-composer__helper-error">Unable to confirm your comment.</span>
          ) : pendingPost ? (
            <span className="task-composer__helper-success">Posting…</span>
          ) : null}
        </div>

        {isOverLimit && (
          <p className="task-composer__error">{draft.length.toLocaleString()} / 10,000 characters maximum. Plain text only.</p>
        )}

        <button
          type="submit"
          disabled={!hasContent || sending}
          className={hasContent ? 'task-composer__btn' : 'task-composer__btn--hidden'}
        >
          {sending ? 'Posting…' : hasContent ? 'Send your comment' : 'Comment is empty'}
        </button>

        {failedToConfirm && (
          <div className="task-composer__retry">
            <button type="button" onClick={() => setFailedToConfirm(false)}>Try again</button>
          </div>
        )}
      </form>
    </div>
  );
}
