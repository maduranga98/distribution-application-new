# SMS service

Sends the dispatch text to a distributor, logs every message, retries failures and shows the log in the dashboard.

## How it works

```
order -> 'dispatched'
   onDispatch            writes smsLog/dispatch_{orderId}  (create = idempotency key)
   onSmsQueued           sends it through the SmsProvider, records the result
   retryQueuedSms        every minute: sends queued messages that are due (retries + safety net)
   smsDeliveryReceipt    HTTPS endpoint for delivery receipts (optional, see below)
   resendSms / sendTestSms   callables (owner/manager, owner)
```

- `smsLog` (companies/{companyId}/smsLog) is both the log and the queue. Only functions write it; owner and manager read it.
- Fields: `to, distributorId, orderId, template, text, chars, encoding, parts, provider, providerMessageId, status ('queued'|'sent'|'delivered'|'failed'), attempts, error, createdAt, sentAt, cost`, plus `senderId, costPerPart, estimatedCost, nextAttemptAt, lockUntil, resends, kind, distributorName, orderNo`.
- `cost` is integer LKR cents: `parts x settings.smsCostPerPart` (default 58, i.e. LKR 0.58), set when the message is sent. Failed messages cost 0.
- Parts: 160 characters per part for plain text (153 once it needs several), 70 (67) for Unicode.
- Retries: the first send plus 3 retries, 5 minutes, 30 minutes and 2 hours apart, so a message is tried at most 4 times. A permanent error (bad number, rejected request, missing configuration) fails at once. The final failure writes an in-app notification for the company (the bell, linking to the log).
- A worker claims a message in a transaction and holds a 2 minute lease, so a trigger, a sweep and a resend never send the same message at once.
- Numbers: anything like `07XXXXXXXX` is stored as `+947XXXXXXXX`. An invalid number is logged as failed immediately, raises the notification, and sets `smsNumberError` on the distributor, which the distributor page shows. Fix the number and press Resend: the current number is picked up.
- The sender ID comes from `settings.smsSenderId`. Empty means the provider default, and Settings shows a banner asking the owner to register one with Dialog.
- Swapping gateway: implement `SmsProvider` (`provider.ts`) and return it from `smsProvider()` in `config.ts`.

## Configuration

```bash
firebase functions:secrets:set DIALOG_SMS_API_KEY
firebase functions:secrets:set DIALOG_DLR_TOKEN      # only if delivery receipts are used
```

`DIALOG_SMS_ENDPOINT` (the full send URL) is a parameter, asked for at deploy time or set in `functions/.env.<project>`. Neither the key nor the endpoint is in the code or reaches the client.

## Dialog API: what is and is not confirmed

**Dialog's API documentation could not be read when this was written.** The build environment blocks `dialog.lk`, `api.dialog.lk` and `docs.ideabiz.lk`. A web search found the documentation of two different Dialog products, neither readable here, and third-party packages, which are not authoritative. Nothing below was confirmed against Dialog's own documentation. The adapter keeps all of it in `dialogProvider.ts` (`toDialogNumber`, `buildDialogRequest`, `parseDialogMessageId`, `isRetryableStatus`), so confirming it changes those functions and nothing else. Their unit tests use a stub `fetch`; **no request has ever been sent to Dialog.**

| Detail | Status |
| --- | --- |
| Which Dialog product and account type to use (eSMS, or IdeaBiz / IdeaPro SMS API) | TODO-CONFIRM |
| Send endpoint URL | TODO-CONFIRM (left to `DIALOG_SMS_ENDPOINT`, nothing guessed in code) |
| Authentication: sent as `Authorization: Bearer <DIALOG_SMS_API_KEY>` | TODO-CONFIRM (Dialog may use a username and password, an API key header, or a token that expires and needs a refresh call) |
| Request body: `{ message, destinationAddresses: ["947XXXXXXXXX"], sourceAddress }` as JSON, `sourceAddress` omitted when no sender ID | TODO-CONFIRM (field names and JSON versus form encoding) |
| Number format on the wire: `947XXXXXXXXX`, no plus | TODO-CONFIRM (could be `+94...` or `07...`) |
| Response: a 2xx is success; the message id is read from `messageId`, `requestId`, `transaction_id` or `id` (also under `data` or `result`) | TODO-CONFIRM (without an id the log has an empty `providerMessageId`, and delivery receipts cannot be matched) |
| Errors: 408, 425, 429 and 5xx are retried; other 4xx are not | TODO-CONFIRM (including the code Dialog uses for an invalid sender ID or low balance) |
| Whether a sender ID is mandatory, and its length and character limits | TODO-CONFIRM |
| Maximum length of a message, and whether Dialog splits long ones itself | TODO-CONFIRM (parts are counted here with the standard 160/153 and 70/67 rules; GSM extension characters such as `{` and `^` count as two on the wire, and are counted as one here) |
| Per-part price | Company setting `smsCostPerPart`; check it against the Dialog tariff |

### Delivery receipts

Third-party packages mention a push (callback) URL for receipts, but this could not be verified, so support is **unconfirmed (TODO-CONFIRM)**. The endpoint is built so it can be switched on without code changes if Dialog supports it:

- `smsDeliveryReceipt`, an HTTPS function. It answers 401 unless the request carries the `DIALOG_DLR_TOKEN` secret, as the `x-webhook-token` header or a `token` query parameter. If Dialog can only call a fixed URL, register `https://<region>-<project>.cloudfunctions.net/smsDeliveryReceipt?token=<secret>`.
- It finds the log entry by `providerMessageId` and sets `delivered`, or `failed` for a failure report (which also raises the notification). It never downgrades a delivered message, and ignores in-flight statuses.
- TODO-CONFIRM: that Dialog posts receipts at all, the field names (`messageId`/`requestId`/`id` and `status`/`deliveryStatus`/`state` are accepted), the status words (`mapReceiptStatus` treats text containing "deliver" as delivered and "fail", "undeliver", "reject", "expire" or "error" as failed), whether it uses GET or POST, and whether it can sign or authenticate callbacks any other way.

If Dialog does not offer receipts, leave `DIALOG_DLR_TOKEN` unset: the endpoint then refuses everything, and messages stay at `sent`.

## Not covered

The GRN-sent text and the bill notice written earlier still go to `smsOutbox` and are not sent by this service or shown in the log. Moving them onto `smsLog` means changing `queueSms` in `grn/notify.ts` and `billing/resend.ts` to call `enqueueSms`.

## Tests

- `*.test.ts`: numbers, templates and parts, the Dialog adapter (stub `fetch`), retry schedule, receipts.
- `sms.emulator.test.ts` (Firestore emulator, fake provider): success, transient failure then success, permanent failure after the last retry, a duplicate dispatch never sending twice, invalid numbers, resend and the test message.
- `tests/rules/sms.rules.test.ts`: the log is read-only to clients, and only owner and manager read it.
