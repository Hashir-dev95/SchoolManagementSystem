import PrincipalSubstitutionsScreen from '../screens/principal/PrincipalSubstitutionsScreen';
import RoomsScreen from '../screens/admin/RoomsScreen';
import PrincipalAttendanceReviewScreen from '../screens/principal/PrincipalAttendanceReviewScreen';
import PrincipalAttendanceScreen from '../screens/principal/PrincipalAttendanceScreen';
import PrincipalAttendanceSessionScreen from '../screens/principal/PrincipalAttendanceSessionScreen';
import PrincipalAttendancePatternsScreen from '../screens/principal/PrincipalAttendancePatternsScreen';
import type {AttendanceView} from '../services/principal/attendanceOversightService';
import React from 'react';
import TeacherAssignmentAdminScreen from '../screens/admin/TeacherAssignmentAdminScreen';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import type { ApprovalRequest } from '../services/principal/principalService';
import ApprovalDetailScreen from '../screens/principal/ApprovalDetailScreen';
import PrincipalParentLeaveReviewScreen from '../screens/principal/PrincipalParentLeaveReviewScreen';
import PrincipalPickupAuthorizationReviewScreen from '../screens/principal/PrincipalPickupAuthorizationReviewScreen';
import PrincipalEarlyExitReviewScreen from '../screens/principal/PrincipalEarlyExitReviewScreen';
import NoticeDetailScreen from '../screens/principal/NoticeDetailScreen';
import PrincipalWorkspaceScreen from '../screens/principal/PrincipalWorkspaceScreen';
import PrincipalTasksScreen from '../screens/principal/PrincipalTasksScreen';
import PrincipalTaskDetailScreen from '../screens/principal/PrincipalTaskDetailScreen';
import AssignPrincipalTaskScreen from '../screens/principal/AssignPrincipalTaskScreen';
import PrincipalSafetyOverviewScreen from '../screens/principal/PrincipalSafetyOverviewScreen';
import PrincipalSafetyDetailScreen from '../screens/principal/PrincipalSafetyDetailScreen';
import PrincipalResultsScreen from '../screens/principal/PrincipalResultsScreen';
import PrincipalResultModerationScreen from '../screens/principal/PrincipalResultModerationScreen';
import StudentEnrollmentScreen from '../screens/principal/StudentEnrollmentScreen';
import AcademicSetupScreen from '../screens/admin/AcademicSetupScreen';
import TimetableAdminScreen from '../screens/admin/TimetableAdminScreen';
import PrincipalCustodyRecordsScreen from '../screens/principal/PrincipalCustodyRecordsScreen';
import NotificationInboxScreen from '../screens/notifications/NotificationInboxScreen';
import PrincipalAppointmentsScreen from '../screens/principal/PrincipalAppointmentsScreen';
import CounselorAppointmentAssignmentsScreen from '../screens/principal/CounselorAppointmentAssignmentsScreen';
import HelpdeskStaffScreen from '../screens/helpdesk/HelpdeskStaffScreen';
import PrincipalStudyMaterialReviewsScreen from '../screens/principal/PrincipalStudyMaterialReviewsScreen';
import PrincipalStudentServicesScreen from '../screens/principal/PrincipalStudentServicesScreen';
import Hfin1PayrollScreen from '../screens/finance/Hfin1PayrollScreen';
import LanguageSettingsScreen from '../components/settings/LanguageSettingsScreen';
import {useLocalization} from '../context/LocalizationContext';
import {translateLabel} from '../localization/catalog';

export type PrincipalStackParamList = {
  Rooms: undefined;
  TimetableAdmin: undefined;
  Substitutions: undefined;
  StudentsEnrollment: undefined;
  AcademicSetup: undefined;
  AssignTeacher: {teacherId?: string} | undefined;
  PrincipalWorkspace: undefined;
  AppSettings: undefined;
  PrincipalAppointments: undefined;
  CounselorAppointmentAssignments: undefined;
  AttendanceReview: { approvalId: string };
  Attendance: undefined;
  AttendanceSession: {periodId:string;date:string;mode?:AttendanceView};
  AttendancePatterns: {from?:string;until?:string;classId?:string;sectionId?:string;subjectId?:string;teacherId?:string} | undefined;
  ApprovalDetail: { request: ApprovalRequest };
  ParentLeaveReview: { approvalId: string };
  PickupAuthorizationReviews: undefined;
  PickupAuthorizationReview: { approvalId: string };
  CustodyRecords: {kind:'student'|'collector'; scopeId:string; enrollmentId?:string; recordId?:string};
  PrincipalNotifications: undefined;
  EarlyExitReviews: undefined;
  EarlyExitReview: { approvalId: string };
  NoticeDetail: { noticeId: string };
  Tasks: undefined;
  TaskDetail: { taskId: string; createdMessage?: string };
  AssignTask: undefined;
  SafetyOverview: undefined;
  SafetyDetail: { alertId: string };
  Results: undefined;
  ResultModeration: {approvalId: string};
  Helpdesk: undefined;
  PrincipalStudyMaterialReviews: undefined;
  PrincipalStudentServices: undefined;
  Hfin1Payroll: undefined;
};

const Stack = createNativeStackNavigator<PrincipalStackParamList>();

