export function preflight(env: Record<string, string | undefined>, candidateSha: string | undefined, options?: {requireProbe?: boolean}): Array<{code:string;ok:boolean}>;
