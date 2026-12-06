// 附件条（07 第 5.6 节）：按钮、拖入、粘贴图片、名字、大小、进度、缩略图、去掉。样式只用已有的色和间距。
import { TEST_IDS } from '../text/testIds.js';
import { uploadsInProgress, type AttachmentRow } from './attachments.js';

export const ATTACHMENT_TEXTS = Object.freeze({
  add: '添加附件',
  remove: '去掉',
  uploading: '附件还在上传',
  bytes: (size: number): string => (size < 1024 ? `${size} B` : `${Math.ceil(size / 1024)} KB`),
});

function taken(list: FileList | null): File[] {
  return list === null ? [] : [...list];
}

export function AttachmentBar(props: {
  readonly rows: readonly AttachmentRow[];
  readonly disabled?: boolean;
  readonly onPick: (files: readonly File[]) => void;
  readonly onRemove: (id: string) => void;
}) {
  const T = ATTACHMENT_TEXTS;
  return (
    <div className="c-attach" data-test={TEST_IDS.attachmentStrip}
      onDragOver={(event) => { if ([...event.dataTransfer.types].includes('Files')) event.preventDefault(); }}
      onDrop={(event) => {
        const files = taken(event.dataTransfer.files);
        if (files.length === 0) return;
        event.preventDefault();
        props.onPick(files);
      }}
      onPaste={(event) => {
        const files = taken(event.clipboardData.files);
        if (files.length === 0) return;
        event.preventDefault();
        props.onPick(files);
      }}>
      <label className="c-attach__add">
        {T.add}
        <input type="file" multiple data-test={TEST_IDS.attachmentAdd} disabled={props.disabled === true}
          onChange={(event) => { props.onPick(taken(event.target.files)); event.target.value = ''; }} />
      </label>
      {props.rows.length === 0 ? null : (
        <ul className="c-attach__list">
          {props.rows.map((row) => (
            <li key={row.id} className="c-attach__row" data-test={TEST_IDS.attachmentItem} data-state={row.state} data-name={row.name}>
              {row.previewUrl === undefined ? null : <img className="c-attach__thumb" alt="" src={row.previewUrl} />}
              <span>{row.name}</span>
              <span>{T.bytes(row.size)}</span>
              {row.state === 'uploading' ? <span>{T.uploading}</span> : null}
              {row.state === 'failed' ? <span role="alert">{row.error}</span> : null}
              <button type="button" data-test={TEST_IDS.attachmentRemove} onClick={() => { props.onRemove(row.id); }}>{T.remove}</button>
            </li>
          ))}
        </ul>
      )}
      {uploadsInProgress(props.rows) ? <p className="c-attach__wait">{T.uploading}</p> : null}
    </div>
  );
}
