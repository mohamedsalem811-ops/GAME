import { Stack } from 'expo-router';
import { useTheme } from '@wasly/mobile';

export default function OrdersLayout() {
  const { colors } = useTheme();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }} />;
}
