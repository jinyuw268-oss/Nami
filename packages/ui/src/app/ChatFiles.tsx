// 对话气泡下的附件（07 第 5.6 节）：名字是文本节点（防双向字符），图片用 blob.get 的字节做缩略图。
// 含密钥的在名字旁标“含密钥”。取不到字节就只留名字。
import { useEffect, useState } from 'react';
import type { UserAttachment } from '@product/protocol';
import { escapeInvisible } from '../text/escape.js';
import { TEST_IDS } from '../text/testIds.js';

const SECRET_TITLE = '这个文件里有你保存过的密钥；导出时默认不带它';

export function ChatFiles({
  items, load,
}: {
  readonly items: readonly UserAttachment[] | undefined;
  readonly load: ((hash: string) => Promise<Uint8Array>) | undefined;
}) {
  if (items === undefined || items.length === 0) return null;
  return (
    <ul className="c-attach__list" data-test={TEST_IDS.chatAttachments}>
      {items.map((item) => (
        <li key={item.ref} className="c-attach__row" data-test={TEST_IDS.chatAttachment} data-kind={item.kind} data-ref={item.ref}>
          <span>{escapeInvisible(item.name)}</span>
          {item.blob.containsSecret === true ? <small data-test={TEST_IDS.chatAttachmentSecret} title={SECRET_TITLE}>含密钥</small> : null}
          {item.kind === 'image' && load !== undefined ? <Thumb item={item} load={load} /> : null}
        </li>
      ))}
    </ul>
  );
}

function Thumb({ item, load }: { readonly item: UserAttachment; readonly load: (hash: string) => Promise<Uint8Array> }) {
  const [url, setUrl] = useState<string | undefined>();
  useEffect(() => {
    let alive = true;
    let current: string | undefined;
    // void：缩略图取不到就只留名字，不打断这条对话。
    void load(item.blob.hash).then((bytes) => {
      if (!alive) return;
      const copy = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(copy).set(bytes);
      current = URL.createObjectURL(new Blob([copy], { type: item.blob.mime }));
      setUrl(current);
    }, (error: unknown) => {
      // 预期失败：大块内容已清理或取不到，缩略图不显示，名字还在。
      if (!alive) return;
      if (error instanceof Error) return;
      throw error;
    });
    return () => {
      alive = false;
      if (current !== undefined) URL.revokeObjectURL(current);
    };
  }, [item.blob.hash, item.blob.mime, load]);
  if (url === undefined) return null;
  return <img className="c-attach__thumb" data-test={TEST_IDS.chatAttachmentThumb} alt={escapeInvisible(item.name)} src={url} />;
}
