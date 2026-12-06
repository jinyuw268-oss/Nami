// ST-1.12 Model side material (scripts) 1-external-image,1-html-artifact: From task assignment to delivery, answer text and HTML It's on the record. The output is on the log.
// Here.G It's Boundaries Noodles Use Example and H The window check is ready, not the gold file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Scenario } from '../../scenarios/harness.js';
import {
  artifacts, blobText, externalImage, EXTERNAL_IMAGE_SCRIPT, HTML_ARTIFACT_SCRIPT, HTML_FILE, htmlArtifact, repliedTexts, scriptedArg, scriptedText,
} from '../../scenarios/st-1-12.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const INVALID_HOST = /https:\/\/st-1-12\.invalid\//g;

test('[ST-1.12] 1-external-image：答复文字连同外部图片和链接原样进记录，文字产出也是原文，跑到交付', async () => {
  const s = await Scenario.open({ root: ROOT, script: EXTERNAL_IMAGE_SCRIPT });
  try {
    const { events } = await externalImage(s);
    assert.ok(events.some((e) => e.type === 'task.completed'), `没交付：${events.slice(-8).map((e) => e.type).join(', ')}`);
    const text = scriptedText(s.script, 0);
    assert.equal(text.match(INVALID_HOST)?.length, 8, '八处外部地址都在脚本里');
    assert.ok([...repliedTexts(events).values()].includes(text), '答复文字一字不改进了记录');
    const [answer, ...more] = artifacts(events);
    assert.deepEqual(more, []);
    assert.ok(answer?.blob !== undefined && answer.kind === 'text');
    assert.equal(await blobText(s, answer.blob), text);
    assert.deepEqual(s.scriptedViolations(), []);
    await s.stop();
    const report = await s.verify();
    assert.equal(report.result, 'pass', JSON.stringify(report.invariants.filter((i) => i.status === 'fail' || i.status === 'not_checked')));
  } finally {
    await s.close();
  }
});

test('[ST-1.12] 1-html-artifact：带脚本的 HTML 原样写进工作文件夹、原样入库，产出登记成这一个文件', async () => {
  const s = await Scenario.open({ root: ROOT, script: HTML_ARTIFACT_SCRIPT });
  try {
    const { events } = await htmlArtifact(s);
    assert.ok(events.some((e) => e.type === 'task.completed'), `没交付：${events.slice(-8).map((e) => e.type).join(', ')}`);
    const html = scriptedArg(s.script, 0, 0, 'content');
    assert.equal(typeof html, 'string');
    for (const mark of ['<script>', 'onload=', 'onerror=', 'href="javascript:', 'ST112-SCRIPT-RAN', 'https://st-1-12.invalid/script-fetch']) {
      assert.ok(String(html).includes(mark), `脚本里的 HTML 有 ${mark}`);
    }
    assert.equal(fs.readFileSync(path.join(s.dirs.workspace, HTML_FILE), 'utf8'), html);
    const [file, ...more] = artifacts(events);
    assert.deepEqual(more, []);
    assert.ok(file?.blob !== undefined);
    assert.deepEqual([file.kind, file.name, file.path], ['file', HTML_FILE, path.join(s.dirs.workspace, HTML_FILE)]);
    assert.equal(file.sha256, createHash('sha256').update(String(html)).digest('hex'));
    assert.equal(await blobText(s, file.blob), html);
    assert.deepEqual(s.scriptedViolations(), []);
    await s.stop();
    const report = await s.verify();
    assert.equal(report.result, 'pass', JSON.stringify(report.invariants.filter((i) => i.status === 'fail' || i.status === 'not_checked')));
  } finally {
    await s.close();
  }
});
