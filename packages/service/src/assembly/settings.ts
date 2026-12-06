// Four of the sandboxes in the settings (08 Section 6.7)exec.*;06 Section 4.2: Each command of the built-in executing component is now taken, and the view is determined netAllowAll, work folder check when creating a task
// Read the same place.projection..of the B4) This is only taken from the view of the execution record settings Hand it over; the path is the original user's writing.
import type { ExecSettings } from '@product/exec';
import { commandSandboxSettings as fromWorld, type Settings } from '@product/projection';

function settingsOf(view: unknown): Readonly<Settings> {
  if (typeof view !== 'object' || view === null || !('settings' in view)) return {};
  const { settings } = view;
  return typeof settings === 'object' && settings !== null ? settings as Readonly<Settings> : {};
}

export function commandSandboxSettings(view: unknown): ExecSettings {
  return fromWorld({ settings: settingsOf(view) });
}
