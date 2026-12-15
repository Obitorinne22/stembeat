# HellaSound — Independent Product Reflection & Strategic Reset

**Date:** 2026-12-16  
**Repository snapshot:** Obitorinne22/stembeat  
**Reviewed branch:** audit/hellasound-product-hardening  
**Reviewed PR:** #68 (Draft, not merged)  
**Scope:** product strategy, information architecture, UX, design direction, competitors, monetization, legal/store exposure, engineering readiness, and validation plan.

## Executive verdict

HellaSound is not yet a validated product. It is a technically ambitious prototype containing several product propositions. The current build demonstrates substantial implementation effort, but it does not demonstrate that a clearly defined user wants the combined experience, understands it quickly, returns to it, or will pay for it.

The main strategic mistake is likely not a bad algorithm or a bad visual style. It is sequencing: building a broad music platform before proving one repeated user outcome.

**Current recommendation: stop expanding the feature surface. Reposition the beta around one creation loop:**

**Choose a song → make a usable beat/backing track → record your own verse or vocal → send the result.**

This is a hypothesis, not a validated conclusion. It should be tested against real users before the team commits to a full pivot or removes existing code.

The product should not lead with “AI stem separation”. That is a technical capability and an increasingly commoditized category. It should lead with the result a beginner wants: “I made something of my own from a song I love, and I can share it.”

## Five parallel audit workstreams

These were conducted as five separate analytical workstreams within this review, not as five independent model instances.

1. Product thesis and jobs-to-be-done.
2. UX, information architecture, and Apple-quality interaction design.
3. Competitors, category maturity, and differentiation.
4. Engineering, unit economics, trust, and operational readiness.
5. Legal/store exposure, growth, retention, and validation.

## 1. Product thesis: what is the user actually buying?

### Observed product surface

The repository currently exposes a large surface area:

- Core audio: import, split, track playback, presets, mixer, export.
- Creation: Studio, vocal takes, video rendering.
- Performance: DJ console, decks, set recording.
- Community: Scene feed, posts, publishing, profiles, follows, collections, open stems.
- Supporting: search, account, onboarding, Pro, diagnostics, reports.

The source-level UX audit counts roughly 30 app route files. This includes supporting routes, so route count is not the same as 30 user-facing features. Even so, the product surface is much wider than the one outcome a first-time user needs.

### The central mismatch

The app's first tab is a community-oriented Scene feed. The main creation flow is placed in a separate Studio tab. The home screen can therefore introduce a social destination before the user has made anything worth sharing.

That order is backwards for a product whose proposed “aha” is creation.

The current information architecture also asks people to understand several concepts before they have experienced the benefit: Scene, Studio, Library, DJ, Mixer, stems, BPM, key, presets, M/S, takes, open stems, and publishing.

A beginner should not need to understand audio-production vocabulary to get a satisfying first result.

### What is missing

There is no evidence yet for these assumptions:

- That the target user wants four separated stems rather than a ready-to-use backing track.
- That the user wants to manipulate a mixer rather than press one clear creative action.
- That recording a verse is a natural next step after splitting a song.
- That users want a public music community inside this app.
- That users will return weekly after the novelty of the first split.
- That a low-priced subscription is compelling enough to overcome free alternatives.

These are research questions, not facts. The product currently appears to treat them as settled decisions.

### Recommended product promise

Candidate positioning:

**“Turn a song you love into a beat you can make something of your own with.”**

The first session should produce a tangible personal result. The product should guide the user through one simple creative transformation, not expose a miniature digital audio workstation immediately.

### Proposed core loop

1. Import a file the user has the right to use.
2. The app prepares a beat/backing track using a sensible default.
3. The user hears the result immediately and can make one or two obvious adjustments.
4. The app offers one next action: record a verse or vocal.
5. The user records, listens back, and shares or saves the result.

The four-stem mixer remains available as an advanced control, not as a prerequisite.

## 2. UX and information architecture

### Confirmed issues in the current source

- The default Home route is a Scene feed; creation lives in Studio.
- Studio presents several different goals and a DJ-console entry point before the user has built a habit.
- The Track screen exposes presets, transport, waveform, four faders, mute/solo controls, BPM/key metadata, recording, publishing, save, and additional tools.
- The tab bar is highly customized: floating glass island, mini-player, separate plus action, and a drag gesture that changes tabs.
- The no-server demo was previously misleading. The hardening branch now labels demo mode truthfully and no longer fakes stem readiness. This is a good correction, but it is not proof that real cloud processing works on devices.

### Why this is likely to hurt activation

The first session is a moment of uncertainty. The user does not know the product's mental model yet. Every unfamiliar label, competing action, and mode adds cognitive load.

