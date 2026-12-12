import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View, type TextInputInstance } from 'react-native';

import { AccessProblem, CheckingAccess } from '../../../components/access/AccessScreens';
import { DiscardChangesDialog, ErrorBanner, SuccessBanner, TaskScreen, breadcrumbFor } from '../../../components/task/TaskScreen';
import { Button, Skeleton } from '../../../components/ui';
import { controlStyles } from '../../../components/form/fields';
import { BoardLoadError } from '../../../data/BoardRepository';
import { commentValidationError, formatCommentTimestamp, normalizeCommentDraft } from '../../../domain/taskComments';
import { useTaskComments } from '../../../hooks/useTaskComments';
import { useTaskDetails } from '../../../hooks/useTaskDetails';
import type { TaskDetails } from '../../../domain/models';
import { colors, radius } from '../../../theme/tokens';

/** A task's paged discussion, including its plain-text comment composer. */
export default function TaskCommentsScreen() {
  const { taskId, boardId } = useLocalSearchParams<{ taskId: string; boardId: string }>();
  const { state: taskState, retry, recheck } = useTaskDetails(boardId, taskId);
  const unavailable = useCallback(() => { void recheck(); }, [recheck]);
  const comments = useTaskComments(taskId, taskState.status === 'ready', unavailable);
  const router = useRouter();

  const close = () => {
    if (router.canGoBack()) router.back();
    else if (taskId && boardId) router.replace({ pathname: '/tasks/[taskId]', params: { taskId, boardId } });
    else router.replace('/');
  };

  if (taskState.status === 'loading') return <CheckingAccess />;
  if (taskState.status === 'error') return <AccessProblem error={taskState.error} revoked={taskState.revoked} onRetry={retry} />;
  if (comments.state.status === 'unavailable') {
    return (
      <AccessProblem
        error={new BoardLoadError('notFound', 'This task discussion is unavailable.', 'task')}
        onRetry={retry}
      />
    );
  }
  if (comments.state.status === 'loading' || comments.state.status === 'error') {
    return (
      <TaskScreen title="Task comments" breadcrumb={breadcrumbFor(taskState.details.projectName, taskState.details.task.readableId)} onClose={close} testID="task-comments-screen">
        <Text style={styles.subtitle}>{taskState.details.task.title}</Text>
        {comments.state.status === 'error' ? (
          <>
            <ErrorBanner>{comments.state.message}</ErrorBanner>
            <Button label="Try again" size="lg" block onPress={comments.refresh} testID="comments-retry" />
          </>
        ) : (
          <>
            <View style={styles.loadingNote}><Text style={styles.noteText}>Loading comments...</Text></View>
            <View style={styles.skeleton}><Skeleton width="100%" height={72} /><Skeleton width="100%" height={72} /></View>
          </>
        )}
      </TaskScreen>
    );
  }

  return (
    <CommentsView
      key={taskState.details.task.id}
      details={taskState.details}
      refreshing={comments.state.refreshing}
      pageLoading={comments.state.pageLoading}
      loadError={comments.state.loadError}
      postError={comments.state.postError}
      posting={comments.state.posting}
      sendUncertain={comments.state.sendUncertain}
      page={comments.state.page}
      onRefresh={comments.refresh}
      onPage={comments.goToPage}
      onPost={comments.post}
      onPostFailure={() => { void recheck(); }}
      onClose={close}
    />
  );
}

