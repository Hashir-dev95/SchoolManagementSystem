import React from 'react';
import Renderer, {act} from 'react-test-renderer';
import {Text} from 'react-native';
import Screen from '../src/screens/teacher/TeacherSupportTasksScreen';
import {assignedSupportTaskService, type AssignedSupportTask} from '../src/services/teacher/assignedSupportTaskService';

let mockRole = 'teacher';
let mockUserId = 'teacher-a';
const mockToken = 'synthetic-session-token';
jest.mock('../src/context/AuthContext', () => ({useAuth: () => ({user: {id: mockUserId, role: mockRole}, accessToken: mockToken})}));
jest.mock('@react-navigation/native', () => ({useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual('react').useEffect(callback, [callback])}));

const ownTask: AssignedSupportTask = {
  id: 'task-a', title: 'Prepare room', description: 'Arrange the synthetic classroom', priority: 'normal', status: 'pending',
  dueDate: null, completedAt: null, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
  assignedBy: 'Synthetic Principal', history: [], capabilities: {allowedActions: ['start', 'complete']},
};

describe('Teacher assigned school support tasks', () => {
  let tree: Renderer.ReactTestRenderer | undefined;
  beforeEach(() => {
    mockRole = 'teacher'; mockUserId = 'teacher-a';
    jest.spyOn(assignedSupportTaskService, 'list').mockResolvedValue([ownTask]);
    jest.spyOn(assignedSupportTaskService, 'detail').mockResolvedValue(ownTask);
    jest.spyOn(assignedSupportTaskService, 'act').mockResolvedValue({...ownTask, status: 'in_progress', capabilities: {allowedActions: ['complete']}});
  });
  afterEach(async () => {await act(async () => tree?.unmount()); tree = undefined; jest.restoreAllMocks();});
  const mount = async () => act(async () => {
    tree = Renderer.create(<Screen />);
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  const press = async (label: string) => act(async () => {
    const button = tree!.root.findAll(node => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === label)[0];
    expect(button).toBeDefined();
    button.props.onPress();
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  const textContent = () => tree!.root.findAllByType(Text).map(node => String(node.props.children ?? '')).join(' ');

  test('lists only the authenticated Teacher’s server-assigned tasks and loads protected detail', async () => {
    await mount();
    expect(assignedSupportTaskService.list).toHaveBeenCalledWith(mockToken, {});
    expect(textContent()).toContain('Prepare room');
    await press('Open task: Prepare room');
    expect(assignedSupportTaskService.detail).toHaveBeenCalledWith(mockToken, 'task-a');
    expect(textContent()).toContain('Synthetic Principal');
    expect(textContent()).toContain('Task history');
  });

  test('uses only server capabilities, prevents duplicate mutation and confirms completion', async () => {
    await mount();
    await press('Open task: Prepare room');
    await press('Start task');
    expect(assignedSupportTaskService.act).toHaveBeenCalledWith(mockToken, 'task-a', 'start');
    expect(textContent()).toContain('Mark complete');
    await press('Mark complete');
    expect(assignedSupportTaskService.act).toHaveBeenCalledTimes(1);
    await press('Complete task');
    expect(assignedSupportTaskService.act).toHaveBeenCalledWith(mockToken, 'task-a', 'complete');
    expect(assignedSupportTaskService.act).toHaveBeenCalledTimes(2);
  });

  test('does not request or display task data for another role', async () => {
    mockRole = 'student';
    await mount();
    expect(assignedSupportTaskService.list).not.toHaveBeenCalled();
    expect(textContent()).toContain('Assigned school tasks are unavailable for this account');
  });
});
