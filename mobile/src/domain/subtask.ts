import { ConfigurationError } from '../api/client';
import { GraphQLResponseError, NOT_AUTHENTICATED } from '../api/graphql';
import { SESSION_EXPIRED } from './authErrors';
import { TITLE_REQUIRED, TITLE_TOO_LONG, toCreateTaskFailure, validateTitle } from './createTaskErrors';
import { SAVE_FAILED, type EditTaskErrors } from './editTask';
import { TITLE_MAX_LENGTH, type CreateTaskInput, type Task } from './models';

// Wording from the designer's Create subtask handoff.
export const SUBTASK_TITLE_REQUIRED = 'Subtask title is required.';
export const SUBTASK_TITLE_TOO_LONG = `Subtask title can’t be longer than ${TITLE_MAX_LENGTH} characters.`;
export const SUBTASK_CREATE_FAILED = 'We couldn’t create the subtask. Try again.';
export const PARENT_GONE = 'The parent task no longer exists, so the subtask can’t be added to it.';

export interface SubtaskErrors {
  title?: string;
  form?: string;
}

const subtaskTitleMessage = (message: string) =>
  message === TITLE_REQUIRED ? SUBTASK_TITLE_REQUIRED : message === TITLE_TOO_LONG ? SUBTASK_TITLE_TOO_LONG : message;

/** The backend's title rule (TaskItem.Rename): 1–200 characters after trimming. */
export function validateSubtaskTitle(title: string): string | null {
  const error = validateTitle(title);
  return error ? subtaskTitleMessage(error) : null;
}

// CreateTaskHandler's parent checks.
const PARENT_NOT_FOUND = /^Parent task '[^']+' was not found\.$/;

/** Turns a failed createTask into the form's messages, reusing the create-task error mapping. */
export function toSubtaskErrors(error: unknown, input: CreateTaskInput): SubtaskErrors {
  const failure = toCreateTaskFailure(error, input);
  if (failure.kind === 'fields') {
    return failure.fields.title ? { title: subtaskTitleMessage(failure.fields.title) } : { form: SUBTASK_CREATE_FAILED };
  }
  if (failure.kind === 'boardNotFound') return { form: PARENT_GONE };
  if (failure.reason === 'rejected') {
    // NOT_FOUND / BAD_USER_INPUT with the backend's own explanation, e.g. a parent in another project.
    return { form: PARENT_NOT_FOUND.test(failure.error.description) ? PARENT_GONE : failure.error.description };
  }
  if (failure.reason === 'configuration') return { form: failure.error.description };
  return { form: SUBTASK_CREATE_FAILED };
}

export const isDone = (task: Task) => task.status === 'DONE';

/** A subtask is a task whose saved parentTaskId is set: the backend's own test for deleteSubtask. */
export const isSubtask = (task: Task) => !!task.parentTaskId;

// ---------------------------------------------------------------------------------------------
// US-14: edit a subtask. Wording from the designer's Edit subtask handoff.

export const EDIT_SUBTASK_TITLE_REQUIRED = 'Enter a subtask title.';
export const EDIT_SUBTASK_TITLE_TOO_LONG = `Title must be ${TITLE_MAX_LENGTH} characters or fewer.`;
export const EDIT_SUBTASK_SAVE_FAILED = 'Couldn’t save. Your changes are kept. Try again.';
export const SUBTASK_SAVED = 'Subtask changes saved.';
export const DISCARD_SUBTASK_TITLE = 'Discard your changes?';
export const DISCARD_SUBTASK_TEXT = 'Your saved subtask will stay the same.';

/** The Edit task form's messages, in the Edit subtask wording. The rules are the same. */
export function subtaskEditMessages(errors: EditTaskErrors): EditTaskErrors {
  const result: EditTaskErrors = { ...errors };
  if (result.title === TITLE_REQUIRED) result.title = EDIT_SUBTASK_TITLE_REQUIRED;
  else if (result.title === TITLE_TOO_LONG) result.title = EDIT_SUBTASK_TITLE_TOO_LONG;
  if (result.form === SAVE_FAILED) result.form = EDIT_SUBTASK_SAVE_FAILED;
  return result;
}

