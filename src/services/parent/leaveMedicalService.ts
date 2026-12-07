import { apiClient } from '../api/apiClient';
import type {
  StagedEvidenceFile,
  EvidenceContentType,
} from '../custody/evidenceFileService';
export type LeaveMedicalReference = {
  evidenceId: string;
  revision: number;
  contentType: string;
  byteLength: number;
};
export type LeaveMedicalPage = {
  revision: number;
  items: LeaveMedicalReference[];
  prior: { revision: number; items: LeaveMedicalReference[] }[];
};
const path = (student: string, id: string) =>
  '/parent/me/children/' +
  encodeURIComponent(student) +
  '/leave-applications/' +
  encodeURIComponent(id) +
  '/medical';
const review = (id: string) =>
  '/principal/parent-leave-reviews/' + encodeURIComponent(id) + '/medical';
export const leaveMedicalService = {
  list: async (token: string, student: string, id: string) =>
    (
      await apiClient.request<{ data: LeaveMedicalPage }>(path(student, id), {
        token,
      })
    ).data,
  reviewer: async (token: string, id: string) =>
    (await apiClient.request<{ data: LeaveMedicalPage }>(review(id), { token }))
      .data,
  upload: (
    token: string,
    student: string,
    id: string,
    type: EvidenceContentType,
    file: StagedEvidenceFile,
    nonce: string,
    signal: AbortSignal,
    onProgress: (sent: number, total: number) => void,
  ) =>
    apiClient.requestFile<{ data: { evidenceId: string; status: string } }>(
      path(student, id),
      {
        token,
        path: file.path,
        contentType: type,
        idempotencyKey: nonce,
        signal,
        onProgress,
      },
    ),
  associate: async (
    token: string,
    student: string,
    id: string,
    body: {
      evidenceId: string;
      expectedRevision: number;
      applicationRevision: number;
      clientOperationId: string;
      action?: 'associate' | 'remove';
    },
  ) =>
    (
      await apiClient.request<{ data: { revision: number } }>(
        path(student, id) + '/associations',
        { token, method: 'POST', body },
      )
    ).data,
  download: (
    token: string,
    approvalId: string,
    evidenceId: string,
    signal: AbortSignal,
  ) =>
    apiClient.downloadPrivate(
      review(approvalId) + '/' + encodeURIComponent(evidenceId),
      { token, signal },
    ),
};
