# Screenshot API on Catalyst by Zoho

An API that takes a picture of a website and returns a time-limited link to the image, built on Catalyst by Zoho.

I work on Catalyst at Zoho. This is my own example, not an official Zoho product.

**About Catalyst by Zoho:** it is an [agent-ready, full-stack cloud](https://catalyst.zoho.com/). One project brings front-end hosting, functions, app hosting, databases, file storage, sign-in, jobs, events and AI services. Coding agents can work with it through [agent skills](https://catalyst.zoho.com/catalyst-agent-skills.html), an [MCP server](https://docs.catalyst.zoho.com/en/ai-toolkit/catalyst-mcp-server/overview/) and a [CLI mode without prompts](https://docs.catalyst.zoho.com/en/ai-toolkit/ni-cli/motivation/).

## What it does

- Takes a PNG or JPEG of a public web page with SmartBrowz, and keeps it in a private Stratus bucket.
- Refuses addresses that lead into a private network, and follows redirects itself to check each hop first.
- Only accepts the websites you list.
- Limits the time, the picture's dimensions and the file size.
- Gives back a recent picture when you ask for the same page with the same options.

Please read [What this cannot stop](#what-this-cannot-stop) before you open it to people you don't trust.

## How it fits together

```text
POST /screenshots  (x-api-key)
  -> screenshot_api, an Advanced I/O function
       lib/target.js    which URLs and IP addresses are acceptable
       lib/probe.js     follows redirects and checks every hop
       lib/service.js   order of steps, reuse, time limit
       lib/catalyst.js  the only file that calls Catalyst
         Cache        remembers recent pictures
         SmartBrowz   opens the page and takes the picture
         Stratus      the image and its signed link
```

## Quickest way

Clone the repo, open it in Claude Code, Codex or Cursor, and paste the prompt from [PROMPT.md](PROMPT.md).

## Doing it yourself

You need Node.js 22 or later (I use 24), a Catalyst project, and the Catalyst CLI (`npm install -g zcatalyst-cli`, then `catalyst login`).

1. Link the folder to your project. Check afterwards that the content of `catalyst.json` is unchanged. The project ID is in the [General settings](https://docs.catalyst.zoho.com/en/getting-started/set-up-a-catalyst-project/general-settings/) of your project, and the org ID is part of the [console URL](https://docs.catalyst.zoho.com/en/getting-started/catalyst-organizations/).

   ```bash
   catalyst init --org YOUR_ORG_ID -p YOUR_PROJECT_ID -ni
   ```

2. In **Stratus**, create a bucket with the **Authenticated** permission, not Public. [Bucket names](https://docs.catalyst.zoho.com/en/cloud-scale/help/stratus/buckets/name-bucket/) are globally unique.

3. Open **SmartBrowz** in the console once. If it shows a start button, click it. There is no table to create, and Cache uses the default segment.

4. Copy the config file and fill in the values. Git ignores the copy.

   ```bash
   cp functions/screenshot_api/catalyst-config.example.json functions/screenshot_api/catalyst-config.json
   ```

   | Variable | Value |
   | --- | --- |
   | `SCREENSHOT_API_KEY` | A long random value, for example from `openssl rand -hex 32` |
   | `STRATUS_BUCKET` | Your bucket's name |
   | `ALLOWED_HOSTS` | Host names separated by commas. `*.example.com` covers subdomains only, so list `example.com` too. `*` allows any public website. If it is empty, every request fails |
   | `LINK_TTL_SECONDS` | How long a link works, from 30 to 604800. The default is 900 |
   | `KEEP_HOURS` | How long a picture can be reused, from 1 to 48. The default is 24 |
   | `MAX_IMAGE_MB` | The largest image to accept, from 1 to 50. The default is 10 |

5. Test and deploy. The CLI prints the function's URL.

   ```bash
   npm ci
   npm test
   catalyst deploy --only functions:screenshot_api
   ```

## API

```bash
curl -X POST "YOUR_FUNCTION_URL/screenshots" \
  -H "x-api-key: $SCREENSHOT_API_KEY" \
  -H "content-type: application/json" \
  -d '{"url": "https://example.com/", "width": 1280, "height": 800}'
```

```json
{
  "reused": false,
  "takenAt": "2026-12-25T08:40:07.706Z",
  "format": "png",
  "bytes": 48213,
  "imageUrl": "https://...",
  "expiresInSeconds": 900
}
```

| Field | Value |
| --- | --- |
| `url` | Required. `http` or `https`, standard port, up to 2048 characters |
| `width` | 320 to 1920. The default is 1280 |
| `height` | 240 to 2160. The default is 800 |
| `format` | `png` or `jpeg`. The default is `png` |
| `fullPage` | `true` for the whole page instead of the visible part. The default is `false` |
| `maxAgeSeconds` | How old a reused picture may be. `0` always takes a new one. The default is 3600 |

### Status codes

| Code | Meaning |
| --- | --- |
| 201 | A new picture |
| 200 | A recent picture was reused |
| 400 | The JSON, the URL or an option is not valid |
| 401 | The API key is missing or wrong |
| 404, 405 | Wrong path or method |
| 413 | The body is over 8 KB |
| 422 | The website is not allowed, did not answer, redirected too often, or the image is too large. `error.code` says which |
| 429 | Catalyst is running too many functions at once. Wait and try again |
| 500 | Something failed. You can send the request again |
| 502 | SmartBrowz could not take the picture |
| 504 | It took more than 25 seconds |

A private address and a name that doesn't exist get the same answer, so the API can't be used to look for private names.

## What this cannot stop

The function checks the URL. After that, SmartBrowz opens the page in a browser that this code doesn't control. The browser looks up the name again and makes its own requests. So the checks lower the risk of server-side request forgery (SSRF), and don't remove it:

- **The website can treat the browser differently.** It can answer the function's check normally, and then redirect the browser somewhere else.
- **DNS can change in between.** A name can point to a public address during the check, and to a private one a moment later.
- **Pages can move without an HTTP redirect.** JavaScript, a meta refresh or a `Refresh` header can do it.
- **Pages load other things.** Frames, images and scripts can come from any address, whatever `ALLOWED_HOSTS` says.

The screenshot call in the SDK has no option to block requests. What the managed browser can reach was not tested, on private networks or through redirects and DNS changes.

A short `ALLOWED_HOSTS` list of websites you trust is the best protection in this repo. With `*`, treat every picture as if the caller chose what the browser opened. If you need to control each request, look at driving a browser yourself with request interception. DNS changes still need care there.

## Things that can catch you out

- **SmartBrowz is only for websites that permit it.** The [docs](https://docs.catalyst.zoho.com/en/smartbrowz/help/pdfnscreenshot/introduction/) ask you to use it on domains that allow it, or with their approval.
- **An error page is still a page.** If the website answers 403, 404 or 500, you get a picture of that. The same goes for cookie banners and login pages.
- **Everyone with the API key shares the pictures.** Don't put a secret in `url`: it is sent to the website and to SmartBrowz.
- **Anyone with the link can open the image until it expires.** Stratus [allows 30 seconds to 7 days](https://docs.catalyst.zoho.com/en/sdk/javascript/v1/cloudscale/stratus/download-object/).
- **Identical requests at the same moment each take a picture.** Reuse starts when the first one is finished. The cost is an extra SmartBrowz call.
- **`fullPage` has no height limit.** Only the file size is limited, and that is checked while the image arrives.
- **After a 504, the browser may still be working.** The function stops waiting, but it can't cancel the call.
- **An Advanced I/O function has [30 seconds](https://docs.catalyst.zoho.com/en/serverless/help/functions/advanced-io/) by default to answer.** This one stops at 25. The website has 6 seconds to start answering, and the browser gets 12 for the page to load. A page that is slower than that gives 422 or 502, and needs a job instead.
- **On Node 20, `npm install` without exact versions gives you the wrong SDK.** The 1.x `@zcatalyst` packages need Node 22, so npm quietly picks an old 0.0.x release instead. The versions here are pinned, and a test checks them.
- **A deploy replaces all environment variables of the function.** Keep the values in `catalyst-config.json`, not only in the console.
- **The function URL is public.** The API key check in `index.js` is the only thing in front of it, and there is no rate limit.

## When you don't need this

- You want to test your own web app. Playwright in your CI is a better fit.
- You only need the preview image of a page. Read its `og:image` tag.
- The page needs a login, a click or a scroll first. This opens a URL and takes a picture, nothing else.
- Strangers will choose the URLs and your network holds something sensitive. See [What this cannot stop](#what-this-cannot-stop).

## Status

Measured on 25 December 2026 in the Development environment, India data centre. The commands and outputs are in [RESULTS.md](RESULTS.md).

- **Run live**, with `example.com` and a sample page in the same project: PNG and JPEG, three window sizes and a full page, reuse and its age limit, redirects between public pages, websites that aren't on the list, slow pages, bad input, and the API key.
- **Tested only locally**, with 37 automated tests: the refusal of private, loopback and link-local addresses, also behind a redirect or a DNS name, the image size limit, and what happens when Cache or Stratus fails. These tests run the real `@zcatalyst` packages against a fake network.
- **Not tested:** what the managed browser can reach, `ALLOWED_HOSTS` set to `*`, websites with bot protection, the deletion of old pictures, and the Production environment.

## Limits

Limits of Catalyst itself that this repo mentions are defaults or what one test project showed, not fixed ceilings. Catalyst support can raise soft limits on request: write to support@zohocatalyst.com with your project, the limit and the number you need. See [Catalyst limits and how to raise them](https://github.com/srinathpasupathi/catalyst-examples/blob/main/limits.md).

## Related examples

- [catalyst-invoice-pdf-api](https://github.com/srinathpasupathi/catalyst-invoice-pdf-api): turn JSON into a stored PDF with an expiring link
- [catalyst-api-keys](https://github.com/srinathpasupathi/catalyst-api-keys): add API keys and rate limits to an API
- [catalyst-feature-flags](https://github.com/srinathpasupathi/catalyst-feature-flags): switch features on for some users without a deployment
- [catalyst-file-share](https://github.com/srinathpasupathi/catalyst-file-share): share files by a link with an expiry and a download limit

All examples, sorted by what you want to build: [catalyst-examples](https://github.com/srinathpasupathi/catalyst-examples).

## License

MIT
