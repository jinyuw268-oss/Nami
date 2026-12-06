// 回答框和补充指示框（07 第 5.4 节）：一个输入框加一个按钮。纯展示：草稿、在途、错误由使用方给。
import { TEST_IDS } from '../text/testIds.js';
import { AttachmentBar } from './AttachmentBar.js';
import { uploadsInProgress, type AttachmentRow } from './attachments.js';

export interface TextBoxProps {
  readonly value: string;
  readonly placeholder: string;
  readonly sendLabel: string;
  readonly busy: boolean;
  /** 与本机服务断开：发送停用，草稿还在。 */
  readonly frozen?: boolean;
  readonly errorText?: string;
  readonly testId: string;
  readonly onChange: (next: string) => void;
  readonly onSend: () => void;
  readonly attachments?: readonly AttachmentRow[];
  readonly onPickFiles?: (files: readonly File[]) => void;
  readonly onRemoveFile?: (id: string) => void;
}

export function TextBox(props: TextBoxProps) {
  const empty = props.value.trim() === '';
  const rows = props.attachments ?? [];
  const waiting = uploadsInProgress(rows);
  return (
    <form className="c-textbox" data-test={props.testId} onSubmit={(event) => { event.preventDefault(); if (!empty && !props.busy && !waiting) props.onSend(); }}>
      <textarea value={props.value} rows={2} placeholder={props.placeholder} onChange={(event) => { props.onChange(event.target.value); }} />
      <button type="submit" disabled={empty || props.busy || props.frozen === true || waiting}>{props.sendLabel}</button>
      <AttachmentBar rows={rows} disabled={props.frozen === true} onPick={(files) => { props.onPickFiles?.(files); }} onRemove={(id) => { props.onRemoveFile?.(id); }} />
      {props.errorText === undefined ? null : <p className="c-textbox__error" role="alert" data-test={TEST_IDS.textBoxError}>{props.errorText}</p>}
    </form>
  );
}
