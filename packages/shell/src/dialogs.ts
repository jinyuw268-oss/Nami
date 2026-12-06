// The interface between the two system dialogue boxes for shell shells. Real realization.Electron It's...dialog) at assembly; automatic testing is always fake, without a genuine dialogue box.
// dialogue box is mounted on the main window and blocked (mode); signal Once the trigger is off, we'll have to turn off the dialogue and return.

export interface ConfirmSpec {
  title: string;
  /** The kernel generated paragraph, as it stands, shows that the shell is intact.*/
  paragraphs: readonly string[];
  confirmLabel: string;
  cancelLabel: string;
  /** Which is the default for the return; highest Level Default "Closed" (02 § 8.2).*/
  defaultButton: 'confirm' | 'cancel';
  /** If you have value, just take a check box and press the rejection without ticking (high§ 8.2 )*/
  acknowledgeLabel?: string;
}

export interface ConfirmAnswer {
  button: 'confirm' | 'cancel';
  acknowledged: boolean;
}

export interface PickFolderSpec {
  title: string;
  multiple: boolean;
}

export interface AlertSpec {
  title: string;
  message: string;
  buttons: readonly string[];
  /** buttons The serial number of the default button in the button.*/
  defaultIndex: number;
}

export interface Dialogs {
  /** If you don't have a main window, you can still play it.buttons The serial number in it.*/
  alert(spec: AlertSpec): Promise<number>;
  /** By signal Return when off undefined. */
  confirm(spec: ConfirmSpec, signal: AbortSignal): Promise<ConfirmAnswer | undefined>;
  /** null: You're canceled (or by)signal Turn it off.*/
  pickFolder(spec: PickFolderSpec, signal: AbortSignal): Promise<readonly string[] | null>;
}
