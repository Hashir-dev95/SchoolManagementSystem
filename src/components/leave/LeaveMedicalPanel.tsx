import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Text, Image, Modal, StyleSheet } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { getUUID } from 'react-native-blob-util';
import { useAuth } from '../../context/AuthContext';
import { ApiError, type PrivateDownload } from '../../services/api/apiClient';
import {
  leaveMedicalService as service,
  type LeaveMedicalPage,
  type LeaveMedicalReference,
} from '../../services/parent/leaveMedicalService';
import {
  selectEvidenceDocument,
  stageEvidenceBounded,
  cleanupStagedEvidence,
  EvidenceFileError,
  type SelectedEvidenceFile,
} from '../../services/custody/evidenceFileService';
import { reviewerDocumentService } from '../../services/custody/reviewerDocumentService';
import { Button, SectionCard, DashboardShell } from '../hiraDashboard';
type Props = {
  studentId?: string;
  applicationId?: string;
  applicationRevision?: number;
  state?: string;
  approvalId?: string;
};
export default function LeaveMedicalPanel(props: Props) {
  const { user, accessToken, logout } = useAuth();
  if (!user || !accessToken) return null;
  return (
    <Panel
      key={[
        user.id,
        user.role,
        user.branchId,
        accessToken,
        props.applicationId,
        props.studentId,
        props.approvalId,
        props.applicationRevision,
      ].join(':')}
      {...props}
      token={accessToken}
      role={user.role}
      logout={logout}
    />
  );
}
function Panel({
  studentId,
  applicationId,
  applicationRevision,
  state,
  approvalId,
  token,
  role,
  logout,
}: Props & { token: string; role: string; logout: () => Promise<void> }) {
  const epoch = useRef(0),
    viewerEpoch = useRef(0),
    busy = useRef(false),
    file = useRef<SelectedEvidenceFile | null>(null),
    controller = useRef<AbortController | null>(null),
    nonce = useRef<{ key: string; id: string } | null>(null),
    assoc = useRef<{ key: string; id: string } | null>(null),
    privateFile = useRef<PrivateDownload | null>(null);
  const [page, setPage] = useState<LeaveMedicalPage | null>(null),
    [selected, setSelected] = useState(''),
    [message, setMessage] = useState(''),
    [working, setWorking] = useState(false),
    [receipt, setReceipt] = useState<{
      evidenceId: string;
      status: string;
    } | null>(null),
    [preview, setPreview] = useState(''),
    [viewer, setViewer] = useState<PrivateDownload | null>(null),
    [pageNo, setPageNo] = useState(0),
    [pageCount, setPageCount] = useState(0);
  const editable =
    role === 'parent' && ['draft', 'changes_requested'].includes(state ?? '');
  const close = useCallback(() => {
    viewerEpoch.current++;
    controller.current?.abort();
    const old = privateFile.current;
    privateFile.current = null;
    old?.dispose().catch(() => undefined);
    setViewer(null);
    setPreview('');
  }, []);
  const failure = useCallback(
    (e: unknown) => {
      setMessage(
        e instanceof EvidenceFileError
          ? e.message
          : e instanceof ApiError && e.status === 503
          ? 'Protected medical evidence is unavailable. You can continue ordinary leave without documents.'
          : e instanceof ApiError && e.status === 409
          ? 'Leave evidence changed. Refresh before continuing.'
          : 'Medical document unavailable. Retry safely.',
      );
      if (e instanceof ApiError && [401, 403, 404].includes(e.status)) {
        setPage(null);
        setReceipt(null);
        file.current?.dispose().catch(() => undefined);
        file.current = null;
        nonce.current = null;
        assoc.current = null;
        setSelected('');
        close();
        if (e.status === 401) logout().catch(() => undefined);
      }
      if (e instanceof ApiError && e.status === 409) setPage(null);
    },
    [close, logout],
  );
  const load = useCallback(async () => {
    const ticket = ++epoch.current;
    setPage(null);
    try {
      const next =
        role === 'principal' && approvalId
          ? await service.reviewer(token, approvalId)
          : studentId && applicationId
          ? await service.list(token, studentId, applicationId)
          : null;
      if (ticket === epoch.current) setPage(next);
    } catch (e) {
      if (ticket === epoch.current) failure(e);
    }
  }, [role, approvalId, token, studentId, applicationId, failure]);
  useFocusEffect(
    useCallback(() => {
      load();
      return () => {
        epoch.current++;
        controller.current?.abort();
        file.current?.dispose().catch(() => undefined);
        file.current = null;
        close();
        setPage(null);
        setSelected('');
        setReceipt(null);
      };
    }, [load, close]),
  );
  useEffect(
    () => () => {
      epoch.current++;
      controller.current?.abort();
      file.current?.dispose().catch(() => undefined);
      privateFile.current?.dispose().catch(() => undefined);
    },
    [],
  );
  const select = async () => {
    if (busy.current) return;
    busy.current = true;
    setWorking(true);
    const ticket = epoch.current;
    try {
      const next = await selectEvidenceDocument();
      if (ticket !== epoch.current) {
        await next?.dispose();
        return;
      }
      if (!next) return;
      await file.current?.dispose();
      if (ticket !== epoch.current) {
        await next.dispose();
        return;
      }
      file.current = next;
      nonce.current = null;
      setReceipt(null);
      setSelected(next.displayType + ' selected');
    } catch (e) {
      if (ticket === epoch.current) failure(e);
    } finally {
      busy.current = false;
      if (ticket === epoch.current) setWorking(false);
    }
  };
  const upload = async () => {
    const selectedFile = file.current;
    if (
      busy.current ||
      !selectedFile ||
      !editable ||
      !studentId ||
      !applicationId
    )
      return;
    const ticket = epoch.current;
    busy.current = true;
    setWorking(true);
    const abort = new AbortController();
    controller.current = abort;
    let staged: Awaited<ReturnType<typeof stageEvidenceBounded>> | null = null;
    try {
      staged = await stageEvidenceBounded(selectedFile, abort.signal);
      if (ticket !== epoch.current || abort.signal.aborted) return;
      const key = selectedFile.selectionId + ':' + staged.sha256;
      if (nonce.current?.key !== key) nonce.current = { key, id: getUUID() };
      const result = await service.upload(
        token,
        studentId,
        applicationId,
        selectedFile.contentType,
        staged,
        nonce.current.id,
        abort.signal,
        (sent, total) => {
          if (ticket === epoch.current)
            setMessage(
              'Uploading ' +
                Math.round((sent / Math.max(total, 1)) * 100) +
                '%',
            );
        },
      );
      if (ticket === epoch.current) {
        setReceipt(result.data);
        setMessage(
          result.data.status === 'available'
            ? 'Scanned evidence is available for separate association.'
            : 'Evidence is not accepted: ' + result.data.status,
        );
      }
    } catch (e) {
      if (ticket === epoch.current) failure(e);
    } finally {
      if (staged) await cleanupStagedEvidence(staged);
      busy.current = false;
      if (ticket === epoch.current) setWorking(false);
    }
  };
  const associate = async () => {
    if (
      busy.current ||
      !editable ||
      !page ||
      !receipt ||
      receipt.status !== 'available' ||
      !studentId ||
      !applicationId ||
      applicationRevision === undefined
    )
      return;
    busy.current = true;
    setWorking(true);
    const ticket = epoch.current,
      key = JSON.stringify([
        receipt.evidenceId,
        page.revision,
        applicationRevision,
      ]);
    if (assoc.current?.key !== key) assoc.current = { key, id: getUUID() };
    try {
      await service.associate(token, studentId, applicationId, {
        evidenceId: receipt.evidenceId,
        expectedRevision: page.revision,
        applicationRevision,
        clientOperationId: assoc.current.id,
      });
      if (ticket === epoch.current) {
        setReceipt(null);
        setMessage(
          'Supporting document associated. It does not approve leave.',
        );
        setWorking(false);
        await load();
      }
    } catch (e) {
      if (ticket === epoch.current) failure(e);
    } finally {
      busy.current = false;
      if (ticket === epoch.current) setWorking(false);
    }
  };
  const showPage = async (n: number) => {
    if (!privateFile.current) return;
    const ticket = epoch.current,
      view = viewerEpoch.current;
    try {
      const result = await reviewerDocumentService.page(privateFile.current, n);
      if (ticket === epoch.current && view === viewerEpoch.current) {
        setPreview(result.image);
        setPageNo(n);
        setPageCount(result.pageCount);
      }
    } catch (e) {
      if (ticket === epoch.current && view === viewerEpoch.current) failure(e);
    }
  };
  const remove = async (ref: LeaveMedicalReference) => {
    if (
      busy.current ||
      !editable ||
      !page ||
      !studentId ||
      !applicationId ||
      applicationRevision === undefined
    )
      return;
    const ticket = epoch.current;
    busy.current = true;
    setWorking(true);
    const key = JSON.stringify([
      'remove',
      ref.evidenceId,
      page.revision,
      applicationRevision,
    ]);
    if (assoc.current?.key !== key) assoc.current = { key, id: getUUID() };
    try {
      await service.associate(token, studentId, applicationId, {
        action: 'remove',
        evidenceId: ref.evidenceId,
        expectedRevision: page.revision,
        applicationRevision,
        clientOperationId: assoc.current.id,
      });
      if (ticket === epoch.current) {
        setWorking(false);
        setMessage(
          'Document removed from this editable cycle. Previous submitted history is retained.',
        );
        await load();
      }
    } catch (e) {
      if (ticket === epoch.current) failure(e);
    } finally {
      busy.current = false;
      if (ticket === epoch.current) setWorking(false);
    }
  };
  const inspect = async (ref: LeaveMedicalReference) => {
    if (busy.current || !approvalId) return;
    busy.current = true;
    setWorking(true);
    const ticket = epoch.current;
    close();
    const abort = new AbortController();
    controller.current = abort;
    try {
      const result = await service.download(
        token,
        approvalId,
        ref.evidenceId,
        abort.signal,
      );
      if (ticket !== epoch.current) {
        await result.dispose();
        return;
      }
      privateFile.current = result;
      setViewer(result);
      if (result.contentType === 'application/pdf') await showPage(0);
    } catch (e) {
      if (ticket === epoch.current) failure(e);
    } finally {
      busy.current = false;
      if (ticket === epoch.current) setWorking(false);
    }
  };
  const references = [
    ...(page?.items ?? []),
    ...(page?.prior ?? []).flatMap(p => p.items),
  ];
  return (
    <SectionCard title="Optional medical supporting documents">
      <Text>
        Documents support school review only. Ordinary leave does not require an
        attachment.
      </Text>
      {message ? <Text accessibilityRole="alert">{message}</Text> : null}
      {working ? (
        <Button
          title="Cancel medical document operation"
          onPress={() => controller.current?.abort()}
        />
      ) : null}
      <Button
        title="Refresh medical documents"
        disabled={working}
        onPress={() => load()}
      />
      {editable ? (
        <>
          <Button
            title="Select medical document"
            disabled={working}
            onPress={() => select()}
          />
          <Text>{selected}</Text>
          <Button
            title="Upload protected medical evidence"
            disabled={working || !selected}
            onPress={() => upload()}
          />
          <Button
            title="Associate scanned medical evidence"
            disabled={working || !page || receipt?.status !== 'available'}
            onPress={() => associate()}
          />
        </>
      ) : null}
      {references.map((r, i) => (
        <React.Fragment key={r.evidenceId + ':' + i}>
          <Text>
            Associated supporting document · {r.contentType} · {r.byteLength}{' '}
            bytes. Availability is rechecked on access.
          </Text>
          {editable && i < (page?.items.length ?? 0) ? (
            <Button
              title={'Remove current document ' + (i + 1)}
              disabled={working || !page}
              onPress={() => remove(r)}
            />
          ) : null}
          {role === 'principal' ? (
            <Button
              title={'Inspect medical supporting document ' + (i + 1)}
              disabled={working}
              onPress={() => inspect(r)}
            />
          ) : null}
        </React.Fragment>
      ))}
      <Modal visible={!!viewer} onRequestClose={close}>
        <DashboardShell>
          <Text>Private supporting document</Text>
          {viewer?.contentType === 'application/pdf' ? (
            <>
              <Image
                accessibilityLabel="Medical PDF page"
                source={{ uri: 'data:image/png;base64,' + preview }}
                style={styles.document}
                resizeMode="contain"
              />
              <Button
                title="Previous document page"
                disabled={pageNo === 0}
                onPress={() => showPage(pageNo - 1)}
              />
              <Button
                title="Next document page"
                disabled={pageNo + 1 >= pageCount}
                onPress={() => showPage(pageNo + 1)}
              />
            </>
          ) : viewer ? (
            <Image
              accessibilityLabel="Medical supporting image"
              source={{ uri: 'file://' + viewer.path }}
              style={styles.document}
              resizeMode="contain"
            />
          ) : null}
          <Button title="Close medical document" onPress={close} />
        </DashboardShell>
      </Modal>
    </SectionCard>
  );
}
const styles = StyleSheet.create({ document: { height: 500, width: '100%' } });