export default function PrincipalNavigator() {
  const {t, language} = useLocalization();
  return (
    <Stack.Navigator initialRouteName="PrincipalWorkspace" screenOptions={{ headerShown: false }}>
      <Stack.Screen name="Rooms" component={RoomsScreen} options={{headerShown: true, title: translateLabel(language, "Rooms"), headerStyle: {backgroundColor: '#fbf9f4'}, headerTintColor: '#23595a', headerShadowVisible: false}} />
      <Stack.Screen name="Substitutions" component={PrincipalSubstitutionsScreen} options={{headerShown: true, title: translateLabel(language, "Substitutions")}} />
      <Stack.Screen name="TimetableAdmin" component={TimetableAdminScreen} options={{headerShown: true, title: translateLabel(language, "Timetable Scheduling")}} />
      <Stack.Screen name="StudentsEnrollment" component={StudentEnrollmentScreen} options={{headerShown: true, title: translateLabel(language, "Students & Enrollment"), headerStyle: {backgroundColor: '#fbf9f4'}, headerTintColor: '#23595a', headerShadowVisible: false}} />
      <Stack.Screen name="AcademicSetup" component={AcademicSetupScreen} options={{headerShown: true, title: translateLabel(language, "Academic Setup"), headerStyle: {backgroundColor: '#fbf9f4'}, headerTintColor: '#23595a', headerShadowVisible: false}} />
      <Stack.Screen
        name="PrincipalWorkspace"
        component={PrincipalWorkspaceScreen}
      />
      <Stack.Screen name="AppSettings" component={LanguageSettingsScreen} options={{headerShown:true,title: t('settings')}} />
      <Stack.Screen name="PrincipalAppointments" component={PrincipalAppointmentsScreen} options={{headerShown:true,title:translateLabel(language, "School appointments")}} />
      <Stack.Screen name="CounselorAppointmentAssignments" component={CounselorAppointmentAssignmentsScreen} options={{headerShown:true,title:translateLabel(language, "Counselor appointment scope")}} />
      <Stack.Screen
        name="AttendanceReview"
        component={PrincipalAttendanceReviewScreen}
        options={{headerShown:true,title:translateLabel(language, "Attendance Review")}}
      />
      <Stack.Screen name="ApprovalDetail" component={ApprovalDetailScreen} />
      <Stack.Screen name="PrincipalStudyMaterialReviews" component={PrincipalStudyMaterialReviewsScreen} options={{headerShown:true,title:translateLabel(language, "Study-material review")}} />
      <Stack.Screen name="PrincipalStudentServices" component={PrincipalStudentServicesScreen} options={{headerShown:true,title:translateLabel(language, "Library and activities")}} />
      <Stack.Screen name="Hfin1Payroll" component={Hfin1PayrollScreen} options={{headerShown:true,title:translateLabel(language, "Employment and payroll")}} />
      <Stack.Screen name="ParentLeaveReview" component={PrincipalParentLeaveReviewScreen} options={{headerShown: true, title: translateLabel(language, "Parent leave review")}} />
      <Stack.Screen name="PickupAuthorizationReviews" component={PrincipalPickupAuthorizationReviewScreen} options={{headerShown: true, title: translateLabel(language, "Pickup Authorization Reviews")}} />
      <Stack.Screen name="CustodyRecords" component={PrincipalCustodyRecordsScreen} options={{headerShown:true,title:translateLabel(language, "Custody and Collector Records")}} />
      <Stack.Screen name="PrincipalNotifications" component={NotificationInboxScreen} options={{headerShown:true,title:translateLabel(language, "Notifications")}} />
      <Stack.Screen name="EarlyExitReviews" component={PrincipalEarlyExitReviewScreen} options={{headerShown: true, title: translateLabel(language, "Early Exit Reviews")}} />
      <Stack.Screen name="EarlyExitReview" component={PrincipalEarlyExitReviewScreen} options={{headerShown: true, title: translateLabel(language, "Early Exit Review")}} />
      <Stack.Screen name="PickupAuthorizationReview" component={PrincipalPickupAuthorizationReviewScreen} options={{headerShown: true, title: translateLabel(language, "Pickup authorization review")}} />
      <Stack.Screen name="NoticeDetail" component={NoticeDetailScreen} />
      <Stack.Screen name="Tasks" component={PrincipalTasksScreen} />
      <Stack.Screen name="Helpdesk" component={HelpdeskStaffScreen} options={{headerShown:true,title:translateLabel(language, "School Helpdesk")}} />
      <Stack.Screen name="TaskDetail" component={PrincipalTaskDetailScreen} />
      <Stack.Screen name="AssignTask" component={AssignPrincipalTaskScreen} />
      <Stack.Screen
        name="SafetyOverview"
        component={PrincipalSafetyOverviewScreen}
      />
      <Stack.Screen
        name="SafetyDetail"
        component={PrincipalSafetyDetailScreen}
      />
      <Stack.Screen name="AssignTeacher" component={TeacherAssignmentAdminScreen} options={{headerShown:false}} />
      <Stack.Screen name="Results" component={PrincipalResultsScreen} options={{headerShown:true,title:translateLabel(language, "Results")}} />
      <Stack.Screen name="ResultModeration" component={PrincipalResultModerationScreen} options={{headerShown:true,title:translateLabel(language, "Marks moderation")}} />
      <Stack.Screen name="Attendance" component={PrincipalAttendanceScreen} options={{headerShown:true,title:translateLabel(language, "Attendance")}} />
      <Stack.Screen name="AttendanceSession" component={PrincipalAttendanceSessionScreen} options={{headerShown:true,title:translateLabel(language, "Attendance Session")}} />
      <Stack.Screen name="AttendancePatterns" component={PrincipalAttendancePatternsScreen} options={{headerShown:true,title:translateLabel(language, "Absence & Late Patterns")}} />
    </Stack.Navigator>
  );
}