The problem is not simply “too many buttons”. A screen with few buttons can still be confusing if the one button is vague. The goal is to make the next useful action obvious and to hide advanced complexity until it is relevant.

### Proposed information architecture for validation

**Primary destination: Create**

- One dominant action: “Choose a song”.
- A short explanation of the result, not a list of technical features.
- A small “Try with a sample” option using cleared demo audio.
- No public feed as the first-run home.

**After processing: Result**

- Large play/pause.
- One clear result label, such as “Your beat is ready”.
- A small set of obvious choices: “Record your verse”, “Adjust sound”, “Save”.
- Advanced stem controls behind “Fine-tune”.

**Creation session: Record**

- The beat is already loaded.
- One dominant record action.
- Minimal recording controls.
- Playback and retake are obvious.
- Export/share only after the user has a result.

**Library**

- The user's previous creations and source files.
- No extra social discovery requirements.

**Community**

- Defer from the primary navigation until there is evidence of repeat creation and sharing demand.
- If retained, it should be a consequence of creation, not the app's first job.

Do not delete the existing Scene, DJ, or Studio code as a first move. Hide or deprioritize surfaces in a test build only after the experiment design is agreed.

## 3. Design direction: Apple-quality, not an Apple clone

Apple's Human Interface Guidelines describe simplicity as removing friction, not hiding every feature. They emphasize purpose, agency, familiarity, clarity, craft, accessibility, and direct feedback.

### Preserve

- HellaSound's dark ink / warm paper identity.
- One signal-red brand accent.
- Vinyl and waveform motifs as distinctive brand elements.
- The tactile feel of the music experience.
- The existing centralized design tokens as the starting point.

### Reduce

- Decorative layers that compete with the task.
- Too many uppercase display labels and competing type treatments.
- Glass/blur effects used as a default surface rather than a deliberate accent.
- Custom gestures for basic navigation when native patterns are clearer.
- Persistent controls that are not relevant to the current task.
- Technical metadata on the first-result screen unless it helps the user's immediate decision.

### Interaction principles

- One visually dominant action per screen.
- Plain language before technical terminology.
- Native-feeling navigation and system sheets where practical.
- Clear pressed, loading, queued, failed, completed, and unavailable states.
- Minimum 44 pt touch regions for important controls.
- VoiceOver/TalkBack labels and spoken values for every interactive audio control.
- Respect Dynamic Type, Reduce Motion, safe areas, and platform conventions.
- Use animation to explain cause and effect, not to decorate waiting.

### Signature moment

Keep the vinyl as a memorable HellaSound moment, but let it support playback and the feeling of the finished creation. It should not consume the space or attention needed to understand the result.

## 4. Competitive reality

### BandLab

BandLab advertises free four-stem separation (vocals, drums, bass, other), playback controls, pitch and speed changes, looping, stem export, and a workflow into Studio. Its official Splitter page explicitly describes the basic separation as free.

This is the strongest challenge to a generic “upload a song and split it” proposition. HellaSound cannot assume that a low subscription price is enough to make a similar utility attractive.

Source: https://www.bandlab.com/splitter

### Moises

Moises positions itself as a broad musician's app, combining stem separation with chord detection, speed changes, lyric transcription, setlists, and practice tools. It supports web, desktop, iPhone, iPad, and Android. Its official site describes a limited free tier and paid tiers.

The App Store listing currently shows localized Vietnam subscription examples, including Premium monthly prices around 89,000–107,000 VND and annual prices around 699,000–749,000 VND. Store prices vary by territory and storefront.

Sources:
- https://moises.ai/
- https://apps.apple.com/vn/app/moises-the-musicians-app/id1515796612

### LALAL.AI

LALAL.AI offers a free Starter tier for previews and paid plans with downloads, higher processing limits, batch processing, and other tools. Its pricing page lists Lite at $7.50/month when billed annually and Pro at $15/month when billed annually at the time checked; promotions and billing options can change.

Sources:
- https://www.lalal.ai/pricing/
- https://www.lalal.ai/guides/faq/

### Competitive conclusion

The category already has credible tools, broad feature sets, established user bases, and free or low-cost entry points.

HellaSound has not yet demonstrated a defensible advantage in:

- separation quality;
- processing speed;
- output reliability;
- price;
- breadth of audio tools;
- professional workflow;
- community network effects.

Do not claim that HellaSound is faster, cheaper, better, or easier until tested against competitor apps using the same source files, devices, network conditions, and novice-user tasks.

The most promising differentiation is not another model or another control panel. It is a simpler beginner-oriented creative outcome: get from a song to a personal performance with very little audio knowledge.

That differentiation remains a hypothesis until user testing proves it.

## 5. Monetization and unit economics

### Current policy in the hardening branch

