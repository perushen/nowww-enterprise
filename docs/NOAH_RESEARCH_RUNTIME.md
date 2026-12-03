# Noah public research runtime

Source baseline: `d83a013ee21f0e2354f6c9cba1acfd394172a3a3`. This document describes the subsequent conversational-concierge changes in the connected checkout. Evidence was collected on 16 October 2026 in the cloud environment; it is not a claim of a new production deployment.

## What was actually observed

A read-only production conversation request to `https://nowww.co.za/api/agent/order` returned HTTP 200 for “Search the web for the history of Umkomaas”. Its `model` was `vertex-gemini-2.5-flash`, but the response said it could not browse and offered catalogue/services instead. This establishes that production inference worked for that request while the requested research journey did not. The response had no `research` field. The contemporaneous health response reported AI configured and workload identity federation. Health configuration alone does not prove Google Search permission.

The local cloud process has no configured Google project, external-AI authorization or usable Vertex credentials. The configured ADC file is readable but contains an empty JSON object. No credentials were printed, changed or requested in chat. The hosted WIF identity is separate from this local process. A genuine sourced provider response from the new path still requires the existing hosted deployment identity.

## Implemented path and configuration

Explicit requests such as “search the web”, “search the internet”, “look online for” and “Google …” now enter the research adapter rather than catalogue matching. Ordinary knowledge questions and searches of the app's catalogue, orders or chats keep their own workflows. General web research retains the public subject and does not require or disclose a saved suburb. Current-news queries retain their subject too. Local weather/hours requests continue to use a coarse chosen area. Account records and conversation history are never research context; contact details, precise addresses/coordinates, own-account references and credential-like inputs are rejected before provider access.

The adapter uses the installed `@google/genai` 2.21.0 SDK, the existing Vertex client and `gemini-2.5-flash` with `googleSearch`. It inherits `NOWWW_ALLOW_EXTERNAL_AI=true`; no additional affirmative approval flags are needed. It respects explicit operator opt-outs:

| Setting | Effect |
| --- | --- |
| `NOWWW_ALLOW_EXTERNAL_AI` unset or not `true` | No research provider request. |
| `NOAH_PUBLIC_RESEARCH_ENABLED=false` | Disable research while keeping ordinary authorized AI available. |
| `NOAH_PUBLIC_RESEARCH_BUDGET_APPROVED=false` | Preserve the legacy operator budget kill switch. |
| `NOAH_PUBLIC_RESEARCH_DISPLAY_APPROVED=false` | Preserve the legacy operator presentation kill switch. |
| Legacy flags unset | Inherit existing external-AI authorization, rather than inventing another approval requirement. |

Existing hosted configuration still needs `GOOGLE_CLOUD_PROJECT` (or `GCP_PROJECT_ID`) and working Vertex credentials. The existing Vercel WIF setup uses `GOOGLE_WORKLOAD_IDENTITY_AUDIENCE`, `GOOGLE_IMPERSONATE_SERVICE_ACCOUNT` and the host-issued OIDC token. No new provider, infrastructure, stored service-account key or paid subscription was introduced. Google Search grounding may incur usage charges through the existing provider.

Each request has one application provider invocation, no application retry, a 12-second application deadline, 1,200 output tokens, disabled model thinking, at most six cards/sources and 3,600 characters of source evidence. These are application bounds, not a hard provider billing cap or proof of cancellation after the deadline. The existing external-AI endpoint rate limit still applies.

## Sources and provider presentation

Only text segments backed by valid grounding metadata and public HTTPS citations become evidence. Unsupported model prose, private/local URLs and retrieved instruction attempts cannot authorize an action or establish NOWWW availability. Retrieval time is recorded; source publication time stays unknown unless separately established.

Google-owned [Search Grounding cookbook](https://github.com/google-gemini/cookbook/blob/main/quickstarts/Search_Grounding.ipynb), accessed successfully through its raw GitHub source on 16 October 2026, explicitly displays `grounding_metadata.search_entry_point.rendered_content`. The installed SDK declares `GroundingMetadata.searchEntryPoint` and `SearchEntryPoint.renderedContent`. Full Google documentation hosts were inaccessible through this environment's proxy (CONNECT HTTP 403); no claim of a full provider-terms review is made.

The adapter preserves this provider-owned presentation separately as optional `research.searchSuggestionsHtml`, bounded to 65,536 characters and returned only alongside valid sourced evidence. It must be displayed in the isolated web presentation, with scripts and same-origin access disabled, never inserted into the application DOM. Model body HTML is not accepted as provider presentation. Native clients without this presentation support must hand off research to the hosted web experience.

## Current verification and next action

`NODE_ENV=test NOWWW_PILOT_MERCHANT_SCOPE=all node --import tsx --test tests/noah-research.mts` passed **92/92** current focused tests. These include arbitrary public-topic routing, preserved subjects, location minimization, private-input rejection, grounded-source extraction, provider presentation limits, operator opt-outs, timeout/abort behavior, and the actual installed-client invocation contract (`googleSearch`, token/timeout/retry/thinking configuration). Provider responses in this suite are controlled fixtures. They do not prove live search.

After the integrated candidate is deployed under the existing hosted WIF identity, submit a nonconsequential public research request through the actual UI. Record the source commit, HTTP result, `research.providerState`, `checked`, valid sources, retrieval time, provider search-suggestion rendering and measured latency. Confirm that denial, timeout and absent-source responses remain honest. Disable with `NOAH_PUBLIC_RESEARCH_ENABLED=false` if the hosted provider lacks permission or presentation cannot be verified. Do not fabricate a successful search or change providers to hide failure.
