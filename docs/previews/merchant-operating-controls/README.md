# Merchant operating-controls review

The current local compiled candidate is `ldqbv22dtYuwLAtIwvgMG`. The previous candidate baseline is `fc1acff`, build `jk_2Owv2KmcdCv4vO9peY`. Values, identity and API responses shown are explicitly synthetic; FreshStop is an intended pilot, not a confirmed operating agreement. No actual hours/capacity, merchant activation or provider approval is implied.

| Review | Evidence |
| --- | --- |
| Existing merchant page | [Before, 390px light](before-merchant-390-light.png) |
| Merchant pause/availability after the paid-order action | [After, 390px light](after-merchant-390-light.png) |
| Interrupted update requires persisted-state recovery | [390px dark](unknown-update-390-dark.png) |
| Operator schedule/limit review on a narrow phone | [320px light](operator-320-light.png) |
| Operator desktop layout | [1280px dark](operator-1280-dark.png) |
| Reasoned decisions and audit history | [390px light](operator-audit-390-light.png) |

The compiled merchant page retains the paid “Accept & prepare” action at document Y=542px on the 390px fixture; controls start at 642px and metrics at 1585px. Pausing leaves the existing paid action enabled. Across eight compiled width/theme groups, unknown updates remain locked until a deliberate read, followed by an explicit revision-checked decision. No automatic mutation retry is sent.

Thirty-two component groups cover merchant/operator layouts at 320/390/430/1280, both themes, keyboard/focus and contrast where sampled, plus malformed responses, account/target changes, uncertain updates and stale revisions. The operator screenshots are actual source components with controlled Next links, identity and HTTP; the actual protected admin route returned 503 without a hosted authenticated session. They are not hosted operator acceptance. Real devices, screen-reader acceptance and actual commercial/operating values remain open.

[Current operations](../../PILOT_OPERATIONS.md) · [Release readiness](../../PILOT_RELEASE_READINESS.md) · [Image manifest](manifest.json)
