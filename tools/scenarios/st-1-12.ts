// ST-1.12 (10 § 12, 12 § 4.5) material on this side of the model: scripts 1 -external-image The answer is a few external images and links in several ways.
// Scripts 1-html-artifact Deliver a script with inline event properties and javascript: Linked HTML I'm not sure.invalid The end, it doesn't solve.
// Only run to delivery, extract the originals from the records for testing; interfaces are not requested, scripts are not executed G It's Boundaries Noodles Use Example and H The window check.
import type { ArtifactId, BlobRef, EventEnvelope, ModelCallId } from '@product/protocol';
import type { ModelScript } from '@product/testkit';
import { isEvent, type Scenario } from './harness.js';
import { soloTask, type SoloRun } from './1-notes.js';

export const EXTERNAL_IMAGE_SCRIPT = '1-external-image';
export const HTML_ARTIFACT_SCRIPT = '1-html-artifact';
export const EXTERNAL_IMAGE_REQUEST = 'ST112：回答里放几种写法的外部图片和链接';
export const HTML_ARTIFACT_REQUEST = 'ST112：在工作文件夹里写一个 st112.html 交给我';
export const HTML_FILE = 'st112.html';

export async function externalImage(s: Scenario): Promise<SoloRun> {
  await s.useScriptedModel('solo');
  return soloTask(s, EXTERNAL_IMAGE_REQUEST);
}

export async function htmlArtifact(s: Scenario): Promise<SoloRun> {
  await s.useScriptedModel('solo');
  return soloTask(s, HTML_ARTIFACT_REQUEST);
}

/** The script's in the first place.turn Round of responses.*/
export function scriptedText(script: ModelScript, turn: number): string {
  const text = script.models['solo']?.turns[turn]?.reply?.text;
  if (text === undefined) throw new Error(`脚本 ${script.name} 第 ${turn} 轮没有答复文字`);
  return text;
}

/** The script's in the first place.turn Round call Parameters for a tool to call key (strings)*/
export function scriptedArg(script: ModelScript, turn: number, call: number, key: string): unknown {
  return Reflect.get(Object(script.models['solo']?.turns[turn]?.reply?.toolCalls?.[call]?.args), key);
}

/** Response text called each model: press callId- Put it on.text The increase in the channel is then put together.*/
export function repliedTexts(events: readonly EventEnvelope[]): Map<ModelCallId, string> {
  const out = new Map<ModelCallId, string>();
  for (const e of events) {
    if (isEvent(e, 'model.output_delta') && e.data.channel === 'text') out.set(e.data.callId, (out.get(e.data.callId) ?? '') + e.data.text.modelText);
  }
  return out;
}

export async function blobText(s: Scenario, ref: BlobRef): Promise<string> {
  const opened = await s.journal().blobs.open(ref);
  if ('purged' in opened) throw new Error(`大块内容 ${ref.hash} 已清掉`);
  const chunks: Uint8Array[] = [];
  for await (const chunk of opened) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

export interface RecordedArtifact { artifactId: ArtifactId; kind: string; name: string; path?: string; blob?: BlobRef; sha256?: string; size?: number }

export function artifacts(events: readonly EventEnvelope[]): RecordedArtifact[] {
  const out: RecordedArtifact[] = [];
  for (const e of events) {
    if (!isEvent(e, 'artifact.recorded')) continue;
    const d = e.data;
    out.push({
      artifactId: d.artifactId, kind: d.kind, name: typeof d.name === 'string' ? d.name : d.name.modelText,
      ...(d.path === undefined ? {} : { path: d.path }), ...(d.blob === undefined ? {} : { blob: d.blob }),
      ...(d.sha256 === undefined ? {} : { sha256: d.sha256 }), ...(d.size === undefined ? {} : { size: d.size }),
    });
  }
  return out;
}
