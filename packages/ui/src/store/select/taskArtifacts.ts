// 任务产出（07 第 6.2 节）：名字来自 artifact.recorded。点开看原文时，有 blob 就用 blob.get 取字节。
import type { ArtifactId, BlobRef, EventEnvelope, TextField } from '@product/protocol';

export interface TaskArtifact {
  readonly artifactId: ArtifactId;
  readonly name: TextField;
  readonly kind: 'file' | 'text' | 'url';
  readonly path?: string;
  readonly url?: string;
  readonly blob?: BlobRef;
}

function isRecorded(event: EventEnvelope): event is EventEnvelope<'artifact.recorded'> {
  return event.type === 'artifact.recorded';
}

export function taskArtifacts(taskId: string, events: readonly EventEnvelope[]): TaskArtifact[] {
  const byId = new Map<string, TaskArtifact>();
  for (const event of events) {
    if (!isRecorded(event) || event.data.taskId !== taskId) continue;
    const data = event.data;
    byId.set(data.artifactId, {
      artifactId: data.artifactId, name: data.name, kind: data.kind,
      ...(data.path === undefined ? {} : { path: data.path }),
      ...(data.url === undefined ? {} : { url: data.url }),
      ...(data.blob === undefined ? {} : { blob: data.blob }),
    });
  }
  return [...byId.values()].sort((a, b) => (a.artifactId < b.artifactId ? -1 : a.artifactId > b.artifactId ? 1 : 0));
}
