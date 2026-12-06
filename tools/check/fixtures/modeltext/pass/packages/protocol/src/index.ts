export interface BlobRef { hash: string; size: number; mime: string }
export interface ModelText { readonly modelText: string; readonly truncated?: boolean; readonly fullRef?: BlobRef }
export interface Schema<T> { name: string; check(value: unknown): { ok: true; value: T } | { ok: false } }
export declare const modelText: Schema<ModelText>;
