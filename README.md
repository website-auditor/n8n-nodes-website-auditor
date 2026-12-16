# Website Auditor for n8n

This package adds [Website Auditor](https://website-auditor.io) to n8n. Website Auditor checks a website and how it shows up in AI assistants (ChatGPT, Perplexity, Claude, Gemini, Microsoft Copilot and Google AI Overviews). With these nodes you can run audits, get the report link and fixes, put client sites under weekly monitoring, and start a workflow each time a monitored site is re-audited.

It has two nodes:

- **Website Auditor** runs audits and reads results.
- **Website Auditor Trigger** starts a workflow when a monitored site has a new re-audit.

## Plans: what needs Pro

Audits and most operations need a **Website Auditor Pro** plan. Eligible new customers get a 7-day free trial first; after that, Pro is $49/month. You need a payment method to start a trial or a plan. See [website-auditor.io/pricing](https://website-auditor.io/pricing) for current terms.

Without Pro, two operations still answer:

- **Account > Get Subscription** works with any valid credential.
- **Recommendation > Get** isn't limited to Pro. It needs an audit of that site already on the account, and without Pro it returns a shorter list.

Everything else answers "This needs a Website Auditor Pro plan" (HTTP 403). The free monthly audits Website Auditor offers through ChatGPT, Claude and Google Antigravity are only for those assistants' connections. They are not available through n8n.

## Installation

Follow n8n's guide to [installing community nodes](https://docs.n8n.io/integrations/community-nodes/installation/), and enter the package name:

```
@website-auditor/n8n-nodes-website-auditor
```

## Credentials

There are two ways to connect. Each node has an **Authentication** setting that picks one.

### Account sign-in (OAuth2), the default

1. Create a **Website Auditor OAuth2 API** credential.
2. Click **Connect** and sign in to your Website Auditor account. Website Auditor asks you to approve the connection for "n8n".

n8n registers itself with Website Auditor on the first connect, so there is no client ID or secret to copy. The connection asks only for permission to run audits and manage your monitored sites. n8n refreshes the sign-in when it expires. To disconnect, delete the credential in n8n.

This needs n8n's automatic OAuth client registration. Self-hosted n8n must be reachable at an `https://` address, or at `http://localhost` or `http://127.0.0.1`. Plain `http://` on any other address is refused at sign-in. If yours isn't, use an API key.

### API key

1. In your Website Auditor account, create an API key. Keys start with `wa_`.
2. Create a **Website Auditor API** credential and paste the key.

n8n tests the key with **Account > Get Subscription**, which uses no audit.

With either method, credentials are only ever sent to `https://api.website-auditor.io`. Neither credential has a URL field.

## Operations

| Resource | Operation | What it does | API |
|---|---|---|---|
| Audit | Run | Audits a website and its visibility in AI assistants. Takes up to 3 minutes and uses one audit from the daily allowance. | `GET /api/audit` |
| Report | Get | Returns the shareable report link and an embeddable badge for a site's latest audit. | `GET /api/report` |
| Recommendation | Get | Returns the prioritized fixes from a site's latest audit. | `GET /api/recommendations` |
| AI Visibility | Get History | Returns AI-visibility snapshots of a site over time, with optional **Since** and **Limit**. | `GET /api/ai-visibility-history` |
| Tracked Site | Add | Starts weekly monitoring of a site. Weekly re-audits don't count against the daily audit allowance. | `POST /api/tracked-domains` |
| Tracked Site | Get Many | Lists tracked sites, one item per site. Paused sites are included with `active: false`; removed sites are not listed. | `GET /api/tracked-domains` |
| Tracked Site | Remove | Stops monitoring a site. Its history is kept. | `DELETE /api/tracked-domains` |
| Monitoring | Get Status | Returns the latest and previous re-audit of every monitored site. | `GET /api/monitoring-status` |
| Account | Get Subscription | Returns the plan and status of the connected account. | `GET /api/subscription` |

### Audit > Run

- **Website URL** (required), for example `https://example.com`.
- **Additional Fields > Business Name**: use it when the website doesn't make the name clear.
- **Additional Fields > Business City**: where the business serves customers, for local questions to AI assistants.
- **Simplify** (on by default) returns the run ID, the overall AI-visibility score, a score for each assistant, the check counts and up to 10 of the worst failed or warning checks. Turn it off to get the full answer, with every check and every AI answer.

The API answers when the audit has finished, after up to 3 minutes. Things to know:

- **Repeats are free while recent.** A request repeated with the same URL, business name and city within 10 minutes of that audit finishing returns that audit and doesn't use another one. So does a repeat while the audit is still running, if Website Auditor can match it to the running audit. A reused result has `reused: true` with Simplify on. With Simplify off, it has a `reused` object saying which run it came from.
- **An audit that takes longer than 3 minutes** gives "The audit did not finish within 3 minutes". That attempt still counts, and the node can't fetch the result later, so running it again starts and counts a new audit. The node never retries an audit on its own. Leave n8n's **Retry On Fail** off for this operation, or each retry after a timeout uses another audit.
- **Each node run waits up to 290 seconds.** If your n8n has a shorter workflow timeout, raise it for workflows that run audits.

### Limits

- Audits: 10 per day for each API key, or for each sign-in connection. Repeats reused within 10 minutes don't count.
- Monitored sites: 3 on Pro (5 for Pro subscriptions started before 18 October 2026). Agency plans include 10, and can add extra sites for a monthly charge. Removing a site can lower that charge.
- Daily allowances reset at midnight UTC.

When an allowance is used up, the node says so and says when to try again.

## Trigger: New Re-Audit Result

**Website Auditor Trigger** checks your monitored sites on the schedule you set. It outputs one item for each site whose weekly re-audit has finished with a new result since the last check. In each item, `weekly_result` is the weekly re-audit result that fired and `audited_at` is when it was captured. Use `weekly_result` for the weekly score: `latest` can be an audit you ran yourself after the re-audit. The item also has the site's `latest` and `previous` results as Website Auditor reports them.

- **Only weekly re-audits fire.** Audits you run yourself (Audit > Run, or on website-auditor.io) don't fire, even on a monitored site. A re-audit fires once its result is in, not when it starts. A re-audit that fails, or that couldn't measure the site's AI visibility, doesn't fire.
- **Starting point.** The first time you activate the workflow, the first check only records where things stand. Nothing fires for re-audits from before then.
- **Reactivating.** The trigger remembers what it has reported, even while the workflow is inactive. Reactivating it fires once for each re-audit that finished while it was off. To start fresh instead, replace the trigger with a new trigger node under a different name.
- **No duplicates.** After that, each re-audit result fires exactly once. If several sites finish between two checks, each one is its own item.
- **New sites.** A site you add later fires for its first weekly re-audit.
- **Your own audits in between.** If you run one audit of a site after a weekly re-audit and before the trigger next checks, the re-audit still fires, with its own result in `weekly_result`. If you run two or more in that time, that re-audit may not fire.
- **Test events.** In the editor, **Fetch Test Event** shows the site with the most recent weekly re-audit. If there isn't one yet, it shows a sample item marked `sample: true`.

Sites are re-audited weekly, so checking every hour or every day is plenty.

## Errors

Error messages say what happened and what to do, and pass on Website Auditor's own explanation:

| Status | Message |
|---|---|
| 401 | Website Auditor did not accept the credentials |
| 403 | This needs a Website Auditor Pro plan |
| 404 | Not found (for example, no audit on record for that site yet) |
| 429 | Website Auditor allowance used, with when to try again |
| 504 on Audit > Run | The audit did not finish within 3 minutes |
| 5xx | Website Auditor is temporarily unavailable |

With **Continue On Fail** on, a failed item becomes an output item with `error`, `description` and `status`, and the other items carry on. Each input item gives its output items, paired to it.

Keys and tokens never appear in error messages or output.

## Example workflows

The [`examples`](examples) folder has three workflows you can import (**Workflows > Import from File**). Each uses placeholder sites and an empty credential. Pick your own credential after importing.

1. **[New client audit](examples/new-client-audit.json)**: a form protected by Basic Auth takes a new client's website. The workflow audits it, gets the report link, adds the site to weekly monitoring, and emails a summary to a fixed address. Before you activate it, pick a Basic Auth credential on the form, so that only people with the password can submit it and spend audits. Then replace `you@example.com` on the email node with your own address.
2. **[Weekly re-audit alert](examples/weekly-reaudit-alert.json)**: when a monitored site is re-audited, the workflow posts the new score and the change to Slack.
3. **[Prospect audit sheet](examples/prospect-audit-sheet.json)**: runs each morning over a Google Sheet of prospect websites. It audits up to 5 sites that have no score yet, gets the fixes, and writes the score, top issue and first fix back to the sheet. Continue On Fail is on, so one bad row doesn't stop the rest. Each audit uses one of the day's 10.

## Compatibility

- Tested with n8n 2.50.
- Account sign-in needs an n8n version with automatic OAuth client registration. On older versions, use an API key.

## Resources

- [Website Auditor API reference](https://website-auditor.io/api)
- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)

## Support

Email support@website-auditor.io.

## License

[MIT](LICENSE)
