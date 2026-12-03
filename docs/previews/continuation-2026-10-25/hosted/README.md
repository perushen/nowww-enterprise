# Hosted browser boundary

The reviewed source `5e1e418865de45b2e72da4dc86dd1b55cff4af05` has a READY isolated Vercel preview with all 41 canonical Prisma migrations verified remotely. This folder records an actual cloud Chromium attempt against the stable preview alias at 390/1280 widths in light/dark themes.

All four navigations stopped with `ERR_CERT_AUTHORITY_INVALID` at the environment proxy trust boundary before an application render. No screenshot or browser pass is claimed. TLS verification was not disabled. Existing earlier history records an automatic-review rejection of persistent Chromium proxy-CA installation; this continuation did not repeat or bypass it.

Vercel deployment protection independently requires authorized preview access. A build or an upstream protected response is not evidence of authenticated application behavior. Actual cloud GoTrue access also requires publishing the saved exact staging-host network change. See the [staging report](../../../evidence/continuation-2026-10-25/staging-release/README.md) for separately recorded strict-TLS build/runtime/metadata evidence and the [controlled component previews](../README.md) for bounded design review.
