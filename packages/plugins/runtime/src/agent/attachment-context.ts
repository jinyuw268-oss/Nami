// 你给的附件怎么进一次模型调用（04 第 4.9 节）：正文后面一行一个附件；看得懂图的模型最多再放 6 张图片部件。
// 没有附件时调用方拿到空行，原有正文一个字都不改。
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
  /** 大块内容已被清理，只留一句说明，不放路径、不放图片。 */
  purged?: true;
  /** 放进图片部件的大块内容。文件没有。 */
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
 * allowed：这次调用还能放图片部件的 ref。不传就按本表顺序取前 6 张。
 * 原话优先、其后新到旧，由调用方排好 items。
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

/** 草稿区里的相对位置（06 第 3.5 节）：attachments/<根任务>/<ref 去掉 att:>/<名字>。 */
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

/** 这条任务的原话附件。根任务用全表；子任务只用方案交下来的那几份。没有就是空。 */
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

/** 没有附件时 taskText 就是原来的 task，图片和出处都是空的。 */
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
