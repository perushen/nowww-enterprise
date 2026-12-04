export function ridePushRehearsal(
  env: Readonly<Record<string, string | undefined>>,
  origin: URL,
): Promise<null | {file: Buffer; supabaseOrigin: string}>;
