export function assertRidePushBuildMode(
  env: Readonly<Record<string, string | undefined>>,
  args: readonly string[],
): boolean;

export function ridePushRehearsal(
  env: Readonly<Record<string, string | undefined>>,
  origin: URL,
): Promise<null | {file: Buffer; supabaseOrigin: string; expoProjectId: string; apiOrigin: string}>;

export function verifyRidePushExpoConfig(
  config: unknown,
  selected: {expoProjectId: string; apiOrigin: string},
): void;
