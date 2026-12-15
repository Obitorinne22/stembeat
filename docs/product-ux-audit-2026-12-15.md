# HellaSound product and UX audit — first pass

**Date:** 2026-12-15  
**Scope:** mobile route structure, key audio flows, reusable controls, and source-level accessibility review. No physical iPhone/Android device was tested.

## Product architecture observed

The app is more than a stem splitter. Its route surface includes:

- **Core creation:** Home, Library, Search, import, Processing, Track, Mixer.
- **Audio production:** Studio, takes, DJ console, set recording/export.
- **Distribution/community:** Scene, collections, posts, publishing, artist profiles.
- **Account/revenue:** onboarding, sign-in, profile, Pro, diagnostics, reports.

The primary product loop should remain:

1. Import a track or video.
2. Split it into four stems.
3. Mix vocals/drums/bass/other with immediate, truthful audio feedback.
4. Save the mix or continue into Studio/DJ workflows.
5. Export or share a finished result.

## Visual direction

Preserve the existing HellaSound identity: dark paper/ink surfaces, white typography, signal-red accent, vinyl/waveform language, and compact editorial layout. Do not replace it with a generic Apple Music clone or introduce a second design language.

Use Apple's Human Interface Guidelines as the interaction/accessibility quality bar: clarity, consistency, direct manipulation, meaningful feedback, native behavior, accessibility, and adaptable layouts.

## Confirmed strengths

- Design tokens are centralized in `mobile/src/theme/tokens.ts` and `mobile/src/theme/index.ts`.
- Reusable UI primitives exist in `mobile/src/components/ui.tsx`.
- Knob, horizontal/vertical faders, and seek controls already expose adjustable accessibility roles and values.
- The custom tab bar exposes tab roles, labels, and selected state.
- Progress ring exposes a progressbar role/value.
- The Track screen already distinguishes demo tracks and explicitly says that the original audio is playing and the stems are unavailable.
- The product has a dedicated diagnostics route and retry path for tracks whose stems are unavailable.

## Confirmed UX defect corrected in this branch

The no-server demo previously simulated a full split with fake progress and marked all four stems as ready, even though the original audio was still playing. That creates false product feedback.

The demo now completes immediately as an explicitly labelled demo state:
- no simulated processing stages;
- no fake stem readiness;
- original audio remains available;
- Track screen clearly says the track was not split and offers “Разделить заново”.

## Areas requiring further validation

### Processing and media reliability
- Verify actual audio synchronization between the UI faders, native deck engine, and Expo Audio fallback.
- Verify player lifecycle on background/foreground, route changes, interruption, and Bluetooth output changes.
- Ensure cancellation, retry, offline, server restart, and partial-stem states remain distinguishable.
- Review polling and ticker cleanup under repeated navigation and app backgrounding.

### Accessibility and interaction
- Run VoiceOver and TalkBack through import, processing, Track, Mixer, Studio, and DJ flows.
- Validate 44 pt minimum touch targets on device, especially dense DJ controls and small secondary buttons.
- Test Dynamic Type at larger accessibility sizes; confirm no clipped controls or inaccessible bottom actions.
- Audit contrast for muted metadata, red-on-dark states, disabled controls, and waveform overlays.
- Audit Reduce Motion behavior for waveform, vinyl, progress, and scene transitions.
- Confirm every gesture-based fader/knob also has accessible increment/decrement actions and an understandable spoken value.

### Information architecture
- Review whether the distinction between Track, Mixer, Studio, and DJ is clear to a first-time user.
- Ensure the primary “import → split → mix → export” path is always obvious, while advanced production and community features remain discoverable but secondary.
- Review onboarding and Pro purchase copy against the actual server-side feature policy.

### Trust and monetization
- Do not show Pro-only controls as available when the server cannot verify the entitlement.
- Make Free quota state and reset timing explicit before upload.
- Make processing state truthful: queued, running, completed, failed, cancelled, and demo must never be visually conflated.

## Next UX implementation sequence

1. **Truthful states:** completed in this branch for offline demo mode; next add clear server-side quota/entitlement feedback.
2. **Audio lifecycle:** audit native engine and Expo fallback for cleanup, interruption, and stale player references.
3. **Accessibility pass:** test Dynamic Type, Reduce Motion, contrast, and touch targets; fix source-level gaps.
4. **Core flow simplification:** reduce friction between Library, Track, Mixer, and Studio without deleting advanced features.
5. **Visual refinement:** refine hierarchy, spacing, and feedback using existing tokens; preserve the brand identity.

## Release acceptance

A beta candidate must be tested on a real iPhone and Android device, including VoiceOver/TalkBack, background audio, upload interruption, network loss, expired session, Free quota exhaustion, Pro entitlement, export, and video rendering. A successful IPA build alone is not functional acceptance.
