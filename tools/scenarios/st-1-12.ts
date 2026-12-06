// ST-1.12（10 第 12 节、12 第 4.5 节）模型这一侧的素材：脚本 1-external-image 的答复里有几种写法的外部图片和链接，
// 脚本 1-html-artifact 交付一个带脚本、内联事件属性和 javascript: 链接的 HTML。外部地址都是 .invalid 结尾，解析不出来。
// 这里只跑到交付、把记录里的原文取出来给测试比；界面不发请求、脚本不执行由 G 的界面用例和 H 的窗口检查判。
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

/** 脚本里第 turn 轮的答复文字。 */
export function scriptedText(script: ModelScript, turn: number): string {
  const text = script.models['solo']?.turns[turn]?.reply?.text;
  if (text === undefined) throw new Error(`脚本 ${script.name} 第 ${turn} 轮没有答复文字`);
  return text;
}

/** 脚本里第 turn 轮第 call 个工具调用的参数 key（字符串）。 */
export function scriptedArg(script: ModelScript, turn: number, call: number, key: string): unknown {
  return Reflect.get(Object(script.models['solo']?.turns[turn]?.reply?.toolCalls?.[call]?.args), key);
}

/** 每次模型调用的答复文字：按 callId 把 text 通道的增量依次拼起来。 */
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
