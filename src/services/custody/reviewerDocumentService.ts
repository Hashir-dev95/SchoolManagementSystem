import {NativeModules, Platform} from 'react-native';
import {apiClient, type PrivateDownload} from '../api/apiClient';
import type {RecordKind} from './custodyRecordService';

type PdfPage = {image: string; pageCount: number};
const pathFor = (kind: RecordKind, recordId: string, evidenceId: string) =>
  `/principal/${kind === 'student' ? 'custody-records' : 'collector-verification-records'}/${encodeURIComponent(recordId)}/evidence/${encodeURIComponent(evidenceId)}`;

export const reviewerDocumentService = {
  download: (token: string, kind: RecordKind, recordId: string, evidenceId: string, signal?: AbortSignal,
    onProgress?: (received: number, total: number) => void) => {
    if (Platform.OS !== 'android') throw new Error('Document inspection is available in the Android app.');
    return apiClient.downloadPrivate(pathFor(kind, recordId, evidenceId), {token, signal, onProgress});
  },
  page: async (file: PrivateDownload, page: number): Promise<PdfPage> => {
    if (Platform.OS !== 'android' || file.contentType !== 'application/pdf' || !Number.isSafeInteger(page) || page < 0)
      throw new Error('PDF preview is unavailable.');
    const renderer = NativeModules.ProtectedDocumentRenderer as {renderPdfPage?: (path: string, page: number) => Promise<PdfPage>} | undefined;
    if (!renderer?.renderPdfPage) throw new Error('PDF preview is unavailable.');
    return renderer.renderPdfPage(file.path, page);
  },
};
