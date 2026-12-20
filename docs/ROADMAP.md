# Roadmap

MizanAssess is an independent educational assessment project. Its supported workflow does not require or plan an external AI API: deterministic MCQ scoring and manual examiner review of written responses are the core marking methods.

- Correct the synthetic database test fixture to assign an active concept; verify clean migration replay, actor access, attempt submission, manual marking, publication and storage security in disposable local CI.
- Verify first-administrator bootstrap, student onboarding and the real authenticated examiner/candidate workflows.
- Test file upload, authorized viewing and manual retention/deletion; complete role, dependency, accessibility and usability reviews.
- Remove or clearly disable inherited AI/OCR interfaces and unused provider routes; retain only justified compatibility/test infrastructure. Do not introduce model-provider credentials or outbound provider calls.
- Publish a tagged v0.1 release once the gates pass; optionally publish a synthetic demonstration with a new isolated backend and static frontend hosting. No production deployment is bundled.

See [README: release status and limitations](../README.md#release-status-and-limitations) for the current status.
