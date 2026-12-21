# ManguCodes Security Risk Register

| ID | Risk | Severity | Status |
|---|---|---|---|
| R-01 | Least-privilege DB role not implemented; runtime uses BYPASSRLS | High | BLOCKED |
| R-02 | Session lifecycle partial (idle expiry + revoke added; password-change revocation not wired) | High | PARTIAL |
| R-03 | No double-submit CSRF token (origin guard only) | Medium | OPEN |
| R-04 | Open LiveKit ad-hoc rooms reachable by any authenticated user | Medium | ACCEPTED RISK |
| R-05 | Forge presigned URL expiry controlled by provider | Low | ACCEPTED RISK |
| R-06 | No unified durable audit log table | Medium | OPEN |
| R-07 | Backup/restore not verified | High | BLOCKED |
| R-08 | CI not executed in GitHub | Medium | OPEN |
| R-09 | Application not redeployed with security branch | High | OPEN |
| R-10 | Malware scanning deferred (P3-06) | Medium | DEFERRED |
| R-11 | Security alerting no destination | Low | BLOCKED |
| R-12 | channels.slug uniqueness global not per community | Low | ACCEPTED RISK |
| R-13 | storageProxy relies on Forge validation for path traversal | Low | ACCEPTED RISK |
| R-14 | Request IDs not implemented | Low | OPEN |
| R-15 | Account export/deletion not implemented | Medium | OPEN |
