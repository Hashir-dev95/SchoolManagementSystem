import React from 'react';
import {Text, View} from 'react-native';
import {Button, SectionCard} from '../hiraDashboard';
import {colors, spacing, typography} from '../../theme/hiraDashboard';
import type {EvidenceReceipt} from '../../services/custody/useCustodyEvidence';
import type {SelectedEvidenceFile} from '../../services/custody/evidenceFileService';

function statusText(receipt: EvidenceReceipt): string {
  const labels = {
    intent: 'Upload recorded; processing has not finished',
    quarantined: 'Document is being checked',
    available: 'Document is ready to attach',
    failed: 'Document processing failed',
    deletion_pending: 'Document removal is pending',
    deleted: 'Document removed',
  } as const;
  return `${labels[receipt.data.status]}${receipt.associated ? ' · attached to this record' : ' · not attached'}`;
}

export default function ParentEvidencePanel(props: {
  selected: SelectedEvidenceFile | null;
  receipt: EvidenceReceipt | null;
  busy: boolean;
  uploading: boolean;
  progress: number | null;
  error: string | null;
  notice: string;
  canManage: boolean;
  onSelect: () => void;
  onRemove: () => void;
  onUpload: () => void;
  onCancelUpload: () => void;
  onAssociate: () => void;
}) {
  return <SectionCard title="Supporting documents">
    <Text style={s.note}>Choose a PDF, PNG or JPEG up to 10 MB. Uploading and attaching are separate steps. The school checks each document. A document does not verify custody or allow release.</Text>
    <Text style={s.steps}>1  Select document     2  Upload     3  Attach</Text>
    {props.selected ? <View style={s.row}>
      <Text style={s.title}>Selected {props.selected.displayType} document</Text>
      <Text style={s.note}>{props.selected.reportedSize === null ? 'Actual size will be checked before upload.' : `Picker reported ${formatSize(props.selected.reportedSize)}; actual bytes are checked before upload.`}</Text>
      <Button title="Remove selected document" variant="secondary" disabled={props.busy} onPress={props.onRemove}/>
      <Button title="Upload protected evidence" disabled={!props.canManage || props.busy} onPress={()=>{props.onUpload();}}/>
      {props.uploading ? <Button title="Cancel upload" variant="secondary" onPress={props.onCancelUpload}/> : null}
    </View> : <Button title="Select protected evidence" variant="secondary" disabled={!props.canManage || props.busy} onPress={()=>{props.onSelect();}}/>}
    {props.busy ? <Text accessibilityRole="progressbar" accessibilityLabel={props.progress === null ? 'Evidence transfer in progress' : `Evidence upload ${props.progress}%`} style={s.note}>{props.progress === null ? 'Preparing or sending evidence…' : `Uploading ${props.progress}%`}</Text> : null}
    {props.receipt ? <View style={s.row}>
      <Text style={s.title}>{props.receipt.data.contentType ?? 'Protected evidence'} · {props.receipt.data.byteLength === null ? 'size unavailable' : formatSize(props.receipt.data.byteLength)}</Text>
      <Text style={s.note}>{statusText(props.receipt)}. This is the last status returned by the evidence service.</Text>
      {!props.receipt.associated ? <Button title="Associate uploaded evidence" disabled={!props.canManage || props.busy} onPress={()=>{props.onAssociate();}}/> : null}
    </View> : null}
    {props.error ? <Text accessibilityRole="alert" style={s.error}>{props.error}</Text> : null}
    {props.notice ? <Text accessibilityRole="alert" style={s.note}>{props.notice}</Text> : null}
  </SectionCard>;
}

function formatSize(bytes: number) {
  return bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1_000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`;
}

const s = {
  row: {paddingVertical: spacing.sm, borderTopWidth: 1, borderColor: colors.border, marginTop: spacing.sm},
  title: {...typography.body, color: colors.ink, fontWeight: '700' as const},
  note: {...typography.caption, color: colors.muted, marginVertical: spacing.xs},
  steps: {...typography.small, color: colors.primary, fontWeight: '600' as const, marginVertical: spacing.sm},
  error: {...typography.caption, color: colors.danger.text, marginVertical: spacing.xs},
};
