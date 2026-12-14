/**
 * One stored file in a list (My documents, a cheque's files): its name and what it is, opened with
 * a tap (downloaded with the session, then the share sheet or viewer: lib/attachments), and a
 * Download button beside it that keeps the file (the share sheet's "Save" on the phone, the
 * browser's downloads in the web app). A photo may open in the app's own viewer instead.
 */
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { downloadAttachment, openAttachment, type AttachmentFile } from '@/lib/attachments';
import { ltrIn } from '@/lib/bidi';
import { useI18n } from '@/lib/i18n';
import type { MessageKey } from '@/lib/messages';
import { Button, Row, Text } from './index';

type Busy = 'open' | 'download' | null;

/** Runs a file action with its busy state and the line saying it failed. */
export function useFileAction(file: AttachmentFile) {
  const [busy, setBusy] = useState<Busy>(null);
  const [failed, setFailed] = useState<MessageKey | null>(null);
  const run = (kind: Exclude<Busy, null>) => {
    if (busy) return;
    setBusy(kind);
    setFailed(null);
    // Called during the tap: the web app opens its tab here (see attachments.web.ts).
    (kind === 'open' ? openAttachment(file) : downloadAttachment(file))
      .catch(() => {
        setFailed(kind === 'open' ? 'file_open_failed' : 'file_download_failed');
      })
      .finally(() => {
        setBusy(null);
      });
  };
  return { busy, failed, run };
}

export function FileRow({
  file,
  details,
  onOpen,
  testID,
}: {
  file: AttachmentFile;
  /** One line under the name: its kind, unit, date. */
  details: string;
  /** Instead of downloading to open it (a photo shown in the app's viewer). */
  onOpen?: (() => void) | undefined;
  testID?: string | undefined;
}) {
  const { t: tr, lang } = useI18n();
  const { busy, failed, run } = useFileAction(file);
  const name = file.fileName || tr('documents_file');
  return (
    <View style={{ gap: 4, paddingVertical: 10 }} testID={testID}>
      <Row style={{ gap: 12 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tr('documents_open_named', { name })}
          accessibilityState={{ busy: busy === 'open' }}
          onPress={() => {
            if (onOpen) onOpen();
            else run('open');
          }}
          style={{
            flex: 1,
            gap: 2,
            minHeight: 44,
            justifyContent: 'center',
            opacity: busy === 'open' ? 0.5 : 1,
          }}
        >
          <Text weight="medium" color="primary" numberOfLines={2}>
            {ltrIn(lang, name)}
          </Text>
          {details ? (
            <Text variant="caption" color="soft" tnum>
              {details}
            </Text>
          ) : null}
        </Pressable>
        <Button
          title={tr('file_download')}
          variant="secondary"
          loading={busy === 'download'}
          accessibilityLabel={tr('documents_download_named', { name })}
          onPress={() => {
            run('download');
          }}
          style={{ minHeight: 40, paddingHorizontal: 12 }}
        />
      </Row>
      {failed ? (
        <Text variant="caption" color="danger" accessibilityLiveRegion="polite">
          {tr(failed)}
        </Text>
      ) : null}
    </View>
  );
}
