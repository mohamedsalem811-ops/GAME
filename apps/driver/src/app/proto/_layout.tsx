import { Stack } from 'expo-router';
import { useTheme } from '@wasly/mobile';

export default function ProtoLayout() {
  const { colors } = useTheme();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }} />;
}
