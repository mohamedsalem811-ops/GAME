import { createAudioPlayer, setAudioModeAsync, AudioPlayer } from 'expo-audio';
import { Platform, Vibration } from 'react-native';

let player: AudioPlayer | null = null;

/**
 * A new offer on screen: Wasly's own chime (not the phone's usual ding) and a long buzz,
 * so a driver knows without looking that it is work, even in a pocket.
 */
export async function ringOffer() {
  Vibration.vibrate([0, 500, 250, 500, 250, 500]);
  if (Platform.OS === 'web') return;
  try {
    await setAudioModeAsync({ playsInSilentMode: true });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    player ??= createAudioPlayer(require('../../assets/offer.wav'));
    await player.seekTo(0);
    player.play();
  } catch {
    // No sound (busy audio, old build): the buzz still tells them.
  }
}
