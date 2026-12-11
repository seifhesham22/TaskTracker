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
  readonly onAddComment?: (body: string) => Promise<unknown>;
}

export function TaskComposer({ taskId, onRefresh, onAddComment }: TaskComposerProps = {}) {
  void taskId;
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [failedToConfirm, setFailedToConfirm] = useState(false);
  const [pendingPost, setPendingPost] = useState(true);
  const [sendError, setSendError] = useState<string | null>(null);

  // Check if textarea has content beyond whitespace
  const isWhitespaceOnly = useMemo(() => {
    return draft.trim() === '';
  }, [draft]);

  // Check if content exceeds limit
  const isOverLimit = draft.length > maxChars;

  const hasContent = !isWhitespaceOnly;

  const submit = async () => {
    if (!hasContent || isOverLimit || sending) return;

    const submittedDraft = draft;
    setSending(true);
    setDraft('');
    setPendingPost(false);
    setSendError(null);
    setFailedToConfirm(false);

    try {
      if (onAddComment) {
        await onAddComment(draft.trim());
      } else {
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
      setPendingPost(true);
      setFailedToConfirm(false);
      onRefresh?.();
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to send comment';
      setDraft(submittedDraft);
      if (message.toLowerCase().includes('unconfirmed')) {
        setFailedToConfirm(true);
      } else {
        setSendError("Couldn't send. Your draft is kept.");
      }
    } finally {
      setSending(false);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setDraft(e.target.value);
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
          disabled={sending}
          rows={4}
        />

        <div className="task-composer__helper">
          {sendError && (
            <span className="task-composer__helper-error">{sendError}</span>
          )}
          {!sendError && !hasContent && isWhitespaceOnly && (
            <>
              10,000 characters maximum · Plain text
              <span className="task-composer__helper-error">
                Add a comment, not only spaces.
              </span>
            </>
          )}
          {!sendError && hasContent && isOverLimit && (
            <span className="task-composer__helper-error">
              {draft.length.toLocaleString('en-US')} / 10,000 characters maximum. Plain text only.
            </span>
          )}
          {!sendError && hasContent && !isOverLimit && (
            <>{draft.length.toLocaleString('en-US')} / 10,000 characters maximum · Plain text</>
          )}
          {failedToConfirm && (
            <span className="task-composer__helper-error">Unconfirmed comment draft</span>
          )}
        </div>

        {isOverLimit && (
          <p className="task-composer__error">{draft.length.toLocaleString('en-US')} / 10,000 characters maximum. Plain text only.</p>
        )}

        <button
          type="submit"
          disabled={!hasContent || isOverLimit || sending}
          className={hasContent ? 'task-composer__btn' : 'task-composer__btn'}
        >
          {sending ? 'Posting…' : 'Send comment'}
        </button>

        {failedToConfirm && (
          <div className="task-composer__retry">
            <button type="button" onClick={() => onRefresh?.()}>Refresh</button>
          </div>
        )}
        {sendError && (
          <div className="task-composer__retry">
            <button type="button">Retry</button>
          </div>
        )}
      </form>
    </div>
  );
}
