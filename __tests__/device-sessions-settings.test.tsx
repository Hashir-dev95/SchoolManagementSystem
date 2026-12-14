jest.mock('react-native-blob-util', () => ({
  __esModule: true,
  default: {fs: {dirs: {DocumentDir: '/private/app/files'}, readFile: jest.fn().mockResolvedValue('{"language":"en"}'), writeFile: jest.fn().mockResolvedValue(1)}},
}));
jest.mock('../src/services/deviceSessionService', () => ({
  deviceSessionService: {list: jest.fn(), revoke: jest.fn()},
}));

import React, {useEffect, useRef} from 'react';
import Renderer, {act} from 'react-test-renderer';
import DeviceSessionsSection from '../src/components/settings/DeviceSessionsSection';
import {AuthProvider, useAuth} from '../src/context/AuthContext';
import {LocalizationProvider} from '../src/context/LocalizationContext';
import {deviceSessionService} from '../src/services/deviceSessionService';

const list = deviceSessionService.list as jest.Mock;
const revoke = deviceSessionService.revoke as jest.Mock;

function SetAccount() {
  const {login} = useAuth();
  const initialized = useRef(false);
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    login({id: 'account-a', email: 'synthetic@invalid', fullName: 'Synthetic', role: 'parent'} as any, 'token-a');
  }, [login]);
  return null;
}

const sessions = (revoked = false) => ({
  items: [
    {sessionId: 'current-id', label: 'School app session', createdAt: '2026-12-01T00:00:00.000Z', current: true, revoked: false, revokedAt: null},
    {sessionId: 'other-id', label: 'School app session', createdAt: '2026-12-02T00:00:00.000Z', current: false, revoked, revokedAt: revoked ? '2026-12-14T00:00:00.000Z' : null},
  ],
  total: 2,
  currentSessionPolicy: 'sign_out_only',
});

describe('account device sessions in existing Settings', () => {
  let tree: Renderer.ReactTestRenderer;
  beforeEach(() => {
    jest.clearAllMocks();
    list.mockResolvedValueOnce(sessions()).mockResolvedValue(sessions(true));
    revoke.mockResolvedValue(sessions(true).items[1]);
  });
  afterEach(async () => {if (tree) await act(async () => tree.unmount());});

  it('lists the current session, confirms revocation, and refreshes without exposing identifiers', async () => {
    await act(async () => {
      tree = Renderer.create(
        <LocalizationProvider>
          <AuthProvider>
            <SetAccount />
            <DeviceSessionsSection />
          </AuthProvider>
        </LocalizationProvider>,
      );
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(list).toHaveBeenCalledWith('token-a');
    const rendered = tree.root.findAll(node => typeof node.props.children === 'string')
      .map(node => node.props.children as string)
      .join(' ');
    expect(rendered).toContain('This sign-in · Current session');
    expect(rendered).not.toContain('current-id');
    expect(rendered).not.toContain('other-id');
    expect(tree.root.find(node => node.props.accessibilityLabel === 'End session')).toBeDefined();
    await act(async () => {
      tree.root.find(node => node.props.accessibilityLabel === 'End session').props.onPress();
    });
    expect(tree.root.findAll(node => node.props.accessibilityRole === 'header')
      .some(node => node.props.children === 'Revoke this session?')).toBe(true);
    await act(async () => {
      tree.root.find(node => node.props.accessibilityLabel === 'Revoke session').props.onPress();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(revoke).toHaveBeenCalledWith('token-a', 'other-id');
    expect(list).toHaveBeenCalledTimes(2);
    expect(tree.root.findAll(node => node.props.accessibilityLabel === 'End session')).toHaveLength(0);
  });
});
