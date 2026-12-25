# The prompt

Open this folder in Claude Code, Codex or Cursor, and paste this:

```text
Set up this repo as a website screenshot API on Catalyst. Read README.md and AGENTS.md first.

1. Check that Node.js is 22 or later, the Catalyst CLI is installed and I'm logged in.
   If not, tell me what to run and wait.
2. Show me my Catalyst projects and ask which one to use. Don't pick one for me.
3. Run `catalyst init` for that project. Keep the existing catalyst.json and functions folder.
4. Create the Stratus bucket, if you have a tool for it. Otherwise tell me what to click and wait.
   Ask me for a name, and make it Authenticated, not Public.
   Remind me to open SmartBrowz once in the console.
5. Explain "What this cannot stop" from README.md in two sentences. Then ask me which websites
   to allow. Don't use * unless I ask for it.
6. Copy functions/screenshot_api/catalyst-config.example.json to catalyst-config.json in the same folder.
   Fill in the bucket name, ALLOWED_HOSTS and a new random SCREENSHOT_API_KEY.
   Don't print the key and don't commit it.
7. Run `npm ci` and `npm test`. Then show me what will be deployed and ask before you deploy.
8. Run `catalyst deploy --only functions:screenshot_api`.
9. Take a picture of one allowed website twice. Expect 201, then 200. Then send
   a public website that isn't on the list. Expect 422. Private addresses are covered
   by `npm test`, so don't send any to the deployed function.
   Open the image link and tell me if anything looks wrong.
10. Tell me where to find the API key and which file the test left in the bucket.
```
