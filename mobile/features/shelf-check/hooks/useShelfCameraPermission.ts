import { useEffect, useState } from 'react';
import { AppState, Linking } from 'react-native';
import { useCameraPermissions } from 'expo-camera';

export function useShelfCameraPermission() {
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  const [requesting, setRequesting] = useState(false);
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const permissionBlocked = permission !== null && !permission.granted && !permission.canAskAgain;

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void getPermission().then(() => setPermissionError(null)).catch(() => {
          setPermissionError('Не вдалося перевірити доступ до камери. Спробуйте ще раз.');
        });
      }
    });
    return () => subscription.remove();
  }, [getPermission]);

  async function allowCamera() {
    if (requesting) return;
    setRequesting(true);
    setPermissionError(null);
    try {
      if (permissionBlocked) {
        await Linking.openSettings();
      } else {
        const response = await requestPermission();
        if (!response.granted) {
          setPermissionError(response.canAskAgain
            ? 'Доступ до камери не надано. Дозвольте його або оберіть фото з галереї.'
            : 'Доступ до камери заблоковано. У налаштуваннях застосунку відкрийте «Дозволи → Камера» та надайте доступ.');
        }
      }
    } catch {
      setPermissionError(permissionBlocked
        ? 'Не вдалося відкрити налаштування. Відкрийте їх вручну: ShelfGuard → Дозволи → Камера.'
        : 'Не вдалося запитати доступ до камери. Перевірте дозволи ShelfGuard у налаштуваннях телефона.');
    } finally {
      setRequesting(false);
    }
  }

  return { permission, permissionBlocked, requesting, permissionError, allowCamera };
}
