# Accessibility photo auditing

## Use the report

Open **Resident → Report a problem**, select the mapped segment or facility, then expand **Photo, AI assistance and notes**. The verification workspace can open a report at its selected target. A survey link with a different dataset revision prompts a new map selection.

1. Photograph only public infrastructure that you have permission to document. Exclude people, vehicle number plates, house numbers and private activity. A campus mentor or facilities supervisor should approve the field collection procedure.
2. Add the photo, then choose **Suggest checks on this device**. Adding a photo alone starts no model download or remote analysis. The first local run downloads the Transformers.js runtime and quantized CLIP model. A missing runtime, model, network connection or compatible browser leaves the category picker and notes usable.
3. Review the visible cue and the target-specific field checklist. For example, a kerb image can prompt checking both approaches and measuring kerb height at a crossing. A view of steps can suggest inspecting step count and the actual step-free alternative. Low-light images prompt an after-dark observation. Local scores are uncalibrated relative ranks.
4. Choose **Use in editable report** to apply a suggestion. Edit the category and notes or clear the suggestion. Reports on the same mapped target and with the same issue type appear as potentially related. Only an authorized operator may link cases. No photographic assessment establishes physical dimensions or verifies access.
5. Submit through the existing report flow. Operator-visible notes record the assistance source when a suggestion is used. GitHub Pages saves a device-only report. On a connected server the submission opens a community case. A reviewer records a separate dated observation. The model has no route to the verification, repair or routing APIs.

## Data handling

Canvas resizing re-encodes the selected image and strips the original filename and EXIF metadata. A photo stays in memory by default and is released when removed or the form closes. A separate checkbox lets the reporter keep the small image with their device receipt. **Report history → Remove device photo** deletes that copy while retaining the case. Existing device photos can also be removed there. Avoid shared devices for consented photo copies.

The server does not retain submitted image or audio bytes. Staff access logs record the route and authenticated account. A cloud processor can have separate provider retention and abuse-monitoring terms. The operator must assess those terms, region, authorized purposes and consent before enabling cloud features. A metadata-free photo can still reveal identity in its pixels. The upload flow relies on the submitter to omit identifying content.

## Optional institutional integrations

All residents can use manual and on-device mode. For cloud features sign into the verification workspace with an individual account permitted to survey the selected deployment area. The report form checks which capabilities that server has configured. GitHub Pages exposes local assistance and manual input.

| Server-side variable | Value |
| --- | --- |
| `FOUNDRY_ENDPOINT` | HTTPS resource origin under `openai.azure.com` or `services.ai.azure.com`, e.g. `https://RESOURCE.openai.azure.com` |
| `FOUNDRY_DEPLOYMENT` | Approved vision-capable deployment supporting the OpenAI v1 chat completions API and strict JSON schema output |
| `FOUNDRY_API_KEY` | Secret for the configured deployment |
| `AZURE_SPEECH_REGION` | Approved Speech resource region |
| `AZURE_SPEECH_KEY` | Secret for short-form speech-to-text REST |

Set only the variables for the service you intend to use and restart the server. Keep secrets in the server's secret store. Deploying resources or paying for inference requires separate institutional approval. No cloud deployment or live inference was performed for the engineering tests.

A staff user separately consents and submits each resized photo for Microsoft Foundry analysis. Only that image and the controlled classification prompt reach the provider. The application checks the declared format, stream size, baseline JPEG structure and embedded metadata. The site and cloud API both validate a two-field response consisting of a finite visual cue and uncertainty reason. Additional fields, model-generated prose and malformed responses are rejected. Ambiguity returns an abstention. All visible descriptions and suggested field names come from the application schema. A second problem in the same image can be added manually. The analysis gives no numerical measurement or safety certification.

Optional Microsoft Speech records up to 15 seconds from the reporter, using a secure-context browser with microphone permission. Stop and discard locally or explicitly send one clip for transcription. The server accepts only mono 16 kHz PCM audio and the form's English (Malaysia) or Malay (Malaysia) locale. Edit the returned transcript in Notes before sending the report. Verify locale and regional availability with the authorized deployment. Browser microphone support and server configuration govern whether this option is usable. Both cloud calls require area-scoped staff access and a shared per-account quota of eight calls per 15-minute window.