The branch implements a server-side Free quota of three new splits per rolling seven days, Pro checks, two active split jobs per account, and bounded queues. These are code-level controls, not verified live billing or production economics.

### Why the current quota may be dangerous

The earlier Claude estimate of $0.035–$0.08 per split has not been validated from actual Modal usage records. Treat it as an unverified scenario, not a unit-cost fact.

If that estimate were accurate and a Free user consumed roughly 12 splits in a month, direct split compute alone would be approximately $0.42–$0.96 per fully active Free user per month. That excludes API idle time, failed jobs, storage, bandwidth, payment fees, support, taxes, and any other processing.

A $20–$50 total test budget cannot support an unbounded free cohort if many users consume the maximum allowance. The quota must be connected to measured costs and a hard spend ceiling.

### What must be measured

For every real job, record:

- source duration and file size;
- model and processing quality;
- GPU/CPU type;
- cold-start time;
- processing wall-clock time;
- GPU seconds and total Modal cost;
- retry/failure/cancellation;
- output size and storage retention;
- whether the user exported or recorded after processing.

Calculate cost per successful completed creation, not only cost per attempted split.

### Monetization recommendation

Do not charge merely for “more buttons” or a generic Pro badge.

Test willingness to pay for a completed outcome:

- free first successful creation, within a strict budget;
- paid plan for repeated creations, better quality/priority, longer sessions, or useful export capabilities;
- no paywall before the user has experienced the core value;
- clear quota and price before the user starts a costly job.

Test a low monthly price against a one-time credit pack. Do not choose subscription by default: occasional creators may prefer paying only when they need the tool.

## 6. Legal, content, and App Store risk

The app supports uploads and includes a Scene/community layer with publishing. That creates two separate issues:

1. Users may upload recordings or compositions they do not own or have permission to process.
2. Users may publish stems, mixes, remixes, or recordings that include third-party protected music.

A sound recording and the underlying musical composition can be separately protected. The US Copyright Office explains that the owner of a musical work has rights that include making derivative works such as remixes. Applicable rules differ by jurisdiction; this is not legal advice.

Apple's current App Review Guidelines require user-generated-content safeguards such as filtering, reporting, blocking, and published contact information. They also require developers to have rights for protected third-party material and restrict unauthorized saving, converting, or downloading from third-party services.

Sources:
- https://www.copyright.gov/music-modernization/sound-recordings-vs-musical-works.pdf
- https://developer.apple.com/app-store/review/guidelines/

### Recommended risk posture

- Make the first beta private-first.
- Accept only user-owned, licensed, or explicitly cleared test audio.
- Do not build public remix distribution around commercial tracks without a rights strategy.
- Use cleared sample tracks for onboarding and demos.
- Publish a clear copyright complaint/contact process before enabling public uploads.
- Review terms, privacy, deletion, retention, and territorial availability with qualified counsel before public launch.

This is a product and operational risk assessment, not a legal conclusion.

### Correcting the App Store Russia assumption

Apple's official availability page still lists the App Store for Russia. However, Apple says that from 1 April 2026 new App Store purchases and subscription renewals in Russia are unavailable unless the Apple Account has sufficient balance; telecom billing is no longer available.

Therefore “the App Store is closed in Russia” is inaccurate. The more precise issue is a payment and subscription-conversion constraint for Russian storefront users, not the disappearance of the App Store itself.

Sources:
- https://support.apple.com/en-us/118205
- https://support.apple.com/en-gb/126891

## 7. Engineering readiness: what is fixed and what is not

### Implemented in the reviewed branch

PR #68 is open as Draft and has not been merged. It contains meaningful hardening work:

- Supabase access-token verification in the cloud API.
- Per-user ownership checks for jobs and generated media.
- Bearer token propagation from mobile.
- Server-side Free quota and Pro verification.
- Bounded split and render concurrency.
- Truthful offline demo behavior.
- Security, billing, UX, and beta documentation.

The PR reports CI passing at an earlier code head: 52 backend tests passed, 11 skipped, plus Modal syntax, TypeScript, and Expo lint checks. This does not prove live Modal configuration, live Supabase policies, billing, device audio, or real processing quality.

### Confirmed unresolved engineering findings

- Two migration files have the same version prefix: 20261125000000_moderation_account_deletion.sql and 20261125000000_profiles_staff.sql. Supabase migration history compares timestamps, so duplicate versions must be resolved before applying migrations. The actual live database history has not been inspected.
- No mobile test files were found in the reviewed repository tree. TypeScript and lint are not behavioral tests.
- Real iPhone/Android audio lifecycle, interruptions, Bluetooth, backgrounding, VoiceOver/TalkBack, and end-to-end processing have not been validated.
- Live Modal secrets, Supabase RLS state, RevenueCat setup, production spend, and storage behavior have not been inspected.
- A full Git-history secret scan remains outstanding.
- The README contains older demo-mode wording that no longer matches the hardening branch's truthful demo behavior; documentation needs reconciliation.

