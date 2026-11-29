import { act, renderHook } from '@testing-library/react-native';
import { AppState, Linking } from 'react-native';
import { useCameraPermissions } from 'expo-camera';
import { useShelfCameraPermission } from '../hooks/useShelfCameraPermission';

jest.mock('expo-camera', () => ({ useCameraPermissions: jest.fn() }));

const requestPermission = jest.fn();
const getPermission = jest.fn();
const denied = { granted: false, canAskAgain: true, status: 'denied', expires: 'never' };
const blocked = { ...denied, canAskAgain: false };
const granted = { ...denied, granted: true, status: 'granted' };
const mockCameraPermissions = useCameraPermissions as jest.Mock;

beforeEach(() => {
  requestPermission.mockReset().mockResolvedValue(granted);
  getPermission.mockReset().mockResolvedValue(granted);
  mockCameraPermissions.mockReturnValue([denied, requestPermission, getPermission]);
});

afterEach(() => jest.restoreAllMocks());

test('requests camera permission when Android can still show the dialog', async () => {
  const { result } = await renderHook(() => useShelfCameraPermission());
  await act(async () => { await result.current.allowCamera(); });
  expect(requestPermission).toHaveBeenCalledTimes(1);
  expect(result.current.permissionError).toBeNull();
  expect(result.current.requesting).toBe(false);
});

test('opens settings instead of silently requesting a permanently denied permission', async () => {
  mockCameraPermissions.mockReturnValue([blocked, requestPermission, getPermission]);
  const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
  const { result } = await renderHook(() => useShelfCameraPermission());
  expect(result.current.permissionBlocked).toBe(true);
  await act(async () => { await result.current.allowCamera(); });
  expect(openSettings).toHaveBeenCalledTimes(1);
  expect(requestPermission).not.toHaveBeenCalled();
});

test.each([denied, blocked])('explains a denied request (canAskAgain=$canAskAgain)', async (response) => {
  requestPermission.mockResolvedValue(response);
  const { result } = await renderHook(() => useShelfCameraPermission());
  await act(async () => { await result.current.allowCamera(); });
  expect(result.current.permissionError).toContain(response.canAskAgain ? 'не надано' : 'заблоковано');
});

test('shows an error when the native permission request fails', async () => {
  requestPermission.mockRejectedValue(new Error('native failure'));
  const { result } = await renderHook(() => useShelfCameraPermission());
  await act(async () => { await result.current.allowCamera(); });
  expect(result.current.permissionError).toContain('Не вдалося запитати');
  expect(result.current.requesting).toBe(false);
});

test('explains how to open settings manually if the settings link fails', async () => {
  mockCameraPermissions.mockReturnValue([blocked, requestPermission, getPermission]);
  jest.spyOn(Linking, 'openSettings').mockRejectedValue(new Error('settings unavailable'));
  const { result } = await renderHook(() => useShelfCameraPermission());
  await act(async () => { await result.current.allowCamera(); });
  expect(result.current.permissionError).toContain('Відкрийте їх вручну');
});

test('refreshes permissions on return from settings and removes its listener on unmount', async () => {
  const remove = jest.fn();
  const addListener = jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove });
  const { result, rerender, unmount } = await renderHook(() => useShelfCameraPermission());
  const onChange = addListener.mock.calls[0][1];
  await act(async () => { onChange('background'); });
  expect(getPermission).not.toHaveBeenCalled();
  await act(async () => { onChange('active'); });
  expect(getPermission).toHaveBeenCalledTimes(1);
  mockCameraPermissions.mockReturnValue([granted, requestPermission, getPermission]);
  await rerender({});
  expect(result.current.permission?.granted).toBe(true);
  expect(result.current.permissionBlocked).toBe(false);
  await unmount();
  expect(remove).toHaveBeenCalledTimes(1);
});

test('reports failure to refresh permissions after returning to the app', async () => {
  getPermission.mockRejectedValue(new Error('native failure'));
  const addListener = jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: jest.fn() });
  const { result } = await renderHook(() => useShelfCameraPermission());
  await act(async () => { addListener.mock.calls[0][1]('active'); });
  expect(result.current.permissionError).toContain('Не вдалося перевірити');
});

test('image picker cannot block the camera used by shelf capture', () => {
  const config = require('../../../app.json').expo;
  const picker = config.plugins.find((plugin: unknown[]) => Array.isArray(plugin) && plugin[0] === 'expo-image-picker');
  expect(picker[1].cameraPermission).not.toBe(false);
  expect(config.android.permissions).toContain('android.permission.CAMERA');
  expect(config.android.blockedPermissions).not.toContain('android.permission.CAMERA');
});
