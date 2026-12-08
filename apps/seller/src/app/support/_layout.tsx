import { Stack } from 'expo-router';
import { useTheme } from '@wasly/mobile';

export default function SupportLayout() {
  const { colors } = useTheme();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }} />;
}
