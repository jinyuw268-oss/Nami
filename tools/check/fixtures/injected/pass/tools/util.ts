// tools/No, I'm not.check:injected Within the scope of 11 Section 3.2: packages/)
export const started = Date.now();
export const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
