# Knowledge Center rollout (review required)

## What this branch adds

- Help in the existing Hub navigation for signed-in users with an existing active access grant, including tool-only users. The previous path suggests related guides; no existing report or payroll access is changed.
- 15 starter task guides, full-text/keyword search, checklists, print view, source and review labels, and copyable guide requests for the existing IT ticket workflow.
- A separate authenticated GET/POST route; each request verifies the Supabase user and active access tables with their own JWT and anon key. Does not use service role or read employee records.
- Optional private document manager. Admin can paste reviewed instructions, import text/Markdown, save as draft, publish for a specific audience, edit or unpublish. User-entered documents are stored only in Supabase, not in the public repository. PDF and Word require pasting reviewed extracted text.
- Optional read-only OpenAI answers. Without configuration the interface explicitly provides document search. The model can receive only matched guides allowed to the current role and marked AI-eligible; private docs default to local-only. Questions are limited and general, and employees are told not to enter confidential data. No tools, live data access, or mail sending.

## Review gates (do not skip)

1. Preview first. Test unauthenticated direct API returns 403; approve user and check navigation, search, print, and links. Test payroll-only, fuel-only, limited viewer, regular viewer and admin accounts. Verify Hub routes/permissions are intact. Browser sign-in required.
2. Validate ADP guide labels against the actual Workforce Now tenant. Confirm local Windows enrollment, software, device and ticket procedures with IT. Replace review-needed instructions with approved documents. Existing vendor links are informational; no credentials or actual reports belong in this library.
3. Review `supabase/knowledge_center.sql` against the actual access tables. Apply to a test database first, explicitly validate RLS using actual test-user JWTs (including anon denial, revoked user, disallowed audience, draft isolation and non-admin inserts/updates). Then apply to production only with owner authorization. Verify no changes to unrelated tables; the app continues to search starter guides without the optional table.
4. Import only reviewed company procedure text privately via Manage guides. Use restricted audiences. Never import employee records, access tokens, passwords, financial records or private notes. Review screenshots before any publication. The existing public repository docs are not automatically indexed; the starter daily email guide is a curated summary of current code and public handoff notes.
5. AI: only enable after authorization to send eligible procedure excerpts and user questions to the provider and after confirming budget/retention rules. Set server-only `DT_HELP_AI_KEY` and `DT_HELP_AI_MODEL` to a company-approved project key and model. Do not configure NEXT_PUBLIC values. The endpoint uses the Responses API with store:false (not a guarantee of zero provider retention), short timeout and bounded input/output. Configure provider budget/usage controls and production rate limiting before activation. Validate a known answer, an unknown question, a draft and denied audience, private local-only content, outage and a prompt-injection attempt. Keep disabled otherwise.
6. Have staff pilot with real tasks (using sanitized data). Track incomplete/unclear guides in existing IT tickets. Publish locally verified instructions and re-test after UI changes.

Rollback: remove the Help navigation and route by reverting this feature commit. Private docs, if the optional SQL has been applied, remain stored under their RLS policies; archive/export per owner authorization before decommissioning. Do not delete records merely to roll back the UI.
