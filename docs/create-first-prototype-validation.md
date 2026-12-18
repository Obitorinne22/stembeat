# HellaSound Create-first prototype — validation protocol

**Date:** 2026-12-16  
**Branch:** \`audit/hellasound-product-hardening\`  
**Status:** Prototype committed; no participant testing has been conducted yet.

## 1. Experiment question

Can a person with little or no music-production experience understand the first screen, choose a source, get a usable backing track, record a short vocal/verse, and share or save the result without coaching?

The experiment is not intended to prove that the whole HellaSound platform is viable. It tests one narrow value proposition and the first-use journey.

## 2. Prototype changes

- Added a dedicated Create-first tab as the first tab in the app.
- Moved the first-run emphasis from the Scene feed to one primary action: **Выбрать песню**.
- The primary action starts the existing upload/processing path with the \`beat\` preset.
- Added a plain-language three-step explanation: create a beat, record a verse, share the result.
- Kept the existing Track screen and its Studio microphone action as the next step after processing.
- Kept the full Studio route available as an advanced destination, but removed it from primary tab navigation.
- Kept Scene, Search, and Library accessible as secondary destinations.
- Simplified the bottom navigation: visible labels, stable tap targets, no drag-to-switch gesture, and no duplicate global upload button.
- Preserved the existing dark ink/paper/red brand palette and the vinyl motif.

No existing feature code was deleted. The prototype is not a claim that processing, recording, or export has passed real-device QA.

## 3. Hypothesis and falsification

**Hypothesis:** A clear creation-first entry point will increase the share of first-time users who start and complete a first creative outcome, compared with a feed-first entry point.

**Falsify or revise the hypothesis if:**
- users cannot explain what the app does after seeing the first screen;
- users do not understand what file to choose or are surprised by the permissions/file picker;
- users hear a backing track but do not want to record anything;
- the first result is not good enough to share;
- users say they would use a free alternative instead and cannot name a differentiated benefit;
- users do not return to create a second result.

Do not reinterpret failure as “users need more onboarding” without identifying the actual obstacle.

## 4. Participants

Recruit 15–20 people who are not involved in building HellaSound.

Include:
- people who enjoy singing, rapping, karaoke, or short-form music creation;
- beginners who do not use a DAW regularly;
- a mix of iOS and Android users if both builds are available.

Exclude from the primary sample:
- project owners, developers, designers, close collaborators;
- professional audio engineers as the dominant participant group;
- people who have already been coached through the product.

Use only audio the participant owns, has licensed, or is explicitly allowed to use. For a public demonstration, use cleared sample audio.

## 5. Moderated usability script

Do not explain the product before the first task. Give the participant this prompt:

> Imagine you want to make your own version of a song and send it to a friend. Use this app to do that. Say out loud what you expect as you go.

Observe without coaching. If they stop, wait. If they ask what to do, respond: “What would you expect to do here?”

Record:
- whether they understand the promise;
- first tap and any hesitation;
- whether they can choose an allowed source;
- whether they understand processing state and wait;
- whether they can play the result;
- whether they discover the recording action;
- whether they can record, replay, retake, save, or share;
- any confusion, surprise, error, or abandonment;
- exact phrases they use to describe the value.

After the task, ask:
1. What do you think this app helps you do?
2. What part felt confusing or unnecessary?
3. What would you use this for in the next seven days?
4. What would make you choose this over BandLab, Moises, or another tool?
5. Would you pay for it? What exactly would you pay for, and how often?

Do not treat a positive answer to question 5 as purchase validation. Test a real price/credit offer separately, with explicit consent.

## 6. Metrics and proposed decision gates

These are experiment-specific thresholds, not universal industry benchmarks.

| Metric | Proposed gate |
|---|---:|
| Understands the product promise without explanation | 80% |
| Completes first result without help | 70% |
| Median time to first usable playback | Under 3 minutes, excluding exceptional cloud wait |
| Attempts a vocal/verse recording | 40% |
| Exports or shares a result | 30% |
| Returns for a second creation within 7 days | 25% |
| Explicit willingness to pay | At least 5 participants |
| Completes a real purchase/credit test | At least 3 participants |

Interpretation:
- Good split completion but low recording: reconsider the “record a verse” step; do not force it.
- High first-session completion but low return: the novelty may not support a recurring product.
- Strong repeated use but weak subscription conversion: test credit packs or pay-per-use before changing the product.
- Poor first-result quality: stop UX polish and fix processing reliability/quality first.
- Low demand despite a usable experience: narrow or stop rather than adding features.

## 7. Event schema to instrument before an unmoderated cohort

These are proposed event names; they are not yet implemented in analytics.

- \`create_screen_viewed\`
- \`source_picker_opened\`
- \`source_selected\` — source type, file duration/size band; never log file names or audio content
- \`upload_started\`
- \`upload_completed\`
- \`split_job_started\` — model, quality, duration band
- \`split_job_completed\` — processing seconds, GPU seconds/cost if available, output size
- \`split_job_failed\` — normalized error category
- \`backing_track_played\`
- \`recording_started\`
- \`recording_completed\`
- \`recording_replayed\`
- \`creation_exported\`
- \`creation_shared\`
- \`second_creation_started\`
- \`paywall_viewed\`
- \`purchase_completed\`

Use pseudonymous account IDs. Do not collect audio content, source filenames, contact lists, or unnecessary personal data.

## 8. Cost and safety controls

- Do not run GPU workloads for prototype screenshots or empty interactions.
- For live participant sessions, obtain explicit budget approval and cap the number/duration of processing jobs.
- Use the existing Modal/Supabase setup only; no new paid infrastructure.
- Measure cost per successful result, including retries and failures.
- Do not allow public distribution of uncleared commercial recordings during this test.
- Keep the beta private; do not announce the prototype as a production release.

## 9. What must be checked before participant sessions

- Latest CI run is green.
- Build opens on a real iPhone and Android device, if both platforms are in scope.
- Source picker works and file limits are understandable.
- Authenticated processing succeeds end-to-end.
- The result contains actual stems, not the original source presented as a split.
- The microphone action opens the correct vocal-recording screen.
- Playback and recording work through interruptions, Bluetooth changes, and background/foreground transitions.
- Save/export/share works on the target platform.
- No owner can access another account's jobs or media.
- Actual compute cost is measured and within the approved cap.

## 10. Current status

The Create-first screen and tab navigation are implemented on the audit branch. GitHub Actions CI is being run for the new commit. No real-device verification or participant sessions have been completed. Do not merge, deploy, or remove legacy screens based only on this prototype.
