// Enter the attachment article under the box (07 Section 5.6): upload to the reference first, send with only the reference. Upload cannot be sent.
import type { ApiClient } from '@product/client';
import { ApiError } from '@product/client';
import type { UserAttachmentInput } from '@product/protocol';

export interface AttachmentRow {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly state: 'uploading' | 'ready' | 'failed';
  readonly error?: string;
  readonly input?: UserAttachmentInput;
  readonly previewUrl?: string;
}

const TOO_BIG = '单个附件不能超过 30 MB';
let nextId = 0;

export function attachmentId(): string {
  nextId += 1;
  return `upl_${nextId}`;
}

export function uploadsInProgress(rows: readonly AttachmentRow[]): boolean {
  return rows.some((row) => row.state === 'uploading');
}

export function readyAttachments(rows: readonly AttachmentRow[]): UserAttachmentInput[] | undefined {
  const ready = rows.flatMap((row) => (row.state === 'ready' && row.input !== undefined ? [row.input] : []));
  return ready.length === 0 ? undefined : ready;
}

export function withoutRow(rows: readonly AttachmentRow[], id: string): AttachmentRow[] {
  const dropped = rows.find((row) => row.id === id);
  if (dropped?.previewUrl !== undefined) URL.revokeObjectURL(dropped.previewUrl);
  return rows.filter((row) => row.id !== id);
}

export function beginRow(file: File): AttachmentRow {
  const previewUrl = file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined;
  return {
    id: attachmentId(), name: file.name === '' ? '附件' : file.name, size: file.size, state: 'uploading',
    ...(previewUrl === undefined ? {} : { previewUrl }),
  };
}

function failureText(error: unknown): string {
  if (error instanceof ApiError && error.code === 'payload_too_large') return TOO_BIG;
  return error instanceof Error && error.message !== '' ? error.message : '上传没有成功';
}

export async function finishRow(row: AttachmentRow, client: Pick<ApiClient, 'uploadAttachment'>, file: File): Promise<AttachmentRow> {
  try {
    const input = await client.uploadAttachment(new Uint8Array(await file.arrayBuffer()), row.name);
    return { ...row, state: 'ready', input, size: input.blob.size };
  } catch (error) {
    return { ...row, state: 'failed', error: failureText(error) };
  }
}

export function replaceRow(rows: readonly AttachmentRow[], next: AttachmentRow): AttachmentRow[] {
  return rows.map((row) => (row.id === next.id ? next : row));
}

export async function uploadPicked(
  client: Pick<ApiClient, 'uploadAttachment'>,
  files: readonly File[],
  setRows: (update: (rows: readonly AttachmentRow[]) => AttachmentRow[]) => void,
): Promise<void> {
  await Promise.all(files.map(async (file) => {
    const row = beginRow(file);
    setRows((rows) => [...rows, row]);
    const done = await finishRow(row, client, file);
    setRows((rows) => replaceRow(rows, done));
  }));
}
