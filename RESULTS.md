# Test results

Measured on 25 December 2026 in the Development environment.

| | |
| --- | --- |
| Data centre | India |
| Function | `node24`, 256 MB, the code in this repo |
| Bucket | Private |
| `ALLOWED_HOSTS` | `example.com`, `*.example.com` and the project's own host |
| Pages | `https://example.com/`, and a temporary sample page in the same project |

The sample page has a heading that a script fills in with the window size, and ten numbered bands of 300 pixels with Latin, Tamil, Hindi and Japanese text and an emoji. The pictures were opened and looked at.

These are observations from one morning, not guarantees.

## Pictures

```bash
curl -X POST "YOUR_FUNCTION_URL/screenshots" -H "x-api-key: $SCREENSHOT_API_KEY" \
  -H "content-type: application/json" -d '{"url":"https://example.com/"}'
```

```text
HTTP 201, 5.26 s   {"reused":false,"takenAt":"2026-12-25T03:58:44.010Z","format":"png","bytes":85431,"imageUrl":"https://...","expiresInSeconds":900}
HTTP 200, 0.29 s   {"reused":true, "takenAt":"2026-12-25T03:58:44.010Z", ...}
```

| Request for the sample page | Picture | Size | Time |
| --- | --- | --- | --- |
| Default options | PNG, 1280 x 800 | 52 KB | 0.65 s |
| `"fullPage": true` | PNG, 1280 x 3100, all ten bands | 157 KB | 0.76 s |
| `"format": "jpeg"`, 390 x 844 | JPEG, 390 x 844 | 35 KB | 0.67 s |
| 1920 x 2160 | PNG, 1920 x 2160 | 119 KB | 0.78 s |

The text was sharp in every picture that was opened, every writing system and the emoji were drawn, and the page's own script had run. It reported the requested window size and a scale of 1.

## Timing

The first request after the deploy took 5.26 s. Five more new pictures of `example.com`, one after the other, took 0.75, 0.70, 0.64, 0.64 and 0.62 s. These times include the network between the test machine and Catalyst.

## Reuse

| Request | Answer |
| --- | --- |
| The same page after 6 seconds, `maxAgeSeconds` 60 | 200, the same picture |
| The same page, `maxAgeSeconds` 5 | 201, a new picture |
| The host name in capitals, and `#x` at the end | 200, the same picture |
| `/Tall` after `/tall` | 201, its own picture |
| 5 identical requests at once | 201 for all 5, five pictures, 1.5 to 1.8 s |

The last row is what the README says: requests at the same moment aren't merged.

## Redirects, slow pages and error pages

| Page | Answer |
| --- | --- |
| Redirects to another page on the list | 201, a picture of that page |
| Redirects to a public website that isn't on the list | 422 `target_not_allowed` |
| Redirects to itself | 422 `too_many_redirects` |
| Sends nothing for 20 seconds | 422 `target_unreachable` after 6.2 s |
| Loads quickly, but one image takes 20 seconds | 502 `render_failed` after 17.4 s |
| Answers with a 500 | 201, a picture of the error page |

## Requests that must fail

| Request | Answer |
| --- | --- |
| No API key, an empty one or a wrong one | 401 |
| `https://example.org/`, not on the list | 422 `target_not_allowed` |
| `https://example.com.example.org/` | 422 `target_not_allowed` |
| A name under `example.com` that doesn't exist | 422 `target_not_allowed` |
| `ftp://`, port 8443, or a user name in the URL | 400 `invalid_url` |
| Width 5000, format `gif`, or an unknown field | 400 `invalid_option` |
| Broken JSON, or a list instead of an object | 400 `invalid_json` |
| A body of 9,000 bytes | 413 |
| `GET` | 405 |

An image address without its signature answered 400.

## Local tests only

Private, loopback, link-local and metadata addresses were never sent to the deployed function or to the managed browser. The 37 local tests cover the refusals, and nothing leaves the machine there. With the address check taken out on purpose, two of them failed. With a reuse key that ignores upper and lower case, one failed.

## Not tested

What the managed browser can reach, on private networks or through redirects and DNS changes. Also `ALLOWED_HOSTS` set to `*`, websites with bot protection, the deletion of old pictures, and the Production environment.