function CommentsView({
  details,
  refreshing,
  pageLoading,
  loadError,
  postError,
  posting,
  sendUncertain,
  page,
  onRefresh,
  onPage,
  onPost,
  onPostFailure,
  onClose,
}: {
  details: TaskDetails;
  refreshing: boolean;
  pageLoading: boolean;
  loadError: string | null;
  postError: string | null;
  posting: boolean;
  sendUncertain: boolean;
  page: import('../../../domain/taskComments').TaskCommentPage;
  onRefresh: () => void;
  onPage: (page: number) => void;
  onPost: (body: string) => Promise<boolean>;
  onPostFailure: () => void;
  onClose: () => void;
}) {
  const removableNavigation = useNavigation() as unknown as {
    addListener: (
      event: 'beforeRemove',
      listener: (event: { preventDefault: () => void; data: { action: { type: string; [key: string]: unknown } } }) => void,
    ) => () => void;
    dispatch: (action: { type: string; [key: string]: unknown }) => void;
  };
  const [draft, setDraft] = useState('');
  const [validation, setValidation] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [scrollToken, setScrollToken] = useState(0);
  const draftRef = useRef(draft);
  const postingRef = useRef(posting);
  const allowLeave = useRef(false);
  const pendingAction = useRef<{ type: string; [key: string]: unknown } | null>(null);
  const inputRef = useRef<TextInputInstance>(null);

  useEffect(() => { draftRef.current = draft; }, [draft]);
  useEffect(() => { postingRef.current = posting; }, [posting]);
  useEffect(() => removableNavigation.addListener('beforeRemove', (event) => {
    if (!draftRef.current || postingRef.current || allowLeave.current) return;
    event.preventDefault();
    pendingAction.current = event.data.action;
    setConfirmLeave(true);
  }), [removableNavigation]);

  const canPost = !details.isArchived && (details.projectRole === 'OWNER' || details.projectRole === 'WRITER');
  const showComposer = canPost || draft.length > 0;
  const pageCount = page.totalPages;
  const rangeStart = page.totalCount === 0 || page.items.length === 0 ? 0 : (page.page - 1) * page.pageSize + 1;
  const rangeEnd = page.totalCount === 0 ? 0 : Math.min((page.page - 1) * page.pageSize + page.items.length, page.totalCount);

  const submit = async () => {
    if (posting || !canPost || sendUncertain) return;
    const error = commentValidationError(draft);
    if (error) {
      setValidation(error);
      inputRef.current?.focus();
      return;
    }
    setValidation(null);
    setSuccess(false);
    const posted = await onPost(normalizeCommentDraft(draft));
    if (posted) {
      setDraft('');
      setValidation(null);
      setSuccess(true);
      setScrollToken((token) => token + 1);
    } else {
      onPostFailure();
    }
  };

  const discardAndLeave = () => {
    setConfirmLeave(false);
    setDraft('');
    allowLeave.current = true;
    const action = pendingAction.current;
    pendingAction.current = null;
    if (action) removableNavigation.dispatch(action);
    else onClose();
  };

  return (
    <TaskScreen
      title="Task comments"
      breadcrumb={breadcrumbFor(details.projectName, details.task.readableId)}
      onClose={onClose}
      closeDisabled={posting}
      avoidKeyboardOnAndroid
      refreshing={refreshing}
      onRefresh={onRefresh}
      scrollToBottomToken={scrollToken || undefined}
      testID="task-comments-screen"
    >
      <Text style={styles.subtitle}>{details.task.title}</Text>

      {details.isArchived ? (
        <View style={styles.note}><Text style={styles.noteText}>Archived project · Read only. The Owner can restore it to allow changes.</Text></View>
      ) : details.projectRole === 'READER' ? (
        <View style={styles.note}><Text style={styles.noteText}>Reader view · You can read comments. Only Writers and the Owner can post.</Text></View>
      ) : details.projectRole !== 'OWNER' && details.projectRole !== 'WRITER' ? (
        <View style={styles.note}><Text style={styles.noteText}>Your project role could not be confirmed. Refresh before posting.</Text></View>
      ) : null}

      {success ? <SuccessBanner>Comment posted</SuccessBanner> : null}
      {loadError ? (
        <>
          <ErrorBanner>{loadError}</ErrorBanner>
          <Button label="Refresh comments" variant="outline" size="lg" block onPress={onRefresh} testID="comments-refresh-error" />
        </>
      ) : null}
      {postError ? <ErrorBanner>{postError}</ErrorBanner> : null}

      {page.totalCount === 0 ? (
        <View style={styles.note} testID="comments-empty"><Text style={styles.noteText}>No comments yet. Start the discussion.</Text></View>
      ) : (
        <View style={styles.list} testID="comments-list">
          {page.items.map((comment) => (
            <View key={comment.id} style={styles.comment} testID={`comment-${comment.id}`}>
              <Text style={styles.author}>{comment.author.email} · {formatCommentTimestamp(comment.createdAt)}</Text>
              <Text style={styles.body}>{comment.body}</Text>
            </View>
          ))}
        </View>
      )}

      {pageCount > 1 ? (
        <>
          <Text style={styles.pageLabel}>Page {page.page} of {pageCount} · {rangeStart}–{rangeEnd} of {page.totalCount} comments</Text>
          <View style={styles.pagination}>
            {page.hasPreviousPage ? <Button label="Previous page" variant="outline" size="lg" block disabled={pageLoading} onPress={() => onPage(page.page - 1)} testID="comments-previous" /> : null}
            {page.hasNextPage ? <Button label="Next page" variant="outline" size="lg" block disabled={pageLoading} onPress={() => onPage(page.page + 1)} testID="comments-next" /> : null}
          </View>
        </>
      ) : null}

      {showComposer ? (
        <View style={styles.composer}>
          <Text style={styles.label}>{canPost ? 'Your comment' : 'Unsent comment draft'}</Text>
          <TextInput
            ref={inputRef}
            value={draft}
            onChangeText={(text) => { draftRef.current = text; setDraft(text); setValidation(null); setSuccess(false); }}
            onBlur={() => setValidation(commentValidationError(draft))}
            placeholder="Write a comment..."
            placeholderTextColor={colors.mutedForeground}
            multiline
            textAlignVertical="top"
            editable={!posting && canPost}
            accessibilityLabel={canPost ? 'Your comment' : 'Unsent comment draft'}
            style={[controlStyles.control, styles.input, validation && controlStyles.invalid, !canPost && styles.inputDisabled]}
            testID="comment-input"
          />
          {validation ? <Text style={styles.validation} accessibilityRole="alert">{validation}</Text> : null}
          <Text style={[styles.hint, draft.length > 10_000 && styles.validation]}>10,000 characters maximum · Plain text</Text>
          {canPost ? (
            sendUncertain ? (
              <Button label="Refresh comments" size="lg" block onPress={onRefresh} testID="comments-refresh-before-retry" />
            ) : (
              <Button
                label={posting ? 'Sending...' : 'Send comment'}
                size="lg"
                block
                loading={posting}
                disabled={!draft.trim() || !!commentValidationError(draft)}
                onPress={() => void submit()}
                testID="send-comment"
              />
            )
          ) : null}
        </View>
      ) : null}

      <DiscardChangesDialog
        visible={confirmLeave}
        title="Leave this discussion?"
        text="You have an unsent comment. Keep writing or discard your draft."
        keepLabel="Keep writing"
        discardLabel="Discard draft"
        onKeepEditing={() => setConfirmLeave(false)}
        onDiscard={discardAndLeave}
      />
    </TaskScreen>
  );
}

const styles = StyleSheet.create({
  subtitle: { fontSize: 14, lineHeight: 20, color: colors.mutedForeground },
  note: { paddingVertical: 10, paddingHorizontal: 12, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.muted },
  noteText: { color: colors.foreground, fontSize: 14, lineHeight: 20 },
  loadingNote: { padding: 12, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.muted },
  skeleton: { gap: 12 },
  list: { gap: 8 },
  comment: { gap: 4, padding: 12, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.card },
  author: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.foreground },
  body: { fontSize: 14, lineHeight: 20, color: colors.mutedForeground },
  pageLabel: { fontSize: 12, lineHeight: 18, color: colors.mutedForeground },
  pagination: { gap: 8 },
  composer: { gap: 8 },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.foreground },
  input: { minHeight: 88, alignItems: 'flex-start', paddingTop: 12, paddingBottom: 12 },
  inputDisabled: { color: colors.mutedForeground, backgroundColor: colors.muted },
  hint: { fontSize: 12, lineHeight: 16, color: colors.mutedForeground },
  validation: { fontSize: 12, lineHeight: 16, color: colors.destructive },
});
