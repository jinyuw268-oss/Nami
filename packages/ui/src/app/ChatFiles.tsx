// Annex under dialogue bubble (07 Section 5.6): name is text node (bi-directional character), image blob.get- Bytes to thumbnails.
// The key is marked by the name "the key". Only the name is left if you can't get the byte.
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
    // void: Leave a name without a thumbnail, without interrupting this conversation.
    void load(item.blob.hash).then((bytes) => {
      if (!alive) return;
      const copy = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(copy).set(bytes);
      current = URL.createObjectURL(new Blob([copy], { type: item.blob.mime }));
      setUrl(current);
    }, (error: unknown) => {
      // Expected failure: large pieces of content cleared or unavailable, thumbnails not shown, names still in place.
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
