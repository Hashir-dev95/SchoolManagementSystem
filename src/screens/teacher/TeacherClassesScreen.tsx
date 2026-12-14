import React from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import type {
  TeacherAssignment,
  TeacherTupleIds,
} from '../../services/teacher/teacherService';
import { assignmentLabel, LoadState, styles } from './teacherUi';
import { Button } from '../../components/hiraDashboard';
import { LocalizedText } from '../../components/localization/LocalizedText';

interface Props {
  assignments: TeacherAssignment[] | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  onOpenRoster: (ids: TeacherTupleIds) => void;
  onOpenAcademic?: (ids: TeacherTupleIds) => void;
  onOpenTimetable?: () => void;
}

export default function TeacherClassesScreen({
  assignments,
  loading,
  error,
  refresh,
  onOpenRoster,
  onOpenAcademic,
  onOpenTimetable,
}: Props) {
  return (
    <View style={styles.page}>
      <FlatList
        data={assignments ?? []}
        keyExtractor={item => item.assignmentId}
        contentContainerStyle={styles.content}
        refreshing={loading}
        onRefresh={() => {
          refresh();
        }}
        ListHeaderComponent={
          <View>
            <LocalizedText style={styles.title}>Assigned classes</LocalizedText>
            {onOpenTimetable ? (
              <Button title="Open timetable" localizeTitle onPress={onOpenTimetable} />
            ) : null}
            <LoadState loading={loading} error={error} retry={refresh} />
          </View>
        }
        ListEmptyComponent={
          !loading && !error ? (
            <Text style={styles.body}>No current class assignments.</Text>
          ) : null
        }
        renderItem={({ item }) => {
          const ids = {
            classId: item.classId,
            sectionId: item.sectionId,
            subjectId: item.subjectId,
          };
          return (
            <View style={styles.card}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Open class academics: ${assignmentLabel(item)}`}
                onPress={() => (onOpenAcademic ?? onOpenRoster)(ids)}
              >
                <Text style={styles.body}>{item.className} / Section {item.sectionName}</Text>
                <Text style={styles.muted}>{item.subjectName}</Text>
              </Pressable>
              <View>
                {onOpenAcademic ? (
                  <Button
                    title="Open class academics"
                    localizeTitle
                    onPress={() => onOpenAcademic(ids)}
                  />
                ) : null}
                <Button
                  title="Open assigned roster"
                  localizeTitle
                  onPress={() => onOpenRoster(ids)}
                />
              </View>
            </View>
          );
        }}
      />
    </View>
  );
}