### Technical priority

Do not add new infrastructure. First prove the existing pipeline can reliably complete one real, low-cost creation on a real device, with authenticated ownership and measurable cost.

## 8. Growth and retention: the missing evidence

There is no confirmed evidence yet of activation, retention, referral behavior, or paid conversion. A feature list and a successful build are not market validation.

### Instrument the smallest funnel

1. App opened.
2. Import started.
3. Import completed.
4. Processing succeeded.
5. First beat/backing result played.
6. First vocal/verse recorded.
7. Result exported or shared.
8. User returned and created again.
9. User viewed the paywall.
10. User started a paid plan or purchased credits.

Track time-to-first-result, time-to-first-recording, completion rate, failures, and cost per successful creation.

### Proposed 14-day validation test

Recruit 15–20 target users who are not involved in building the app. Include people who want to sing, rap, make short music clips, or create casual remixes but do not use a DAW professionally.

Observe them completing the core task without coaching. Do not explain the interface while they are using it.

Suggested decision thresholds — these are proposed gates, not industry benchmarks:

- At least 70% complete the first result without help.
- Median time from opening the app to hearing a usable result is under 3 minutes, excluding unusually long cloud delays.
- At least 40% attempt to record a verse or vocal.
- At least 30% export or share a result.
- At least 25% return for a second creation within seven days.
- At least five users explicitly express willingness to pay, and at least three complete a real purchase or credit test at the proposed price.

If users enjoy the split but do not record, export, share, or return, the broader “make a creation” proposition is not working yet. If they consistently only want vocal removal, the product may need to narrow to that job instead.

Do not treat stated enthusiasm as payment evidence.

## 9. Recommended sequence

### Phase 0 — Freeze expansion

- No new product surfaces.
- No public growth campaign promising features that are not validated.
- Keep main untouched.
- Keep PR #68 unmerged and undeployed.
- Resolve the duplicate migration version only after checking whether either migration has been applied to a live database.

### Phase 1 — Prove the technical path

- Run one real, low-cost split with owner approval.
- Verify the result contains distinct stems.
- Verify playback, recording, export, restart, and account ownership on real devices.
- Capture measured processing cost.
- Do not run GPU work without explicit budget approval.

### Phase 2 — Prototype the narrow experience

- Make Create the default first-run destination.
- Reduce the first screen to one clear action.
- Put the advanced mixer behind progressive disclosure.
- Present “Record your verse” as the next action after a usable beat.
- Keep the Scene and DJ features out of the primary first-run journey during the experiment.
- Preserve the current brand identity while adopting native platform interaction patterns.

### Phase 3 — Run the 14-day user test

- Recruit 15–20 target users.
- Observe first-session behavior.
- Measure the funnel and compute cost.
- Test a subscription price and a one-time credit alternative.
- Decide whether to continue, narrow further, or stop.

### Phase 4 — Rebuild only from evidence

Prioritize only the features that improve activation, repeat creation, sharing, or paid conversion. Keep everything else in the backlog until it earns its place.

## Final decision

**Do not abandon HellaSound today. Do not continue building it as a broad music platform either.**

The current product is overextended relative to the evidence available. Its most promising path is a focused creation tool for beginners, where stem separation is the engine behind the experience rather than the product's entire identity.

The key question is not “Can HellaSound split a song?”

It is:

**“Can a person who has never made music create something they are proud to send to someone — and want to do it again?”**

Until we can answer yes with observed behavior and repeat use, additional features, visual polish, and subscription screens are premature.

## Evidence and references

- Repository and Draft PR #68: https://github.com/Obitorinne22/stembeat/pull/68
- Apple Human Interface Guidelines — Design Principles: https://developer.apple.com/design/human-interface-guidelines/design-principles
- Apple Human Interface Guidelines — Buttons: https://developer.apple.com/design/human-interface-guidelines/buttons
- Apple App Review Guidelines: https://developer.apple.com/app-store/review/guidelines/
- BandLab Splitter: https://www.bandlab.com/splitter
- Moises: https://moises.ai/
- Moises Vietnam App Store listing: https://apps.apple.com/vn/app/moises-the-musicians-app/id1515796612
- LALAL.AI pricing: https://www.lalal.ai/pricing/
- US Copyright Office — Musical Works and Sound Recordings: https://www.copyright.gov/music-modernization/sound-recordings-vs-musical-works.pdf
- Apple Media Services availability: https://support.apple.com/en-us/118205
- Apple billing in Russia: https://support.apple.com/en-gb/126891
- Supabase CLI migration reference: https://supabase.com/docs/reference/cli/supabase-orgs
