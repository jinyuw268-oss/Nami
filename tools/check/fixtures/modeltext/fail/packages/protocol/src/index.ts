export interface BlobRef { hash: string; size: number; mime: string }
export interface ModelText { readonly modelText: string; readonly truncated?: boolean; readonly fullRef?: BlobRef }
