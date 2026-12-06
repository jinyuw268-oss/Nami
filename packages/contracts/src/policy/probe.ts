// Control detection (05 Section 10.4): determination of the control fact, read by the secondary program before clicking and pressing (06b It's...ui.element_at, ui.focused).
import type { AppIdentity } from '@product/protocol';

export interface ElementProbe {
  /** The software gave any information about the controls.*/
  readable: boolean;
  /** The role of the auxiliary interface, such as buttons, text box.*/
  role?: string; subrole?: string;
  /** Name, title, first non-empty in the description, 200 words at most.*/
  label?: string;
  enabled?: boolean;
  /** Safety input box;no value read.*/
  secure?: boolean;
  windowTitle: string;
  app: AppIdentity;
  /** Role + text + summary of the window in which the role is located; check when sending.*/
  digest: string;
}
