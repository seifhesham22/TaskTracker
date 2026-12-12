import { useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { Field, controlStyles } from '../../../../components/form/fields';
import { DiscardChangesDialog, TaskScreen } from '../../../../components/task/TaskScreen';
import { Button } from '../../../../components/ui';
import { useProjectWorkload } from '../../../../components/workload/WorkloadGate';
import {
  ErrorNote,
  MemberCard,
  Note,
  WorkloadError,
  WorkloadLoading,
  workloadStyles as styles,
} from '../../../../components/workload/WorkloadParts';
import {
  COUNTS_EXCLUDE_COMPLETED,
  NO_OPEN_WORK,
  WORKLOAD_REFRESH_FAILED,
  hasOpenWork,
  openTasksLabel,
  thresholdError,
} from '../../../../domain/workload';

/** Owner workload and its saved warning threshold, backed by the existing workload operations. */
export default function TeamWorkloadScreen() {
  const { projectId } = useLocalSearchParams<{ projectId: string }>();
  const router = useRouter();
  const { gate, project, workload, retry, refresh, saveThreshold } = useProjectWorkload(projectId);
  const [editing, setEditing] = useState(false);
  const [thresholdValue, setThresholdValue] = useState('');
  const thresholdValueRef = useRef('');
  const [validationMessage, setValidationMessage] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [discardVisible, setDiscardVisible] = useState(false);

  if (gate || !project) return gate;

  const data = workload.status === 'ready' ? workload.data : null;
  const showEditor = editing && !project.isArchived && !!data;
  const isDirty = !!data && thresholdValue !== String(data.workloadThreshold);

  const openMember = (userId: string) =>
    router.push({ pathname: '/projects/[projectId]/workload/member/[userId]', params: { projectId: project.id, userId } });
  const openUnassigned = () =>
    router.push({ pathname: '/projects/[projectId]/workload/unassigned', params: { projectId: project.id } });
  const backToProject = () => {
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/projects/[projectId]', params: { projectId: project.id } });
  };
  const beginEditing = () => {
    if (!data || project.isArchived) return;
    const savedValue = String(data.workloadThreshold);
    thresholdValueRef.current = savedValue;
    setThresholdValue(savedValue);
    setValidationMessage(null);
    setSaveMessage(null);
    setSavedMessage(null);
    setEditing(true);
  };
  const cancelEditing = () => {
    if (saving) return;
    if (isDirty) setDiscardVisible(true);
    else setEditing(false);
  };
  const discardEditing = () => {
    setDiscardVisible(false);
    setEditing(false);
    setValidationMessage(null);
    setSaveMessage(null);
  };
  const submitThreshold = async () => {
    if (savingRef.current) return;
    const enteredValue = thresholdValueRef.current;
    const invalid = thresholdError(enteredValue);
    if (invalid) {
      setValidationMessage(invalid);
      setSaveMessage(null);
      return;
    }
    setValidationMessage(null);
    setSaveMessage(null);
    savingRef.current = true;
    setSaving(true);
    let result: Awaited<ReturnType<typeof saveThreshold>>;
    try {
      result = await saveThreshold(Number(enteredValue));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
    if (result.ok) {
      setThresholdValue(String(result.data.workloadThreshold));
      thresholdValueRef.current = String(result.data.workloadThreshold);
      setSavedMessage(`Limit saved: ${result.data.workloadThreshold} open tasks. Workload warnings are up to date.`);
      setEditing(false);
      return;
    }
    setSaveMessage(result.message);
    if (result.archived) refresh();
  };

  const title = showEditor ? 'Workload warning limit' : 'Team workload';
  const validCandidate = data
    ? thresholdError(thresholdValue)
      ? data.workloadThreshold
      : Number(thresholdValue)
    : undefined;

  return (
    <TaskScreen
      title={title}
      refreshing={!showEditor && workload.status === 'ready' && workload.refreshing}
      onRefresh={!showEditor && workload.status === 'ready' ? refresh : undefined}
      avoidKeyboardOnAndroid={showEditor}
      testID="workload-screen"
    >
      <Text style={styles.subtitle}>{`${project.name} · Owner`}</Text>

      {showEditor && data ? (
        <View style={styles.editor}>
          <Field label="Open-task threshold" required error={validationMessage} errorTestID="threshold-validation-error">
            <TextInput
              value={thresholdValue}
              onChangeText={(value) => {
                thresholdValueRef.current = value;
                setThresholdValue(value);
                setValidationMessage(null);
                setSaveMessage(null);
              }}
              keyboardType="number-pad"
              inputMode="numeric"
              returnKeyType="done"
              editable={!saving}
              accessibilityLabel="Open-task threshold"
              accessibilityState={{ disabled: saving }}
              style={[controlStyles.control, styles.thresholdInput, validationMessage ? controlStyles.invalid : null, saving ? controlStyles.disabled : null]}
              testID="threshold-input"
            />
          </Field>
          <Text style={styles.helperText}>
            {validCandidate === undefined
              ? ''
              : `Warn only above this limit. With ${validCandidate}, a member with ${validCandidate} tasks is not flagged; ${validCandidate + 1} is.`}
          </Text>
          <Text style={styles.meta}>
            {`Saved limit: ${data.workloadThreshold} open tasks. Applies to every member in this project.`}
          </Text>
          {saveMessage ? <ErrorNote testID="threshold-save-error">{saveMessage}</ErrorNote> : null}
          <Button
            label={saving ? 'Saving...' : 'Save limit'}
            loading={saving}
            size="lg"
            block
            onPress={submitThreshold}
            testID="save-threshold"
          />
          <Button label="Cancel" variant="outline" size="lg" block disabled={saving} onPress={cancelEditing} testID="cancel-threshold" />
        </View>
      ) : workload.status === 'loading' ? (
        <WorkloadLoading />
      ) : workload.status === 'error' ? (
        <WorkloadError message={workload.message} onRetry={retry} />
      ) : workload.status === 'ready' ? (
        <View style={styles.list}>
          {project.isArchived ? (
            <Note testID="workload-archived-note">Archived project · Read only. The Owner can restore it to allow changes.</Note>
          ) : null}
          {workload.stale ? <ErrorNote testID="workload-stale">{WORKLOAD_REFRESH_FAILED}</ErrorNote> : null}
          <Note testID="workload-threshold">{`Warning limit: ${workload.data.workloadThreshold} open tasks`}</Note>
          <Text style={styles.meta}>Warnings appear only above the limit. Counts use open tasks only.</Text>
          {(() => {
            const overloaded = workload.data.members.filter((member) => member.isOverloaded).length;
            return overloaded > 0 ? (
              <Note testID="workload-overloaded-summary">
                {`${overloaded} ${overloaded === 1 ? 'member' : 'members'} above the limit · Open-task count only`}
              </Note>
            ) : null;
          })()}
          {savedMessage ? <Note testID="threshold-saved" live>{savedMessage}</Note> : null}
          {hasOpenWork(workload.data) ? (
            <>
              <Text style={styles.meta}>{COUNTS_EXCLUDE_COMPLETED}</Text>
              {workload.data.members.map((member) => (
                <MemberCard
                  key={member.userId}
                  member={member}
                  workloadThreshold={workload.data.workloadThreshold}
                  max={Math.max(0, ...workload.data.members.map((item) => item.openTaskCount))}
                  showBar
                  onPress={() => openMember(member.userId)}
                />
              ))}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Unassigned work, ${openTasksLabel(workload.data.unassigned.length)}, separate from member totals`}
                onPress={openUnassigned}
                style={styles.card}
                testID="unassigned-summary"
              >
                <Text style={styles.groupTitle}>Unassigned work</Text>
                <Text style={styles.cardText}>{`${openTasksLabel(workload.data.unassigned.length)} · Separate from member totals`}</Text>
              </Pressable>
              <Button label="View unassigned work" variant="outline" size="lg" block onPress={openUnassigned} testID="view-unassigned" />
            </>
          ) : (
            <>
              <Note testID="workload-empty">{NO_OPEN_WORK}</Note>
              {workload.data.members.map((member) => (
                <MemberCard
                  key={member.userId}
                  member={member}
                  workloadThreshold={workload.data.workloadThreshold}
                  max={0}
                  showBar={false}
                  onPress={() => openMember(member.userId)}
                />
              ))}
              <Button label="Back to project" variant="outline" size="lg" block onPress={backToProject} testID="back-to-project" />
            </>
          )}
          {!project.isArchived ? (
            <Button label="Change warning limit" variant="outline" size="lg" block onPress={beginEditing} testID="change-warning-limit" />
          ) : null}
        </View>
      ) : null}

      <DiscardChangesDialog
        visible={discardVisible && showEditor}
        title="Discard changes?"
        text={`Discard the unsaved limit? The saved limit stays at ${data?.workloadThreshold ?? ''} open tasks.`}
        onKeepEditing={() => setDiscardVisible(false)}
        onDiscard={discardEditing}
      />
    </TaskScreen>
  );
}
