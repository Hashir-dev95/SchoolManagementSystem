import {useCallback, useEffect, useRef, useState} from 'react';
import {ApiError} from '../api/apiClient';
import {custodyErrorMessage, custodyRecordService, type EvidenceDto, type EvidenceType, type RecordKind} from './custodyRecordService';
import {cleanupStagedEvidence, EvidenceFileError, selectEvidenceDocument, stageEvidenceBounded, type SelectedEvidenceFile} from './evidenceFileService';

export type EvidenceReceipt = Readonly<{data: EvidenceDto; associated: boolean}>;

export function useCustodyEvidence(input: {
  scopeKey: string | null;
  token: string;
  kind: RecordKind;
  scopeId: string;
  recordId: string;
  expectedRevision: number;
  onDenied: (error: unknown) => void;
  onConflict: (error: unknown) => void;
  onAssociated: () => Promise<void>;
}) {
  const {scopeKey, token, kind, scopeId, recordId, expectedRevision, onDenied, onConflict, onAssociated} = input;
  const currentScope = useRef(scopeKey);
  currentScope.current = scopeKey;
  const alive = useRef(false);
  const selectedRef = useRef<SelectedEvidenceFile | null>(null);
  const activeController = useRef<AbortController | null>(null);
  const busyRef = useRef(false);
  const uploadOperation = useRef<{key: string; id: string} | null>(null);
  const associationOperation = useRef<{key: string; id: string} | null>(null);
  const [selected, setSelected] = useState<SelectedEvidenceFile | null>(null);
  const [receipt, setReceipt] = useState<EvidenceReceipt | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState('');

  const reset = useCallback(() => {
    activeController.current?.abort();
    activeController.current = null;
    uploadOperation.current = null;
    associationOperation.current = null;
    busyRef.current = false;
    const current = selectedRef.current;
    selectedRef.current = null;
    setSelected(null);
    setReceipt(null);
    setProgress(null);
    setBusy(false);
    setUploading(false);
    setError(null);
    setNotice('');
    if (current) current.dispose().catch(() => undefined);
  }, []);

  useEffect(() => {
    alive.current = true;
    reset();
    return () => {
      alive.current = false;
      activeController.current?.abort();
      activeController.current = null;
      const current = selectedRef.current;
      selectedRef.current = null;
      if (current) current.dispose().catch(() => undefined);
    };
  }, [scopeKey, reset]);

  const select = useCallback(async () => {
    if (!scopeKey || busyRef.current) return;
    const capturedScope = scopeKey;
    setError(null);
    setNotice('');
    try {
      const file = await selectEvidenceDocument();
      if (!file) return;
      if (!alive.current || currentScope.current !== capturedScope) {
        await file.dispose();
        return;
      }
      const previous = selectedRef.current;
      selectedRef.current = file;
      uploadOperation.current = null;
      setSelected(file);
      setProgress(null);
      if (previous) await previous.dispose();
    } catch (failure) {
      if (alive.current && currentScope.current === capturedScope) setError(failure instanceof EvidenceFileError ? failure.message : 'The selected document could not be accessed.');
    }
  }, [scopeKey]);

  const removeSelection = useCallback(() => {
    const current = selectedRef.current;
    selectedRef.current = null;
    uploadOperation.current = null;
    setSelected(null);
    setProgress(null);
    setError(null);
    if (current) current.dispose().catch(() => undefined);
  }, []);

  const upload = useCallback(async () => {
    const file = selectedRef.current;
    if (!file || !scopeKey || busyRef.current) return;
    const capturedScope = scopeKey;
    const controller = new AbortController();
    activeController.current = controller;
    busyRef.current = true;
    setBusy(true);
    setUploading(true);
    setProgress(null);
    setError(null);
    setNotice('');
    let staged: Awaited<ReturnType<typeof stageEvidenceBounded>> | null = null;
    try {
      staged = await stageEvidenceBounded(file, controller.signal);
      if (!alive.current || currentScope.current !== capturedScope || controller.signal.aborted) return;
      const operationKey = `${capturedScope}:${file.selectionId}:${staged.sha256}`;
      if (uploadOperation.current?.key !== operationKey) uploadOperation.current = {key: operationKey, id: custodyRecordService.operationId()};
      const operationId = uploadOperation.current.id;
      const response = await custodyRecordService.uploadEvidenceFile(token, kind, scopeId, recordId, file.contentType as EvidenceType, staged, operationId, {
        signal: controller.signal,
        onProgress: (sent, total) => {
          if (alive.current && currentScope.current === capturedScope && total > 0 && Number.isFinite(sent) && Number.isFinite(total)) {
            setProgress(Math.max(0, Math.min(100, Math.round(sent * 100 / total))));
          }
        },
      });
      if (!alive.current || currentScope.current !== capturedScope || controller.signal.aborted) return;
      setReceipt({data: response, associated: false});
      uploadOperation.current = null;
      setNotice('The evidence service accepted the upload. It is not associated with the record yet.');
      removeSelection();
    } catch (failure) {
      if (!alive.current || currentScope.current !== capturedScope || controller.signal.aborted) return;
      if (failure instanceof ApiError && [401, 403, 404].includes(failure.status)) {
        reset();
        onDenied(failure);
      } else {
        if (failure instanceof ApiError && failure.status === 409) Promise.resolve(onConflict(failure)).catch(() => undefined);
        setError(custodyErrorMessage(failure));
      }
    } finally {
      if (staged) await cleanupStagedEvidence(staged);
      if (activeController.current === controller) activeController.current = null;
      if (alive.current && currentScope.current === capturedScope) {
        busyRef.current = false;
        setBusy(false);
        setUploading(false);
        setProgress(null);
      }
    }
  }, [scopeKey, token, kind, scopeId, recordId, reset, onDenied, onConflict, removeSelection]);

  const cancelUpload = useCallback(() => {
    if (!busyRef.current || !activeController.current) return;
    setNotice('Upload canceled. The selected document is still available to retry.');
    activeController.current.abort();
  }, []);

  const associate = useCallback(async () => {
    if (!scopeKey || !receipt || receipt.associated || busyRef.current) return;
    const capturedScope = scopeKey;
    const operationKey = `${capturedScope}:${receipt.data.evidenceId}:${expectedRevision}`;
    if (associationOperation.current?.key !== operationKey) associationOperation.current = {key: operationKey, id: custodyRecordService.operationId()};
    const operationId = associationOperation.current.id;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setNotice('');
    try {
      await custodyRecordService.associateEvidence(token, kind, scopeId, recordId, receipt.data.evidenceId, expectedRevision, operationId);
      if (!alive.current || currentScope.current !== capturedScope) return;
      setReceipt(current => current ? {...current, associated: true} : current);
      associationOperation.current = null;
      setNotice('Evidence association was confirmed for this record.');
      await onAssociated();
    } catch (failure) {
      if (!alive.current || currentScope.current !== capturedScope) return;
      if (failure instanceof ApiError && [401, 403, 404].includes(failure.status)) {
        reset();
        onDenied(failure);
      } else {
        if (failure instanceof ApiError && failure.status === 409) Promise.resolve(onConflict(failure)).catch(() => undefined);
        setError(custodyErrorMessage(failure));
      }
    } finally {
      if (alive.current && currentScope.current === capturedScope) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }, [scopeKey, receipt, expectedRevision, token, kind, scopeId, recordId, onAssociated, onConflict, onDenied, reset]);

  return {selected, receipt, busy, uploading, progress, error, notice, select, removeSelection, upload, cancelUpload, associate, reset};
}
