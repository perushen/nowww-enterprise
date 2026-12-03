# Isolated Android pilot packaging — 25 October 2026

Source base: `2723c3888c290746b60a2bbc4cf7dff06553800d` plus this continuation. The exact final source hashes and Android Metro output digest are in `verification-summary.json`; the lead records the integrated commit. No existing source checkout, native project or lockfile was reset or replaced.

## Reproduced problem and correction

The prior pilot builder copied `mobile/` directly into a temporary root. Current mobile source imports sibling `lib/` modules, while its Metro configuration watches `../lib`. Reproducing that exact copy strategy and invoking the actual installed Expo 57.0.24 CLI offline for an Android JavaScript export failed: Metro could not stat `/tmp/lib` and its transformer could not construct. This was an executed packaging failure, not a hypothetical warning. The full pilot build's live bootstrap/network preflight was deliberately not invoked.

The builder now calls `preparePilotWorkspace`, which creates an owned temporary parent with `mobile/` and sibling `lib/`. It copies only the four explicitly required pure client modules: Noah context/privacy, checkout URL validation and provider-specific refund copy. It references the installed, locked mobile dependency directory rather than reinstalling or selecting the web app's dependencies. New client-shared imports require review of this explicit list and another actual export.

Copying excludes dotenv files, Firebase client configuration, `.npmrc`, credential/secrets JSON names, common Google/Firebase service-account JSON filename variants, signing formats including `.pfx`, generated native projects, Git metadata and build caches. Source symlinks and shared-source symlink escapes are rejected. This is an explicit exclusion policy, not a universal secret scanner; normal mobile application/configuration metadata is retained because the build needs it. The builder removes its owned workspace in `finally`, including generated internal signing material if later build stages throw. Helper-copy failures also remove only their newly created partial workspace.

## Executed evidence

- Four fast packaging tests passed. They execute a copied TypeScript consumer and its transitive sibling module through the real loader, verify dependency selection and original-source preservation, exclude synthetic private files/generated trees, and reject escaping source symlinks with partial-workspace cleanup.
- Native TypeScript, targeted ESLint and `git diff --check` passed.
- The actual Expo CLI produced an unmodified Android Metro JavaScript export with 53 assets and the four shared behaviours present. It used explicit synthetic public auth/API bindings, `EXPO_OFFLINE=1`, `EXPO_NO_DOTENV=1`, `--clear`, `--source-maps`, `--no-bytecode` and two workers. No Gradle, Android SDK download, EAS queue, real auth endpoint or production bootstrap was invoked. The final result records bundle bytes/digest and unchanged source hashes.
- A stronger separate copied-runtime probe modified only the owned copy of `redactNoahPrompt`'s actual return branch. Its marker appeared in the Android bundle; Metro's source map identified the sibling `../lib/` modules. The original 59 source inputs stayed unchanged and the temporary tree was removed. This controlled probe is not a release artifact.
- An earlier probe appended a global assignment to the copied module, but its marker was absent. That result alone could not distinguish optimization from resolution/cache behaviour. It is preserved as inconclusive evidence; no source-borrowing or cache root cause is claimed from it. The actual return-branch probe and source map supplied the stronger acceptance.

The exact local verification code is retained as `.mts.txt` evidence, with the working-directory-specific paths actually used. It is not application code or a new command the founder must run.

## Limits and next action

This verifies isolated source packaging and an Android JavaScript/assets export. It does **not** build an APK, generate current Android signing evidence, invoke Hermes bytecode, prove the native Gradle/plugin pipeline, verify Firebase push, install on a handset or establish payment/account/provider acceptance. The existing internal APK builder still requires its actual SDK, network bootstrap and signing/build prerequisites when separately run. Historical APK evidence cannot be relabelled as this source.

The next native-build action is to run the existing internal pilot builder against approved configuration once its SDK/build prerequisites and upstream public-bootstrap acceptance are available; preserve its isolated package/signature and verify the resulting exact artifact on a representative phone. No production app-store publication or paid build was performed here.