// ---------------------------------------------------------------------------------------------
// US-14: delete a subtask. Wording from the designer's Delete subtask handoff.

export const SUBTASK_DELETED = 'Subtask deleted. Parent task kept.';
export const NOT_A_SUBTASK = 'Only subtasks can be deleted here. This task has no parent task, so nothing was deleted.';
export const DELETE_READER_VIEW = 'Reader view · You can view this subtask. Ask an Owner or Writer to delete it.';

export const deleteSubtaskText = (key: string, parentKey: string) =>
  `This removes ${key} from the child list of ${parentKey}. Your parent task and other subtasks will stay.`;
export const deleteFailedMessage = (parentKey: string) =>
  `Couldn’t delete the subtask. It is still under ${parentKey}. Try again.`;
export const hasChildrenMessage = (key: string, count: number) =>
  count === 1
    ? `${key} has a subtask of its own. Delete it first.`
    : `${key} has ${count} subtasks of its own. Delete them first.`;
export const hasChildrenText = (key: string, parentKey: string) =>
  `Delete its child subtasks first. ${key} and parent ${parentKey} will stay.`;

/** A child the backend named when it refused the delete: its key and title, as in its message. */
export interface NamedChild {
  readableId: string;
  title: string;
}

export type DeleteSubtaskFailure =
  /** BAD_USER_INPUT: the subtask has subtasks of its own; nothing was deleted. */
  | { kind: 'hasChildren'; children: NamedChild[]; message: string }
  /** NOT_FOUND: deleted already, or the project can't be seen any more. Reconcile with the backend. */
  | { kind: 'notFound'; message: string }
  /**
   * The backend refused and explained why: a Reader (AUTH_NOT_AUTHORIZED), an archived project
   * (PROJECT_ARCHIVED), a task that isn't a subtask (BAD_USER_INPUT), or the session ended.
   * Trying again won't help.
   */
  | { kind: 'refused'; message: string }
  /** No usable answer (network, server): the delete may or may not have happened. */
  | { kind: 'uncertain' };

// DeleteSubtaskHandler.EnsureHasNoSubtasksAsync:
// "TES-6 has 2 subtasks of its own: TES-8 (Write tests), TES-9 (Review). Delete them first."
const HAS_CHILDREN = /^\S+ has (?:a subtask|\d+ subtasks) of its own: (.*)\. Delete (?:it|them) first\.$/s;
const CHILD_KEY = /(?:^|, )([A-Za-z][A-Za-z0-9]*-\d+) \(/g;

/** The children named in the backend's refusal. Titles may hold commas or brackets, keys can't. */
export function parseNamedChildren(list: string): NamedChild[] {
  const starts = [...list.matchAll(CHILD_KEY)];
  return starts.map((match, i) => {
    const titleStart = match.index! + match[0].length;
    const end = i + 1 < starts.length ? starts[i + 1].index! : list.length;
    // Each entry is "KEY (title)"; the title ends at the ")" before the next entry or the end.
    const entry = list.slice(titleStart, end);
    return { readableId: match[1], title: entry.endsWith(')') ? entry.slice(0, -1) : entry };
  });
}

export function toDeleteSubtaskFailure(error: unknown): DeleteSubtaskFailure {
  if (error instanceof GraphQLResponseError) {
    const entry = error.errors[0];
    const code = entry?.extensions?.code;
    const message = entry?.message ?? '';
    if (code === NOT_AUTHENTICATED) return { kind: 'refused', message: SESSION_EXPIRED };
    if (code === 'NOT_FOUND') return { kind: 'notFound', message };
    if (code === 'BAD_USER_INPUT') {
      const children = HAS_CHILDREN.exec(message);
      if (children) return { kind: 'hasChildren', children: parseNamedChildren(children[1]), message };
      return { kind: 'refused', message: message || NOT_A_SUBTASK };
    }
    if ((code === 'AUTH_NOT_AUTHORIZED' || code === 'PROJECT_ARCHIVED') && message) return { kind: 'refused', message };
    return { kind: 'uncertain' };
  }
  if (error instanceof ConfigurationError) return { kind: 'refused', message: error.message };
  return { kind: 'uncertain' };
}
