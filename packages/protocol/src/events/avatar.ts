// avatar Events in the field (01 Section 3.9; complete data in 09 Section 11.1): in 09, generator avatars, observed, durable No mission, no.corr.
// Imported successfully written avatar.pack_imported (Same)id Replace it with only it.replaced=true;delete writing avatar.pack_removed;failure to write events (09 §6).
// This document only deals with the data format of events without touching on images: assets/locked/The next seven Zhang Li, DeepSeek Four positions, four legs, final bean bag.DOUBAO.png Just swipe, zoom, flip, don't redraw.
import { defineEvents } from '../catalog.js';
import { array, boolean, named, object, oneOf, optional, string, type Schema } from '../schema.js';
import { packId, sha256Hex, type PackId } from './shared.js';

/** Position Name (09 §3 PoseName: Four bases, five standards, and five options....The names of positions unknown in the list are ignored and suggested, so that's all there is to it.*/
export const POSE_NAMES = [
  'typing', 'raise_hand', 'walk_carry', 'error',
  'idle', 'think', 'operate', 'wait', 'done',
  'stand', 'walk', 'walk_left', 'walk_carry_left', 'hand_over',
] as const;
export type PoseName = (typeof POSE_NAMES)[number];
export const poseName: Schema<PoseName> = named('PoseName', oneOf(POSE_NAMES));

/** Import warning code (09 Section 5): Once a name is fixed, no name changes, no meaning changes, no new text is added (as it is then in the version).*/
export const AVATAR_WARNING_CODES = [
  'base_pose_missing', 'pose_unknown', 'pose_extra_frames', 'unlisted_file', 'portrait_white_background', 'brand_without_comparison',
  'brand_not_cleared', 'ai_tool_unknown', 'rects_overlap',
] as const;
export type AvatarWarningCode = (typeof AVATAR_WARNING_CODES)[number];

const LICENSE_KINDS = ['cc0', 'cc_by', 'permissive', 'custom', 'user_declared', 'unknown'] as const;
const CLEARANCES = ['not_checked', 'cleared', 'not_cleared'] as const;
const DISTRIBUTIONS = ['bundled', 'local_only'] as const;
// Semantic version Main... sub., modified with pre-published suffix (Section 09 2.2)version Section 2.1)
const SEMVER = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

/**
 * Section 11.1: license Remove LicenseInfo It's...kind and summary; brand Remove company and clearance- No branding;
 * contentHash Yes.`.verified`It's...SHA-256 (64-bit lowercase hexadecimal); warnings It's a warning code list.
 * Provisional: distribution Take the list of values, both of which are accepted (all imported packages are by local_only Treatment, 09 Section 2.5, is a matter of import logic, not of events.
 */
export interface AvatarPackImportedData {
  packId: PackId;
  name: string;
  license: { kind: (typeof LICENSE_KINDS)[number]; summary: string };
  poses: PoseName[];
  version: string;
  hasChibi: boolean;
  brand?: { company: string; clearance: (typeof CLEARANCES)[number] };
  distribution: (typeof DISTRIBUTIONS)[number];
  contentHash: string;
  replaced: boolean;
  warnings: AvatarWarningCode[];
}
export const avatarPackImportedData: Schema<AvatarPackImportedData> = named('AvatarPackImportedData', object({
  packId,
  name: string({ minLength: 1 }),
  license: object({ kind: oneOf(LICENSE_KINDS), summary: string() }),
  poses: array(poseName),
  version: string({ pattern: SEMVER }),
  hasChibi: boolean(),
  brand: optional(object({ company: string({ minLength: 1 }), clearance: oneOf(CLEARANCES) })),
  distribution: oneOf(DISTRIBUTIONS),
  contentHash: sha256Hex,
  replaced: boolean(),
  warnings: array(oneOf(AVATAR_WARNING_CODES)),
}));

/** reason There's only one thing left.user (09 Section 11.1)*/
export interface AvatarPackRemovedData { packId: PackId; reason: 'user' }
export const avatarPackRemovedData: Schema<AvatarPackRemovedData> = named('AvatarPackRemovedData', object({
  packId, reason: oneOf(['user']),
}));

export interface AvatarEventData {
  'avatar.pack_imported': AvatarPackImportedData;
  'avatar.pack_removed': AvatarPackRemovedData;
}

export const AVATAR_EVENTS = defineEvents<AvatarEventData>({
  'avatar.pack_imported': { owner: '09', producers: ['avatars'], scope: [], corr: 'none', payload: avatarPackImportedData, blobs: 'none' },
  'avatar.pack_removed': { owner: '09', producers: ['avatars'], scope: [], corr: 'none', payload: avatarPackRemovedData, blobs: 'none' },
});
