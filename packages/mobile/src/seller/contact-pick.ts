import { requireOptionalNativeModule } from 'expo';

/** In builds that include the contacts module; older builds (updated over the air) don't show the button. */
export const canPickContact = requireOptionalNativeModule('ExpoContactsNext') !== null;

/** Opens the phone's own contact picker: no permission to read the whole address book is needed. */
export async function pickContact(): Promise<{ name: string; phones: string[] } | null> {
  if (!canPickContact) return null;
  // Loaded only here, so a build without the module never touches it.
  const { Contact } = require('expo-contacts') as typeof import('expo-contacts');
  const c = await Contact.presentPicker();
  if (!c) return null;
  const [name, phones] = await Promise.all([c.getFullName().catch(() => ''), c.getPhones().catch(() => [])]);
  return { name: name.trim(), phones: phones.map((p) => p.number ?? '').filter(Boolean) };
}