The adapters use bounded requests, timeouts and allowlisted provider origins. Browser assets for the local model come from the pinned Transformers.js distribution and Xenova's quantized CLIP model repository. The existing model reference can resolve changing weights. Record the exact Hugging Face snapshot and runtime/ONNX/backend for an evaluation or deployment; check the associated source and converted model licensing for the intended use.

[Microsoft structured outputs](https://learn.microsoft.com/azure/ai-services/openai/how-to/structured-outputs) · [Azure short audio REST API](https://learn.microsoft.com/azure/ai-services/speech-service/rest-speech-to-text-short) · [Transformers.js](https://github.com/huggingface/transformers.js) · [CLIP model card](https://huggingface.co/Xenova/clip-vit-base-patch32) · [OpenAI CLIP](https://github.com/openai/CLIP)

## Independent evaluation

No authorized independently labelled KL photograph corpus was supplied. Real-world accuracy, precision, recall, error counts and abstention rates have not been measured. The examples under `tests/fixtures/photo-audit/` are synthetic metric arithmetic and a plain JPEG for binary intake tests. They supply no evidence about field performance.

For a proposed pilot, secure permission and collect at least 200 de-identified photographs under supervision. Include several locations, lighting conditions, cameras, surface materials, apparently unobstructed paths and unclear photographs. Assign one pseudonymous ID per image. Keep contact/consent records and images out of Git. Separate train/tuning and held-out sets by corridor and visit so the same defect cannot appear in both. Two independent trained reviewers label each image without seeing predictions. Have another reviewer adjudicate disagreements before opening held-out model results. Where multiple visible issues make the primary cue ambiguous use the pre-agreed abstention rubric and report ambiguity separately. A cue label concerns the visible photograph, not site accessibility. A separate field survey supplies measurements and operational checks.

Freeze the label file, prompts, thresholds, preprocessing, model deployment/build revision and runtime before inference. Run each held-out image once using the selected adapter. Record the raw decision displayed under **Evaluation record** before any human edits, even when the reader abstains. Keep labels inaccessible to the person running inference. Record service or download failures separately as operational failures; an iteration missing a prediction is incomplete and the evaluator rejects it. Use a single primary class per image from `auditCues` or the expected outcome `abstain` for unrelated, ambiguous or insufficient evidence. Never generate a fake dataset to fill an empty metric cell.

Label file structure:

```json
{"dataset_id":"RELEASE_ID","kind":"authorized-field","authorized":true,"independently_labelled":true,
 "records":[{"id":"PSEUDONYMOUS_IMAGE_ID","expected":"steps"}]}
```

Prediction file structure (illustrative schema only):

```json
{"dataset_id":"RELEASE_ID","model":"MODEL_ID","revision":"FROZEN_REVISION",
 "records":[{"id":"PSEUDONYMOUS_IMAGE_ID","decision":{"cue":"steps","reason":"clear_view"}}]}
```

Run from the repository root:

```sh
node scripts/evaluate-photo-audits.mjs --labels labels.json --predictions predictions.json
```

The JSON report includes image count, strict accuracy over all images (including correct expected abstentions), accuracy among decided images, decision coverage, abstention rate, reasons, and per-class support, true positives, false positives, false negatives, precision and recall. An abstention on a visible target counts as a false negative. An incorrect positive counts against both its proposed class and the true target. Undefined ratios are `null`. Report class counts, raw denominators and performance by corridor and light condition. Compare against the manual workflow on time to an operator-usable report and reviewer correction rate. Record failure cases before proposing changes or claims.

To exercise only the counting logic without external services:

```sh
node scripts/evaluate-photo-audits.mjs --labels tests/fixtures/photo-audit/synthetic-labels.json --predictions tests/fixtures/photo-audit/synthetic-predictions.json
node --test tests/accessibility-audit.test.mjs tests/photo-hazard.test.mjs
```

A local static-preview browser regression exercises the survey deep link on a phone-sized viewport. It disconnects the browser, tests the model-load failure and saves a manual device report. A second pass supplies **synthetic classifier output** to verify explicit draft acceptance, preservation of existing notes, related reports and photo deletion. With an existing Playwright installation and local Pages preview, run `node scripts/check-photo-audit-browser.mjs`. Set `AUDIT_PREVIEW_URL` for a different local address, `PLAYWRIGHT_MODULE` for an external Playwright installation and `CHROMIUM_PATH` for an installed Chromium executable.
