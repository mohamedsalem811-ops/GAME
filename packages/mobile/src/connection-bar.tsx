import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { connection } from './api';
import { useL } from './i18n';
import { Txt } from './ds';

/**
 * A thin bar at the top while the server can't be reached. It goes away by itself
 * with the next answer from the server, so screens that keep checking clear it.
 */
export function ConnectionBar() {
  const { L } = useL();
  const insets = useSafeAreaInsets();
  const [offline, setOffline] = useState(connection.offline);
  useEffect(() => connection.subscribe(setOffline), []);
  if (!offline) return null;
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={{ position: 'absolute', top: 0, left: 0, right: 0, paddingTop: insets.top + 4, paddingBottom: 6, paddingHorizontal: 16, backgroundColor: '#3A3A3A', zIndex: 100 }}
    >
      <Txt variant="small" style={{ color: '#FFFFFF', textAlign: 'center' }}>
        {L('لا يوجد اتصال. سنحاول مجددًا تلقائيًا.', 'No connection. We’ll keep trying.')}
      </Txt>
    </View>
  );
}
