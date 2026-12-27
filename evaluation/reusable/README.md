# Local prompt comparison

The 60 original pairs use English, French or Japanese headings to disambiguate a fixed sentence. Each pair has two possible topics. The Arabic terms in `accept` are indicative, non-exhaustive review aids. No reference translation or answer term is sent to the model.

Start an isolated loopback Chat Completions server with deterministic generation, a fixed seed, and thinking disabled. The trial used Qwen3-0.6B-Q8_0 from Qwen/Qwen3-0.6B-GGUF with llama.cpp b7300, CPU only, four threads, context size 4096, temperature 0, seed 42, 128 token limit, reasoning budget 0 and enable_thinking false. The model SHA-256 was `9465e63a22add5354d9bb4b99e90117043c7124007664907259bd16d043bb031`.

Run with Node 24 from the project root. Set EVAL_DIR to the directory containing this file and PORT to the local server port.

```sh
node "$EVAL_DIR/run.mjs" "$PORT" Qwen3-0.6B-Q8_0 > results.jsonl
node "$EVAL_DIR/score.mjs" results.jsonl
```

The runner imports the project planner and current compact request builder. It retains the initial JSON prompt for comparison. It bypasses extension transport, browser rendering and response validation. Pass a final argument from 1 through 20 to sample that many pairs per language. Every pair yields three sequential calls per prompt. Side -1 is the identical context-free request reused for both topics under deterministic decoding. Sides 0 and 1 have the corresponding topic. No cache flush is attempted. Timings include HTTP overhead and model prompt caching.

The scorer reports complete triples only. The valid count requires a normal stop, an Arabic character and no braces, square brackets or backticks. Hits count outputs that also contain a listed term for the intended topic and none for the other. Both lists pairs with two hits. Hits use two comparisons per pair in both modes. Token totals, empty outputs, truncations and latency use actual calls, so compare tokens per call across modes. A repeated identical answer cannot earn both hits. The scorer can miss synonyms, inflections and valid paraphrases, or reward mistranslated sentences mentioning the expected term.

These checks do not establish OKR-1. Have two independent bilingual reviewers assess randomized rows containing the sentence, intended topic and output with prompt and profile hidden. Resolve disagreements with a third reviewer. Record omissions separately and require both senses to pass for each pair.

For a full run, generate a randomized worksheet for one template. Substitute initial for compact to review the other template. Give reviewers only the worksheet, retain the private key separately, and match ratings by row after grading. The runner reuses the same context-free output when constructing both topic-specific review rows.

```sh
node "$EVAL_DIR/blind.mjs" results.jsonl compact compact-key.jsonl > compact-review.jsonl
```

To probe alternate instruction languages and shorter input, run the Arabic, Chinese and minimal English templates on the first four pairs per language.

```sh
node "$EVAL_DIR/run.mjs" "$PORT" Qwen3-0.6B-Q8_0 4 probe > probe.jsonl
node "$EVAL_DIR/score.mjs" probe.jsonl
```

## Isolated CPU trial

[Aggregate results](../scores.jsonl) cover 360 synthetic calls. The initial JSON prompt had 0/180 responses passing the plain Arabic format check. The compact prompt had 175/180. This motivated using compact text for single-source translation. Diagnostic vocabulary hits increased from 4/120 to 9/120 comparisons. Both modes scored 0/60 complete pairs, a difference of 0 percentage points. Semantic quality and omissions still require blinded bilingual assessment. These results cannot establish the five-point release target.

| Compact prompt | Economy hits | Balanced hits | Complete pairs in either mode | Mean input tokens per call, economy → balanced | Median request ms, economy → balanced |
|---|---:|---:|---:|---:|---:|
| English | 3/40 | 4/40 | 0/20 | 50.25 → 58.93 | 347 → 463 |
| French | 0/40 | 1/40 | 0/20 | 51.55 → 62.13 | 370 → 419 |
| Japanese | 1/40 | 4/40 | 0/20 | 51.60 → 63.45 | 340 → 542 |
| All | 4/120 | 9/120 | 0/60 | 51.13 → 61.50 | 342 → 463 |

The 60 deterministic economy calls used 3,068 input tokens. The 120 balanced calls used 7,380. Normalizing to two sides per pair gives a 20.3% increase. This comparison includes headings alone. It does not measure nearby sentences, custom instructions, summaries, retries or cost. One compact English response truncated with context. No compact output was empty. Missing provider usage produces a null token total for the affected group.

In a separate Chromium smoke test using the same local model and synthetic en01, the extension rendered the first result in 339 ms from opening a preconfigured popup. Confirmation to visible result took approximately 320 ms in economy mode and 788 and 792 ms with network and shipping headings respectively. Changing the heading changed the output. Both translations remained unreliable. The browser test used a disposable package copy with permission for loopback. This measurement excludes initial connection setup and user onboarding.
