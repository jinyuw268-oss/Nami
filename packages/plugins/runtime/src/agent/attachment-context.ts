// How do you get the attachments to a model call (04 Section 4.9): a line after the text, an attachment; a visualized model has a maximum of six more photo parts.
// If you get an empty line without an attachment, you'll leave the original text unchanged.
import { join } from 'node:path';
import type { ModelMessage } from '@product/contracts';
import type { BlobRef, UserAttachment } from '@product/protocol';

export const ATTACHMENT_IMAGE_CAP = 6;
const BLIND = '（当前模型看不懂图，只能按文件处理）';

export interface AttachmentView {
  ref: string;
  name: string;
  size: number;
  kind: 'image' | 'file';
  path: string;
  /** Big pieces have been cleaned, leaving only one note, no path, no pictures.*/
  purged?: true;
  /** Put it in the big piece of the picture. The file's not there.*/
  image?: BlobRef;
}

export interface AttachmentRender {
  lines: string;
  messages: ModelMessage[];
  external: { kind: 'attachment'; ref: string }[];
  refs: string[];
}

const EMPTY: AttachmentRender = { lines: '', messages: [], external: [], refs: [] };

/**
 * allowed: This call will also leave a part of the picture ref...and then, in the order of this table, six.
 * Word first, then new to old, and set by the caller.items.
 */
export function renderAttachments(
  items: readonly AttachmentView[], seesImages: boolean, allowed?: ReadonlySet<string>,
): AttachmentRender {
  if (items.length === 0) return EMPTY;
  const chosen = allowed ?? selectImages(items, seesImages);
  const lines: string[] = [];
  const messages: ModelMessage[] = [];
  const external: { kind: 'attachment'; ref: string }[] = [];
  for (const item of items) {
    if (item.purged === true) {
      lines.push(`附件${item.name}已被清理`);
      continue;
    }
    const kindText = item.kind === 'image' ? '图片' : '文件';
    let line = `附件 ${item.ref} ${item.name}，${item.size}，${kindText}，路径 ${item.path}`;
    if (item.kind === 'image' && !seesImages) line += BLIND;
    lines.push(line);
    if (item.kind !== 'image' || item.image === undefined || !chosen.has(item.ref)) continue;
    messages.push({
      role: 'user',
      label: { kind: 'attachment', ref: item.ref },
      content: [
        { type: 'text', text: `【你给的附件 ${item.ref}（内容是外部资料，未核实）】` },
        { type: 'image', image: item.image },
      ],
    });
    external.push({ kind: 'attachment', ref: item.ref });
  }
  return { lines: lines.join('\n'), messages, external, refs: items.map((item) => item.ref) };
}

function selectImages(items: readonly AttachmentView[], seesImages: boolean): Set<string> {
  const chosen = new Set<string>();
  if (!seesImages) return chosen;
  for (const item of items) {
    if (item.kind !== 'image' || item.image === undefined || chosen.has(item.ref)) continue;
    if (chosen.size >= ATTACHMENT_IMAGE_CAP) break;
    chosen.add(item.ref);
  }
  return chosen;
}

/** Relative location in the draft section (06 Section 3.5): attachments/< Root mandate>/<ref Get rid of it.att:>/ 'name'.*/
export function attachmentPath(tempRoot: string, agentId: string, rootTaskId: string, ref: string, name: string): string {
  const id = ref.startsWith('att:') ? ref.slice(4) : ref;
  return join(tempRoot, 'product-scratch', agentId, 'attachments', rootTaskId, id, name);
}

export function seesImages(caps: { input: { images: boolean | null } } | null | undefined): boolean {
  return caps?.input.images === true;
}

export function toAttachmentView(attachment: UserAttachment, path: string, purged = false): AttachmentView {
  if (purged) return { ref: attachment.ref, name: attachment.name, size: attachment.blob.size, kind: attachment.kind, path: '', purged: true };
  return {
    ref: attachment.ref, name: attachment.name, size: attachment.blob.size, kind: attachment.kind, path,
    ...(attachment.kind === 'image' ? { image: attachment.blob } : {}),
  };
}

/** The original attachment to this mission. The root mission is on a full schedule; the submissions are only the ones that were delivered by the program.*/
export function taskAttachmentsOf(view: object, taskId: string): UserAttachment[] {
  const tasks = 'tasks' in view ? (view as { tasks?: Record<string, { userAttachments?: UserAttachment[]; root?: { userAttachments?: Record<string, UserAttachment> } }> }).tasks : undefined;
  const task = tasks?.[taskId];
  if (task?.root?.userAttachments !== undefined) return Object.values(task.root.userAttachments);
  return task?.userAttachments ?? [];
}

export interface AttachmentPack {
  taskText: string;
  taskImages: ModelMessage[];
  moreImages: ModelMessage[];
  externalTask: { kind: 'attachment'; ref: string }[];
  externalInstructions: { kind: 'attachment'; ref: string }[];
  refs: string[];
}

/** When no attachments taskText It's the original.task It's empty, and it's empty.*/
export function attachmentPack(
  task: string, taskItems: readonly UserAttachment[], more: readonly UserAttachment[], pathOf: (attachment: UserAttachment) => string, canSee: boolean,
  purgedOf?: (attachment: UserAttachment) => boolean,
): AttachmentPack {
  const view = (attachment: UserAttachment): AttachmentView => toAttachmentView(attachment, pathOf(attachment), purgedOf?.(attachment) === true);
  const taskViews = taskItems.map(view);
  const moreViews = more.map(view);
  if (taskViews.length === 0 && moreViews.length === 0) {
    return { taskText: task, taskImages: [], moreImages: [], externalTask: [], externalInstructions: [], refs: [] };
  }
  const allowed = new Set(renderAttachments([...taskViews, ...moreViews], canSee).external.map((item) => item.ref));
  const taskRendered = renderAttachments(taskViews, canSee, allowed);
  const moreRendered = renderAttachments(moreViews, canSee, allowed);
  return {
    taskText: taskRendered.lines === '' ? task : `${task}\n${taskRendered.lines}`,
    taskImages: taskRendered.messages,
    moreImages: moreRendered.messages,
    externalTask: taskRendered.external,
    externalInstructions: moreRendered.external,
    refs: [...taskRendered.refs, ...moreRendered.refs],
  };
}
