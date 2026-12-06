// I confirm two messages from the channel (structure 02, section 8.2, frame 08, section 9.2) and a list of types of "which manage to walk the channel".
//
// Online messages are common: only titles, text, level, maturity, not "for which operation". The kind is used only in this machine service (striking events).
// `service.owner_confirm_declined`It's...`purpose`, the level of the dialogue box) so it's in one table: 08,02 is being revised, one is being deleted.
// Delete OWNER_CONFIRM_KIND_NAMES The name and...OWNER_CONFIRM_KINDS One line in it, the compiler will point out where it's still being used.
// There are only three remaining types: change of protected positions, approval of modified assembly lists, and clean-up of history (Section 7.5)e52b445).
import { integer, literal, named, oneOf, array, object, string, type Schema } from '../schema.js';

export type ConfirmLevel = 'normal' | 'high' | 'highest';
/**
 * busy: the starter has a confirmation box open and this is not delivered to you (02 Section 8.2)0e4850d;Section 7.5,9.2 ec5987d).
 * Service call back, 409.owner_confirm_busy No, I don't.service.owner_confirm_declined.
 */
export type ConfirmDecision = 'confirmed' | 'declined' | 'expired' | 'busy';

/** This machine service → Starter (shell or terminal).`id`is a string (02 § 8.2); pickFolders Removed (02).*/
export interface OwnerConfirmRequest {
  type: 'owner_confirm'; id: string;
  title: string;                 // System generation, without modeled text
  body: string[];                // kernel generated paragraphs, as they are
  level: ConfirmLevel;           // high- I'm gonna pick out "I understand" for you.highest The default button is "Close."
  expiresAt: number;             // EpochMs It's gonna be out in five minutes.
}

/**
 * Starter po-service.folders Removed (02).
 * No, I'm not.confirmId: Identified marking (I)service.owner_confirm_declined It's...confirmId It's a request.`id`(02 Section 14), original shell returns id Just do it.
*/
export interface OwnerConfirmResult {
  type: 'owner_confirm_result'; id: string; decision: ConfirmDecision;
}

/** The request I confirmed was cancelled after this long absence of a response (02 Section 8.2:5 minutes).*/
export const OWNER_CONFIRM_TTL_MS = 300_000;

const identifier = string({ minLength: 1, maxLength: 128 });

export const confirmLevel: Schema<ConfirmLevel> = named('ConfirmLevel', oneOf(['normal', 'high', 'highest']));
export const confirmDecision: Schema<ConfirmDecision> = named('ConfirmDecision', oneOf(['confirmed', 'declined', 'expired', 'busy']));

export const ownerConfirmRequest: Schema<OwnerConfirmRequest> = named('OwnerConfirmRequest', object({
  type: literal('owner_confirm'), id: identifier, title: string({ minLength: 1 }), body: array(string()), level: confirmLevel, expiresAt: integer({ min: 0 }),
}));

export const ownerConfirmResult: Schema<OwnerConfirmResult> = named('OwnerConfirmResult', object({
  type: literal('owner_confirm_result'), id: identifier, decision: confirmDecision
}));

/** When running alone, the confirmation to be entered in the terminal; the other content or expiry is cancelled (08 Section 7.5)e52b445). */
export const OWNER_CONFIRM_TERMINAL_WORD = '确认';

/** Type of name: use in kernel;`command`It's an 08, the corresponding order in Section 7.5.*/
export const OWNER_CONFIRM_KIND_NAMES = Object.freeze(['replace_slot', 'accept_assembly', 'journal_clear_all'] as const);
export type OwnerConfirmKind = (typeof OWNER_CONFIRM_KIND_NAMES)[number];

export interface OwnerConfirmKindEntry {
  command: string;                          // 08 Order name of Section 7.5
  level: ConfirmLevel | 'by_caller';       // by_caller: Levels given by caller (managing operations to take previews)AdminPreview.level,02)
  basis: string;                            // Basis, origin and award number
}

export const OWNER_CONFIRM_KINDS: Readonly<Record<OwnerConfirmKind, OwnerConfirmKindEntry>> = Object.freeze({
  replace_slot: { command: 'assembly.replaceSlot', level: 'by_caller', basis: '08 第 7.5 节；02 第 8.1 节（换受保护位置的担任者）' },
  accept_assembly: { command: 'assembly.accept', level: 'by_caller', basis: '08 第 7.5 节；02 第 8.1 节（认可被改过的装配清单）' },
  journal_clear_all: { command: 'journal.clearAll', level: 'highest', basis: '08 第 7.5 节第 7 条（Z-144）' },
});

export const ownerConfirmKind: Schema<OwnerConfirmKind> = named('OwnerConfirmKind', oneOf(OWNER_CONFIRM_KIND_NAMES));
